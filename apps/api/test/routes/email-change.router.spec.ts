import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import worker, { type AppEnv } from '../../src/index';
import { JwtAuthAdapter } from '@api/adapters/auth';
import { D1OAuthAccountRepository } from '@api/adapters/db/d1-oauth-account-repository';
import { sha256Hex } from '@api/adapters/db/hash';
import { applyMigrations } from '../helpers/apply-migrations';
import { v1 } from '../helpers/v1';

/**
 * The e-mail change through the real Worker and a real D1 (RFC 0031 §8):
 * `POST` / `DELETE /v1/me/email-change` and the anonymous
 * `POST /v1/auth/confirm-email-change`. The rule branches are owned by
 * `profile-email-change.controller.spec.ts`; this file pins the wire —
 * statuses, bodies, headers — and what actually lands in the tables. The link
 * is read where a developer reads it: off the console mailer's output.
 */

const USER_ID = 'email-change-router-user';
const OLD_EMAIL = 'ec-router-old@example.com';
const NEW_EMAIL = 'ec-router-new@example.com';
const OTHER_ID = 'email-change-router-other';
const OTHER_EMAIL = 'ec-router-other@example.com';
const GOOGLE_ID = 'email-change-router-google';
const GOOGLE_EMAIL = 'ec-router-google@example.com';
const GOOGLE_SUB = 'google-sub-ec-router';
const PASSWORD = 'Password123';
const NO_STORE = 'private, no-store';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

let auth: JwtAuthAdapter;
let passwordHash: string;
let token: string;
let mails: string[];

