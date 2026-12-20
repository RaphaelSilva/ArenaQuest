import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import worker, { type AppEnv } from '../../src/index';
import { JwtAuthAdapter } from '@api/adapters/auth';
import { applyMigrations } from '../helpers/apply-migrations';
import { v1 } from '../helpers/v1';

/**
 * `GET` / `PATCH /v1/me/profile` through the real Worker and a real D1
 * (RFC 0031 §5). The rule branches are owned by `profile.controller.spec.ts`
 * and `d1-user-profile-repository.spec.ts`; this file pins the wire: statuses,
 * the body shape, `field` at the top level of a refusal, `Cache-Control`, and
 * what actually lands in the table.
 */

const USER_ID = 'me-profile-user';
const USER_EMAIL = 'me-profile-user@example.com';
const GOOGLE_ID = 'me-profile-google';
const NO_STORE = 'private, no-store';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

let auth: JwtAuthAdapter;
let token: string;

async function call(method: 'GET' | 'PATCH', body?: unknown, bearer: string | null = token, raw?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (bearer) headers['Authorization'] = `Bearer ${bearer}`;
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  const req = new IncomingRequest(`http://example.com${v1('/me/profile')}`, {
    method,
    headers,
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const ctx = createExecutionContext();
  const res = await worker.fetch(req, env as AppEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

async function tokenFor(id: string, email: string, roles: string[]): Promise<string> {
  return auth.signAccessToken({ sub: id, email, roles });
}

async function storedRow(userId = USER_ID): Promise<Record<string, unknown> | null> {
  return env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?').bind(userId).first();
}

async function storedUser(): Promise<Record<string, unknown> | null> {
  return env.DB.prepare('SELECT name, email, status FROM users WHERE id = ?').bind(USER_ID).first();
}

beforeAll(async () => {
  await applyMigrations(env.DB);
  auth = new JwtAuthAdapter({ secret: env.JWT_SECRET, pbkdf2Iterations: 1 });
  await env.DB
    .prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
    .bind(USER_ID, 'Ana Souza', USER_EMAIL, 'hash', 'active')
    .run();
  // An account created through Google and never given a password.
  await env.DB
    .prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
    .bind(GOOGLE_ID, 'Google User', 'me-profile-google@example.com', '', 'active')
    .run();
  token = await tokenFor(USER_ID, USER_EMAIL, ['student']);
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_profiles').run();
  await env.DB.prepare('UPDATE users SET name = ? WHERE id = ?').bind('Ana Souza', USER_ID).run();
});

describe('GET /me/profile', () => {
  it('is 401 without a token', async () => {
    const res = await call('GET', undefined, null);
    expect(res.status).toBe(401);
  });

  it('returns the empty profile for a user with no row, and creates none', async () => {
    const res = await call('GET');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(await res.json()).toEqual({
      id: USER_ID,
      name: 'Ana Souza',
      email: USER_EMAIL,
      phone: null,
      phoneWhatsapp: false,
      phoneTelegram: false,
      bio: '',
      avatarUrl: null,
      hasPassword: true,
      pendingEmail: null,
    });
    expect(await storedRow()).toBeNull();
  });

  it('reports hasPassword false for an account whose password hash is empty', async () => {
    const res = await call('GET', undefined, await tokenFor(GOOGLE_ID, 'me-profile-google@example.com', ['student']));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { hasPassword: boolean }).hasPassword).toBe(false);
  });

  it('answers every role: the route has no role guard', async () => {
    for (const role of ['admin', 'content_creator', 'tutor', 'student']) {
      const res = await call('GET', undefined, await tokenFor(USER_ID, USER_EMAIL, [role]));
      expect(res.status).toBe(200);
    }
  });

  it('is 404, still private, for a token whose user is gone', async () => {
    const res = await call('GET', undefined, await tokenFor('me-profile-ghost', 'ghost@example.com', ['student']));
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
  });
});

describe('PATCH /me/profile', () => {
  it('is 401 without a token', async () => {
    const res = await call('PATCH', { bio: 'x' }, null);
    expect(res.status).toBe(401);
    expect(await storedRow()).toBeNull();
  });

  it('writes the profile and returns it', async () => {
    const res = await call('PATCH', {
      name: '  Ana S.  ',
      phone: '+55 (11) 98765-4321',
      phoneWhatsapp: true,
      bio: 'Faixa preta, **2º dan**.',
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(await res.json()).toEqual({
      id: USER_ID,
      name: 'Ana S.',
      email: USER_EMAIL,
      phone: '5511987654321',
      phoneWhatsapp: true,
      phoneTelegram: false,
      bio: 'Faixa preta, **2º dan**.',
      avatarUrl: null,
      hasPassword: true,
      pendingEmail: null,
    });
    expect(await storedRow()).toMatchObject({ phone: '5511987654321', phone_whatsapp: 1, phone_telegram: 0 });
    expect((await storedUser())?.name).toBe('Ana S.');

    // And the next read agrees.
    const read = (await (await call('GET')).json()) as Record<string, unknown>;
    expect(read).toMatchObject({ name: 'Ana S.', phone: '5511987654321', phoneWhatsapp: true });
  });

  it('refuses an unknown key with 400 and changes nothing', async () => {
    const res = await call('PATCH', { email: 'x@y.z' });
    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe('BadRequest');
    expect(JSON.stringify(body)).not.toContain('x@y.z');
    expect(await storedRow()).toBeNull();
    expect(await storedUser()).toMatchObject({ name: 'Ana Souza', email: USER_EMAIL, status: 'active' });

    // Beside valid fields too: the whole body is refused.
    const mixed = await call('PATCH', { name: 'Changed', status: 'inactive', roles: ['admin'] });
    expect(mixed.status).toBe(400);
    expect(await storedUser()).toMatchObject({ name: 'Ana Souza', status: 'active' });
  });

  it('refuses an empty body, a non-object body and malformed JSON with 400', async () => {
    for (const res of [
      await call('PATCH', {}),
      await call('PATCH', [1]),
      await call('PATCH', 'text'),
      await call('PATCH', undefined, token, '{ not json'),
    ]) {
      expect(res.status).toBe(400);
      expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    }
    expect(await storedRow()).toBeNull();
  });

  it('puts field at the top level of a refusal', async () => {
    const cases: Array<[unknown, string]> = [
      [{ name: 'A' }, 'name'],
      [{ name: 'a'.repeat(81) }, 'name'],
      [{ phone: '123456789' }, 'phone'],
      [{ phone: '1234567890123456' }, 'phone'],
      [{ phoneWhatsapp: true }, 'phoneWhatsapp'],
      [{ phoneTelegram: true }, 'phoneTelegram'],
      [{ bio: 'a'.repeat(501) }, 'bio'],
      [{ bio: 7 }, 'bio'],
    ];
    for (const [body, field] of cases) {
      const res = await call('PATCH', body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: 'BadRequest', field });
    }
    expect(await storedRow()).toBeNull();
    expect((await storedUser())?.name).toBe('Ana Souza');
  });

  it('clears the phone with null and with "" and stores both marks as 0', async () => {
    for (const cleared of [null, '']) {
      await call('PATCH', { phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true });
      expect(await storedRow()).toMatchObject({ phone_whatsapp: 1, phone_telegram: 1 });

      const res = await call('PATCH', { phone: cleared });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ phone: null, phoneWhatsapp: false, phoneTelegram: false });
      expect(await storedRow()).toMatchObject({ phone: null, phone_whatsapp: 0, phone_telegram: 0 });
    }
  });

  it('accepts a mark against the stored number', async () => {
    await call('PATCH', { phone: '5511987654321' });
    const res = await call('PATCH', { phoneTelegram: true });
    expect(res.status).toBe(200);
    expect(await storedRow()).toMatchObject({ phone: '5511987654321', phone_whatsapp: 0, phone_telegram: 1 });
  });

  it('stores a 500-character bio, an image as its alt text and HTML without tags', async () => {
    const exact = 'a'.repeat(500);
    expect((await call('PATCH', { bio: exact })).status).toBe(200);
    expect((await storedRow())?.bio).toBe(exact);

    await call('PATCH', { bio: '![x](https://example.com/p.png)' });
    expect((await storedRow())?.bio).toBe('x');

    await call('PATCH', { bio: '<b>bold</b>' });
    expect((await storedRow())?.bio).toBe('bold');
  });

  it('writes only the caller\'s row', async () => {
    await call('PATCH', { bio: 'mine' });
    expect(await storedRow(GOOGLE_ID)).toBeNull();
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM user_profiles').first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });
});

describe('OpenAPI', () => {
  it('lists the Profile schema and both operations', async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new IncomingRequest('http://example.com/openapi.json'), env as AppEnv, ctx);
    await waitOnExecutionContext(ctx);
    const doc = (await res.json()) as {
      components: { schemas: Record<string, { properties?: Record<string, unknown> }> };
      paths: Record<string, Record<string, unknown>>;
    };
    expect(Object.keys(doc.components.schemas.Profile.properties ?? {}).sort()).toEqual(
      ['avatarUrl', 'bio', 'email', 'hasPassword', 'id', 'name', 'pendingEmail', 'phone', 'phoneTelegram', 'phoneWhatsapp'],
    );
    expect(doc.paths['/v1/me/profile'].get).toBeDefined();
    expect(doc.paths['/v1/me/profile'].patch).toBeDefined();
  });
});
