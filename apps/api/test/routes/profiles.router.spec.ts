import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import worker, { type AppEnv } from '../../src/index';
import { JwtAuthAdapter } from '@api/adapters/auth';
import { applyMigrations } from '../helpers/apply-migrations';
import { v1 } from '../helpers/v1';

/**
 * `GET /v1/users/{id}/profile` through the real Worker and a real D1
 * (RFC 0031 §10). The role decision is owned by `profile.controller.spec.ts`
 * and the two statements by `d1-user-profile-repository.spec.ts`; this file
 * pins the wire — statuses, the exact key set, `Cache-Control`, the one `404`
 * body — and that a student's or a tutor's request never prepares the
 * statement that reads a phone number.
 */

const TARGET_ID = 'profiles-view-target';
const TARGET_EMAIL = 'profiles-view-target@example.com';
const TARGET_PHONE = '5511987654321';
const BARE_ID = 'profiles-view-bare';
const VIEWER_ID = 'profiles-view-viewer';
const SYSTEM_ACTOR_ID = 'system:payment-gateway';
const NO_STORE = 'private, no-store';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

let auth: JwtAuthAdapter;

async function tokenFor(roles: string[], sub = VIEWER_ID): Promise<string> {
  return auth.signAccessToken({ sub, email: `${sub}@example.com`, roles });
}