async function call(
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  opts: { body?: unknown; bearer?: string | null; ip?: string; raw?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? '10.9.8.7' };
  const bearer = opts.bearer === undefined ? token : opts.bearer;
  if (bearer) headers['Authorization'] = `Bearer ${bearer}`;
  if (opts.body !== undefined || opts.raw !== undefined) headers['Content-Type'] = 'application/json';
  const req = new IncomingRequest(`http://example.com${v1(path)}`, {
    method,
    headers,
    body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });
  const ctx = createExecutionContext();
  const res = await worker.fetch(req, env as AppEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const request = (body: unknown, bearer?: string | null) => call('POST', '/me/email-change', { body, bearer });
const cancel = (bearer?: string | null) => call('DELETE', '/me/email-change', { bearer });
const confirm = (body: unknown, ip?: string) => call('POST', '/auth/confirm-email-change', { body, bearer: null, ip });

async function pendingEmail(): Promise<string | null> {
  const res = await call('GET', '/me/profile');
  return ((await res.json()) as { pendingEmail: string | null }).pendingEmail;
}

async function emailOf(id: string): Promise<string> {
  const row = await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(id).first<{ email: string }>();
  return row!.email;
}

async function requestRows(): Promise<Array<{ token_hash: string; new_email: string; consumed_at: number | null }>> {
  const { results } = await env.DB
    .prepare('SELECT token_hash, new_email, consumed_at FROM email_change_requests WHERE user_id = ?')
    .bind(USER_ID)
    .all<{ token_hash: string; new_email: string; consumed_at: number | null }>();
  return results;
}

async function refreshTokenCount(userId = USER_ID): Promise<number> {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM refresh_tokens WHERE user_id = ?').bind(userId).first<{ n: number }>();
  return row!.n;
}

/** The mails the console mailer wrote, as `{ to, token }`. */
function sentMails(): Array<{ to: string; token: string | null }> {
  return mails.map((text) => ({
    to: text.match(/^\[mail\] to=(\S+)/)?.[1] ?? '',
    token: text.match(/\/auth\/confirm-email\?token=([\w-]+)/)?.[1] ?? null,
  }));
}

async function login(email: string, password = PASSWORD): Promise<Response> {
  return call('POST', '/auth/login', { body: { email, password }, bearer: null, ip: `login-${crypto.randomUUID()}` });
}

beforeAll(async () => {
  await applyMigrations(env.DB);
  auth = new JwtAuthAdapter({ secret: env.JWT_SECRET, pbkdf2Iterations: 1 });
  passwordHash = await auth.hashPassword(PASSWORD);
  token = await auth.signAccessToken({ sub: USER_ID, email: OLD_EMAIL, roles: ['student'] });
});

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM email_change_requests'),
    env.DB.prepare('DELETE FROM users WHERE id IN (?, ?, ?)').bind(USER_ID, OTHER_ID, GOOGLE_ID),
    env.DB.prepare('DELETE FROM users WHERE email = ?').bind(NEW_EMAIL),
    env.DB
      .prepare('INSERT INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
      .bind(USER_ID, 'Ana Souza', OLD_EMAIL, passwordHash, 'active'),
    env.DB
      .prepare('INSERT INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
      .bind(OTHER_ID, 'Bruno', OTHER_EMAIL, passwordHash, 'active'),
    // An account created through Google and never given a password.
    env.DB
      .prepare('INSERT INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
      .bind(GOOGLE_ID, 'Google User', GOOGLE_EMAIL, '', 'active'),
  ]);
  for (const id of [USER_ID, GOOGLE_ID]) await env.RATE_LIMIT_KV.delete(`rl:email-change:${id}`);

  mails = [];
  vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => {
    const line = args.map(String).join(' ');
    if (line.startsWith('[mail] ')) mails.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /me/email-change', () => {
  it('is 401 without a token', async () => {
    const res = await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD }, null);
    expect(res.status).toBe(401);
    expect(sentMails()).toHaveLength(0);
  });

  it('a valid request is 202 with no body, mails the new address only and reports pendingEmail', async () => {
    const res = await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });

    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);

    const sent = sentMails();
    expect(sent.map((m) => m.to)).toEqual([NEW_EMAIL]);
    expect(sent[0].token).not.toBeNull();
    expect(mails[0]).toContain('http://localhost:3000/auth/confirm-email?token=');

    // Stored hashed, never in the clear.
    const rows = await requestRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).toBe(await sha256Hex(sent[0].token!));
    expect(rows[0].new_email).toBe(NEW_EMAIL);

    expect(await pendingEmail()).toBe(NEW_EMAIL);
    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);
  });

  it('a wrong current password is 400 InvalidCurrentPassword and sends no mail', async () => {
    const res = await request({ newEmail: NEW_EMAIL, currentPassword: 'WrongPass999' });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'InvalidCurrentPassword' });
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(sentMails()).toHaveLength(0);
    expect(await requestRows()).toHaveLength(0);
    expect(await pendingEmail()).toBeNull();
  });

  it('an account with no password is 409 EMAIL_CHANGE_UNAVAILABLE', async () => {
    const googleToken = await auth.signAccessToken({ sub: GOOGLE_ID, email: GOOGLE_EMAIL, roles: ['student'] });
    const res = await request({ newEmail: NEW_EMAIL, currentPassword: 'anything' }, googleToken);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'EMAIL_CHANGE_UNAVAILABLE' });
    expect(sentMails()).toHaveLength(0);
  });

  it('an address owned by another account is 202 like any other, and sends no mail', async () => {
    const res = await request({ newEmail: OTHER_EMAIL, currentPassword: PASSWORD });

    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
    expect(sentMails()).toHaveLength(0);
    // Indistinguishable from a free address on the profile as well.
    expect(await pendingEmail()).toBe(OTHER_EMAIL);
    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(await emailOf(OTHER_ID)).toBe(OTHER_EMAIL);
  });

  it('puts `field` and `detail` at the top level of a 400, and refuses an unknown key', async () => {
    const malformed = await request({ newEmail: 'not-an-email', currentPassword: PASSWORD });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'BadRequest', field: 'newEmail', detail: 'Invalid' });

    const same = await request({ newEmail: OLD_EMAIL, currentPassword: PASSWORD });
    expect(same.status).toBe(400);
    expect(await same.json()).toEqual({ error: 'BadRequest', field: 'newEmail', detail: 'SameEmail' });

    const unknown = await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD, userId: OTHER_ID });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: 'BadRequest', detail: 'UnknownField' });

    const notJson = await call('POST', '/me/email-change', { raw: '{nope' });
    expect(notJson.status).toBe(400);

    expect(sentMails()).toHaveLength(0);
  });

  it('the fourth request in an hour is 429 with Retry-After', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request({ newEmail: `ec-router-n${i}@example.com`, currentPassword: PASSWORD });
      expect(res.status).toBe(202);
    }

    const fourth = await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    expect(fourth.status).toBe(429);
    const body = (await fourth.json()) as { error: string; retryAfterSeconds: number };
    expect(body.error).toBe('TooManyRequests');
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
    expect(Number(fourth.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(sentMails()).toHaveLength(3);
    expect(await pendingEmail()).toBe('ec-router-n2@example.com');
  });

  it('a second request invalidates the first link', async () => {
    await request({ newEmail: 'ec-router-first@example.com', currentPassword: PASSWORD });
    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [first, second] = sentMails();

    const stale = await confirm({ token: first.token });
    expect(stale.status).toBe(400);
    expect(await stale.json()).toEqual({ error: 'InvalidToken' });
    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);

    expect((await confirm({ token: second.token })).status).toBe(200);
    expect(await emailOf(USER_ID)).toBe(NEW_EMAIL);
  });
});

describe('DELETE /me/email-change', () => {
  it('is 401 without a token', async () => {
    expect((await cancel(null)).status).toBe(401);
  });

  it('is 204, clears the pending request and its link stops working', async () => {
    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [mail] = sentMails();

    const res = await cancel();
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);

    expect(await pendingEmail()).toBeNull();
    expect(await requestRows()).toHaveLength(0);
    const after = await confirm({ token: mail.token });
    expect(after.status).toBe(400);
    expect(await after.json()).toEqual({ error: 'InvalidToken' });
    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);
  });

  it('is 204 with nothing pending', async () => {
    expect((await cancel()).status).toBe(204);
  });
});