async function view(id: string, bearer: string | null): Promise<Response> {
  const headers: Record<string, string> = {};
  if (bearer) headers['Authorization'] = `Bearer ${bearer}`;
  const req = new IncomingRequest(`http://example.com${v1(`/users/${encodeURIComponent(id)}/profile`)}`, { headers });
  const ctx = createExecutionContext();
  const res = await worker.fetch(req, env as AppEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function insertUser(id: string, name: string, email: string, status = 'active'): Promise<void> {
  await env.DB
    .prepare('INSERT OR REPLACE INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
    .bind(id, name, email, 'hash', status)
    .run();
}

const PUBLIC_HALF = { id: TARGET_ID, name: 'Ana Souza', bio: 'Faixa preta, **2º dan**.', avatarUrl: null };
const CONTACT = { email: TARGET_EMAIL, phone: TARGET_PHONE, phoneWhatsapp: true, phoneTelegram: false };

beforeAll(async () => {
  await applyMigrations(env.DB);
  auth = new JwtAuthAdapter({ secret: env.JWT_SECRET, pbkdf2Iterations: 1 });
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_profiles').run();
  await insertUser(TARGET_ID, 'Ana Souza', TARGET_EMAIL);
  await insertUser(BARE_ID, 'Bruno Lima', 'profiles-view-bare@example.com');
  await insertUser(VIEWER_ID, 'Viewer', `${VIEWER_ID}@example.com`);
  await env.DB
    .prepare(
      'INSERT INTO user_profiles (user_id, phone, phone_whatsapp, phone_telegram, bio) VALUES (?, ?, 1, 0, ?)',
    )
    .bind(TARGET_ID, TARGET_PHONE, PUBLIC_HALF.bio)
    .run();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GET /users/{id}/profile — who sees what', () => {
  it('is 401 without a token', async () => {
    const res = await view(TARGET_ID, null);
    expect(res.status).toBe(401);
    expect(JSON.stringify(await res.json())).not.toContain('Ana');
  });

  it('is 401 with a token that does not verify', async () => {
    const res = await view(TARGET_ID, 'not-a-token');
    expect(res.status).toBe(401);
  });

  it.each(['student', 'tutor'])('gives a %s the public half with contact: null', async (role) => {
    const res = await view(TARGET_ID, await tokenFor([role]));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ...PUBLIC_HALF, contact: null });
    expect(text).not.toContain(TARGET_PHONE);
    expect(text).not.toContain(TARGET_EMAIL);
  });

  it.each(['admin', 'content_creator'])('gives a %s the e-mail, the phone and both marks', async (role) => {
    const res = await view(TARGET_ID, await tokenFor([role]));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(await res.json()).toEqual({ ...PUBLIC_HALF, contact: CONTACT });
  });

  it('gives staff phone: null and both marks false for a user with no number', async () => {
    const res = await view(BARE_ID, await tokenFor(['admin']));
    expect(await res.json()).toEqual({
      id: BARE_ID,
      name: 'Bruno Lima',
      bio: '',
      avatarUrl: null,
      contact: { email: 'profiles-view-bare@example.com', phone: null, phoneWhatsapp: false, phoneTelegram: false },
    });
  });

  it('gives the owner reading their own id the contact block', async () => {
    const res = await view(TARGET_ID, await tokenFor(['student'], TARGET_ID));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...PUBLIC_HALF, contact: CONTACT });
  });

  it('has no key beyond id, name, bio, avatarUrl and contact, for any caller', async () => {
    for (const [roles, sub] of [
      [['student'], VIEWER_ID],
      [['tutor'], VIEWER_ID],
      [['content_creator'], VIEWER_ID],
      [['admin'], VIEWER_ID],
      [['student'], TARGET_ID],
    ] as const) {
      const body = (await (await view(TARGET_ID, await tokenFor([...roles], sub))).json()) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(['avatarUrl', 'bio', 'contact', 'id', 'name']);
      if (body.contact !== null) {
        expect(Object.keys(body.contact as object).sort()).toEqual(['email', 'phone', 'phoneTelegram', 'phoneWhatsapp']);
      }
    }
  });

  it('reading a profile creates no row', async () => {
    await view(BARE_ID, await tokenFor(['admin']));
    await view(BARE_ID, await tokenFor(['student']));
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_profiles').first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });
});

describe('GET /users/{id}/profile — the contact statement', () => {
  /** Every SQL text the Worker prepared while serving one request. */
  async function statementsFor(roles: string[], sub = VIEWER_ID): Promise<string[]> {
    const bearer = await tokenFor(roles, sub);
    const spy = vi.spyOn(env.DB, 'prepare');
    const res = await view(TARGET_ID, bearer);
    const prepared = spy.mock.calls.map(([sql]) => sql);
    spy.mockRestore();
    expect(res.status).toBe(200);
    return prepared;
  }

  const readsContact = (sql: string): boolean => /\bphone\b|\bemail\b/.test(sql);

  it.each(['student', 'tutor'])('is not executed for a %s', async (role) => {
    const prepared = await statementsFor([role]);
    // The spy saw the request: the public statement is there…
    expect(prepared.some((sql) => sql.includes('p.bio'))).toBe(true);
    // …and nothing that was prepared selects an e-mail or a phone.
    expect(prepared.filter(readsContact)).toEqual([]);
  });

  it.each(['admin', 'content_creator'])('is executed, once, for a %s', async (role) => {
    const prepared = await statementsFor([role]);
    expect(prepared.filter(readsContact)).toHaveLength(1);
  });

  it('is executed for the owner', async () => {
    const prepared = await statementsFor(['student'], TARGET_ID);
    expect(prepared.filter(readsContact)).toHaveLength(1);
  });
});

describe('GET /users/{id}/profile — every miss is the same 404', () => {
  async function miss(id: string, roles: string[]): Promise<string> {
    const res = await view(id, await tokenFor(roles));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    return res.text();
  }

  it('answers an unknown id, an inactive, a pending, a banned and the system user identically', async () => {
    await insertUser('profiles-view-inactive', 'Inactive', 'profiles-view-inactive@example.com', 'inactive');
    await insertUser('profiles-view-pending', 'Pending', 'profiles-view-pending@example.com', 'pending');
    await insertUser('profiles-view-banned', 'Banned', 'profiles-view-banned@example.com', 'banned');
    const system = await env.DB.prepare('SELECT status FROM users WHERE id = ?').bind(SYSTEM_ACTOR_ID).first<{ status: string }>();
    expect(system?.status).toBe('system');

    const ids = [
      crypto.randomUUID(),
      'profiles-view-inactive',
      'profiles-view-pending',
      'profiles-view-banned',
      SYSTEM_ACTOR_ID,
    ];
    for (const role of ['student', 'tutor', 'content_creator', 'admin']) {
      const bodies = new Set<string>();
      for (const id of ids) bodies.add(await miss(id, [role]));
      expect([...bodies]).toEqual(['{"error":"NotFound"}']);
    }
  });

  it('answers a user who was active and is then deactivated like an unknown id', async () => {
    const student = await tokenFor(['student']);
    expect((await view(TARGET_ID, student)).status).toBe(200);
    await env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind('inactive', TARGET_ID).run();
    expect(await miss(TARGET_ID, ['admin'])).toBe(await miss(crypto.randomUUID(), ['admin']));
  });

  it('never answers 403', async () => {
    for (const role of ['student', 'tutor', 'content_creator', 'admin']) {
      for (const id of [TARGET_ID, crypto.randomUUID(), SYSTEM_ACTOR_ID]) {
        expect((await view(id, await tokenFor([role]))).status).not.toBe(403);
      }
    }
  });
});

describe('OpenAPI', () => {
  it('lists the UserProfileView schema and the operation', async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new IncomingRequest('http://example.com/openapi.json'), env as AppEnv, ctx);
    await waitOnExecutionContext(ctx);
    const doc = (await res.json()) as {
      components: { schemas: Record<string, { properties?: Record<string, unknown>; additionalProperties?: unknown }> };
      paths: Record<string, Record<string, { responses: Record<string, unknown>; security?: unknown }>>;
    };
    const schema = doc.components.schemas.UserProfileView;
    expect(Object.keys(schema.properties ?? {}).sort()).toEqual(['avatarUrl', 'bio', 'contact', 'id', 'name']);
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(doc.components.schemas.UserProfileContact.properties ?? {}).sort()).toEqual(
      ['email', 'phone', 'phoneTelegram', 'phoneWhatsapp'],
    );
    const op = doc.paths['/v1/users/{id}/profile'].get;
    expect(Object.keys(op.responses).sort()).toEqual(['200', '404']);
    expect(op.security).toEqual([{ bearerAuth: [] }]);
  });
});