describe('POST /auth/confirm-email-change', () => {
  it('needs no token of its own: a valid link changes the e-mail, signs every session out and mails the old address', async () => {
    // A live session, so there is a refresh token to revoke.
    expect((await login(OLD_EMAIL)).status).toBe(200);
    expect(await refreshTokenCount()).toBe(1);

    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [mail] = sentMails();

    const res = await confirm({ token: mail.token });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');

    expect(await emailOf(USER_ID)).toBe(NEW_EMAIL);
    expect(await refreshTokenCount()).toBe(0);
    expect((await requestRows())[0].consumed_at).not.toBeNull();
    expect(await pendingEmail()).toBeNull();

    // The notice went to the old address, after the link to the new one.
    expect(sentMails().map((m) => m.to)).toEqual([NEW_EMAIL, OLD_EMAIL]);
    expect(sentMails()[1].token).toBeNull();

    // The new address signs in; the old one no longer does.
    expect((await login(NEW_EMAIL)).status).toBe(200);
    expect((await login(OLD_EMAIL)).status).toBe(401);
  });

  it('a used token is 400 InvalidToken and changes nothing', async () => {
    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [mail] = sentMails();
    await confirm({ token: mail.token });

    const again = await confirm({ token: mail.token });
    expect(again.status).toBe(400);
    expect(await again.json()).toEqual({ error: 'InvalidToken' });
    expect(sentMails()).toHaveLength(2);
  });

  it('an expired token is 400 InvalidToken and changes nothing', async () => {
    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [mail] = sentMails();
    await env.DB.prepare('UPDATE email_change_requests SET expires_at = ? WHERE user_id = ?').bind(Date.now() - 1, USER_ID).run();

    const res = await confirm({ token: mail.token });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'InvalidToken' });
    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(await pendingEmail()).toBeNull();
    expect(sentMails()).toHaveLength(1);
  });

  it('an unknown token is 400 InvalidToken; a malformed body is 400 BadRequest', async () => {
    const unknown = await confirm({ token: 'never-issued' });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: 'InvalidToken' });

    const empty = await confirm({});
    expect(empty.status).toBe(400);
    expect(await empty.json()).toEqual({ error: 'BadRequest', detail: 'Invalid' });

    const extra = await confirm({ token: 'x', userId: USER_ID });
    expect(extra.status).toBe(400);
    expect(await extra.json()).toEqual({ error: 'BadRequest', detail: 'UnknownField' });
  });

  it('an address taken in the meantime is 409 EMAIL_TAKEN and the request is consumed', async () => {
    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    const [mail] = sentMails();
    await env.DB
      .prepare('INSERT INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
      .bind('email-change-router-late', 'Late', NEW_EMAIL, passwordHash, 'active')
      .run();

    const res = await confirm({ token: mail.token });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'EMAIL_TAKEN' });

    expect(await emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect((await requestRows())[0].consumed_at).not.toBeNull();
    expect(await pendingEmail()).toBeNull();
    expect(sentMails()).toHaveLength(1);
    expect((await login(OLD_EMAIL)).status).toBe(200);

    const again = await confirm({ token: mail.token });
    expect(again.status).toBe(400);
  });

  it('signing in with Google still resolves the same user after a change', async () => {
    const oauth = new D1OAuthAccountRepository(env.DB);
    await oauth.link('google', GOOGLE_SUB, USER_ID, OLD_EMAIL);
    const linkBefore = await env.DB.prepare('SELECT * FROM oauth_accounts WHERE provider_user_id = ?').bind(GOOGLE_SUB).first();

    await request({ newEmail: NEW_EMAIL, currentPassword: PASSWORD });
    expect((await confirm({ token: sentMails()[0].token })).status).toBe(200);

    // The link is keyed on the provider's `sub`: it was not written, and it still leads to the user.
    expect(await env.DB.prepare('SELECT * FROM oauth_accounts WHERE provider_user_id = ?').bind(GOOGLE_SUB).first()).toEqual(linkBefore);
    const resolved = await oauth.findUserByProvider('google', GOOGLE_SUB);
    expect(resolved!.id).toBe(USER_ID);
    expect(resolved!.email).toBe(NEW_EMAIL);
  });

  it('is rate-limited per IP, with activate\'s budget and its own bucket', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 20; i++) {
      expect((await confirm({ token: `guess-${i}` }, ip)).status).toBe(400);
    }
    const blocked = await confirm({ token: 'guess-21' }, ip);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: 'TooManyRequests' });
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);

    // Another address is not held back, and neither is `activate` from the blocked one.
    expect((await confirm({ token: 'guess' }, '203.0.113.78')).status).toBe(400);
    const activate = await call('POST', '/auth/activate', { body: { token: 'nope' }, bearer: null, ip });
    expect(activate.status).not.toBe(429);
  });
});
