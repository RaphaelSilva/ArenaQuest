import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import worker, { type AppEnv } from '../../src/index';
import { JwtAuthAdapter } from '@api/adapters/auth';
import { AVATAR_MAX_BYTES } from '@arenaquest/shared/domain/profile/limits';
import { applyMigrations } from '../helpers/apply-migrations';
import { v1 } from '../helpers/v1';
import jpegFixture from '../fixtures/submissions/sample.jpg?inline';
import textFixture from '../fixtures/submissions/not-a-video.txt?inline';

/**
 * The photo routes through the real Worker, against a real D1, KV and R2
 * (RFC 0031 section 6; M35 Task 07): `POST /me/profile/avatar/presign`,
 * `POST …/finalize`, `DELETE /me/profile/avatar`, `avatarUrl` in both profile
 * responses and the admin storage audit naming a photo's owner. The client's
 * PUT to the presigned URL is simulated with `env.R2.put` on the pending key,
 * as the submissions spec does. Rule branches are owned by
 * `profile-avatar.controller.spec.ts`.
 */

type Json = Record<string, any>;

const NO_STORE = 'private, no-store';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ADMIN_ID = 'avatar-admin';

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

function bytesOf(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
}

const JPEG = bytesOf(jpegFixture);
const TEXT = bytesOf(textFixture);

let auth: JwtAuthAdapter;
let adminToken: string;

async function req(method: string, path: string, token: string | null, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const request = new IncomingRequest(`http://example.com${v1(path)}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ctx = createExecutionContext();
  const res = await worker.fetch(request, env as AppEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

/** A fresh active user per test, so no test inherits another's photo or presign budget. */
async function newUser(name = 'Ana Souza'): Promise<{ id: string; token: string }> {
  const id = crypto.randomUUID();
  const email = `${id}@example.com`;
  await env.DB
    .prepare('INSERT INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
    .bind(id, name, email, 'hash', 'active')
    .run();
  return { id, token: await auth.signAccessToken({ sub: id, email, roles: ['student'] }) };
}

const presignBody = (over: Json = {}): Json => ({
  fileName: 'Minha Foto.JPG',
  contentType: 'image/jpeg',
  sizeBytes: JPEG.byteLength,
  ...over,
});

const presign = (token: string | null, body: unknown = presignBody()) =>
  req('POST', '/me/profile/avatar/presign', token, body);
const finalize = (token: string | null) => req('POST', '/me/profile/avatar/finalize', token);
const remove = (token: string | null) => req('DELETE', '/me/profile/avatar', token);

async function slots(userId: string) {
  return env.DB
    .prepare(
      `SELECT avatar_key, avatar_type, avatar_size_bytes, avatar_pending_key, avatar_pending_type, avatar_pending_at
         FROM user_profiles WHERE user_id = ?`,
    )
    .bind(userId)
    .first<Record<string, string | number | null>>();
}

async function storedKeys(userId: string): Promise<string[]> {
  const listing = await env.R2.list({ prefix: `avatars/${userId}/` });
  return listing.objects.map((o) => o.key).sort();
}

/** Presign, then play the client's PUT with `bytes`; returns the pending key. */
async function presignAndUpload(
  user: { id: string; token: string },
  bytes: Uint8Array = JPEG,
  over: Json = {},
): Promise<string> {
  const res = await presign(user.token, presignBody({ sizeBytes: bytes.byteLength, ...over }));
  expect(res.status).toBe(200);
  const key = (await slots(user.id))!.avatar_pending_key as string;
  await env.R2.put(key, bytes, { httpMetadata: { contentType: (over.contentType as string) ?? 'image/jpeg' } });
  return key;
}

/** A user whose photo is live; returns its key. */
async function withPhoto(user: { id: string; token: string }): Promise<string> {
  const key = await presignAndUpload(user);
  expect((await finalize(user.token)).status).toBe(200);
  return key;
}

beforeAll(async () => {
  await applyMigrations(env.DB);
  auth = new JwtAuthAdapter({ secret: env.JWT_SECRET, pbkdf2Iterations: 1 });
  await env.DB
    .prepare('INSERT OR IGNORE INTO users (id, name, email, password_hash, status) VALUES (?, ?, ?, ?, ?)')
    .bind(ADMIN_ID, 'Admin', 'avatar-admin@example.com', 'hash', 'active')
    .run();
  adminToken = await auth.signAccessToken({ sub: ADMIN_ID, email: 'avatar-admin@example.com', roles: ['admin'] });
});

describe('auth', () => {
  it.each([
    ['presign', () => presign(null)],
    ['finalize', () => finalize(null)],
    ['delete', () => remove(null)],
  ])('%s is 401 without a token', async (_label, call) => {
    expect((await call()).status).toBe(401);
  });
});

describe('POST /me/profile/avatar/presign', () => {
  it('answers { uploadUrl, expiresAt } and records the pending upload under avatars/{userId}/', async () => {
    const user = await newUser();
    const before = Date.now();
    const res = await presign(user.token);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    const body = (await res.json()) as Json;
    expect(Object.keys(body).sort()).toEqual(['expiresAt', 'uploadUrl']);
    expect(Date.parse(body.expiresAt) - before).toBeGreaterThanOrEqual(3600_000);

    const row = await slots(user.id);
    expect(row?.avatar_pending_key).toMatch(new RegExp(`^avatars/${user.id}/${UUID}-minha-foto\\.jpg$`));
    expect(row).toMatchObject({ avatar_pending_type: 'image/jpeg', avatar_key: null });
    expect(row?.avatar_pending_at).not.toBeNull();

    // A presigned PUT for exactly that key, good for one hour, with the declared
    // type and length signed into it: the storage refuses any other body size.
    const url = new URL(body.uploadUrl);
    expect(decodeURIComponent(url.pathname)).toContain(row!.avatar_pending_key as string);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-length');
  });

  it.each([
    ['a PDF', { contentType: 'application/pdf', fileName: 'a.pdf' }, 'contentType', 'UnsupportedMediaType'],
    ['a video', { contentType: 'video/mp4', fileName: 'a.mp4' }, 'contentType', 'UnsupportedMediaType'],
    ['a GIF', { contentType: 'image/gif', fileName: 'a.gif' }, 'contentType', 'UnsupportedMediaType'],
    ['a size over the ceiling', { sizeBytes: AVATAR_MAX_BYTES + 1 }, 'sizeBytes', 'FileTooLarge'],
  ])('refuses %s with 400 and records nothing', async (_label, over, field, detail) => {
    const user = await newUser();
    const res = await presign(user.token, presignBody(over));
    expect(res.status).toBe(400);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(await res.json()).toMatchObject({ error: 'BadRequest', field, detail });
    expect(await slots(user.id)).toBeNull();
  });

  it('says the ceiling on a file that is too large', async () => {
    const user = await newUser();
    const res = await presign(user.token, presignBody({ sizeBytes: AVATAR_MAX_BYTES + 1 }));
    expect(await res.json()).toEqual({ error: 'BadRequest', field: 'sizeBytes', detail: 'FileTooLarge', maxBytes: 5 * 1024 * 1024 });
  });

  it('is strict: an unknown key is a 400, never dropped', async () => {
    const user = await newUser();
    const res = await presign(user.token, presignBody({ userId: 'someone-else' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'BadRequest', detail: 'UnknownField' });
  });

  it('a second presign deletes the earlier pending object', async () => {
    const user = await newUser();
    const first = await presignAndUpload(user);
    expect(await env.R2.head(first)).not.toBeNull();

    expect((await presign(user.token)).status).toBe(200);

    const second = (await slots(user.id))!.avatar_pending_key as string;
    expect(second).not.toBe(first);
    expect(await env.R2.head(first)).toBeNull();
    expect(await storedKeys(user.id)).toEqual([]);
  });

  it('the eleventh presign in an hour is 429 with Retry-After; another user is unaffected', async () => {
    const user = await newUser();
    const other = await newUser('Bia');
    for (let i = 0; i < 10; i++) {
      expect((await presign(user.token)).status).toBe(200);
    }
    const blocked = await presign(user.token);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await blocked.json()).toMatchObject({ error: 'TooManyRequests', retryAfterSeconds: expect.any(Number) });

    expect((await presign(other.token)).status).toBe(200);
  });
});

describe('POST /me/profile/avatar/finalize', () => {
  it('is 409 AVATAR_NOT_PENDING with nothing pending', async () => {
    const user = await newUser();
    const res = await finalize(user.token);
    expect(res.status).toBe(409);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(await res.json()).toEqual({ error: 'AVATAR_NOT_PENDING' });
  });

  it('is 422 NotUploaded before the PUT, and the upload is still waiting', async () => {
    const user = await newUser();
    await presign(user.token);
    const res = await finalize(user.token);
    expect(res.status).toBe(422);
    expect(((await res.json()) as Json).error).toBe('NotUploaded');
    expect((await slots(user.id))?.avatar_pending_key).not.toBeNull();
  });

  it('promotes a real JPEG and returns the profile with a presigned GET of it', async () => {
    const user = await newUser();
    const key = await presignAndUpload(user);

    const res = await finalize(user.token);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    const profile = (await res.json()) as Json;
    expect(Object.keys(profile).sort()).toEqual(
      ['avatarUrl', 'bio', 'email', 'hasPassword', 'id', 'name', 'pendingEmail', 'phone', 'phoneTelegram', 'phoneWhatsapp'],
    );
    const url = new URL(profile.avatarUrl);
    expect(decodeURIComponent(url.pathname)).toContain(key);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();

    expect(await slots(user.id)).toEqual({
      avatar_key: key,
      avatar_type: 'image/jpeg',
      avatar_size_bytes: JPEG.byteLength,
      avatar_pending_key: null,
      avatar_pending_type: null,
      avatar_pending_at: null,
    });
    expect(await storedKeys(user.id)).toEqual([key]);

    // Finalizing twice is not a second promotion.
    expect((await finalize(user.token)).status).toBe(409);
  });

  it('a text file renamed .jpg is 422 UPLOAD_MISMATCH: no object, no pending columns, the previous photo still resolves', async () => {
    const user = await newUser();
    const previous = await withPhoto(user);

    const fake = await presignAndUpload(user, TEXT, { fileName: 'notes.jpg' });
    const res = await finalize(user.token);

    expect(res.status).toBe(422);
    expect(((await res.json()) as Json).error).toBe('UPLOAD_MISMATCH');
    expect(await env.R2.head(fake)).toBeNull();
    expect(await slots(user.id)).toMatchObject({
      avatar_key: previous,
      avatar_pending_key: null,
      avatar_pending_type: null,
      avatar_pending_at: null,
    });

    const profile = (await (await req('GET', '/me/profile', user.token)).json()) as Json;
    expect(decodeURIComponent(new URL(profile.avatarUrl).pathname)).toContain(previous);
    expect(await env.R2.head(previous)).not.toBeNull();
    expect(await storedKeys(user.id)).toEqual([previous]);
  });

  it('a mismatched first upload leaves a user with no photo and nothing stored', async () => {
    const user = await newUser();
    await presignAndUpload(user, TEXT);
    expect((await finalize(user.token)).status).toBe(422);
    expect(await storedKeys(user.id)).toEqual([]);
    expect(((await (await req('GET', '/me/profile', user.token)).json()) as Json).avatarUrl).toBeNull();
  });

  it('after a successful replace exactly one object exists under avatars/{userId}/', async () => {
    const user = await newUser();
    const first = await withPhoto(user);
    const second = await presignAndUpload(user);
    expect(await storedKeys(user.id)).toEqual([first, second].sort());

    expect((await finalize(user.token)).status).toBe(200);

    expect(await storedKeys(user.id)).toEqual([second]);
    expect((await slots(user.id))?.avatar_key).toBe(second);
  });
});

describe('DELETE /me/profile/avatar', () => {
  it('removes the photo and a waiting upload, leaving no object', async () => {
    const user = await newUser();
    await withPhoto(user);
    await presignAndUpload(user);
    expect(await storedKeys(user.id)).toHaveLength(2);

    const res = await remove(user.token);

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe(NO_STORE);
    expect(((await res.json()) as Json).avatarUrl).toBeNull();
    expect(await storedKeys(user.id)).toEqual([]);
    expect(await slots(user.id)).toMatchObject({ avatar_key: null, avatar_pending_key: null });
  });

  it('is 200 when there was no photo, and creates no profile row', async () => {
    const user = await newUser();
    const res = await remove(user.token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: user.id, avatarUrl: null });
    expect(await slots(user.id)).toBeNull();
    expect((await remove(user.token)).status).toBe(200);
  });
});

describe('avatarUrl in the two profile responses', () => {
  it('is null without a photo and a presigned GET with one, in GET /me/profile and GET /users/{id}/profile', async () => {
    const user = await newUser();
    const viewer = await newUser('Bia');

    expect(((await (await req('GET', '/me/profile', user.token)).json()) as Json).avatarUrl).toBeNull();
    expect(((await (await req('GET', `/users/${user.id}/profile`, viewer.token)).json()) as Json).avatarUrl).toBeNull();

    const key = await withPhoto(user);

    for (const res of [
      await req('GET', '/me/profile', user.token),
      await req('GET', `/users/${user.id}/profile`, viewer.token),
      await req('GET', `/users/${user.id}/profile`, adminToken),
    ]) {
      expect(res.status).toBe(200);
      const url = new URL(((await res.json()) as Json).avatarUrl);
      expect(decodeURIComponent(url.pathname)).toContain(key);
      expect(url.searchParams.get('X-Amz-Expires')).toBe('3600');
      expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
    }
  });

  it('an upload still waiting is never shown as the photo', async () => {
    const user = await newUser();
    await presignAndUpload(user);
    expect(((await (await req('GET', '/me/profile', user.token)).json()) as Json).avatarUrl).toBeNull();
  });
});

describe('the admin storage audit (RFC 0018)', () => {
  it('names the owner of a photo and of a waiting upload, and reports neither as an orphan', async () => {
    const user = await newUser('Carla Dias');
    const live = await withPhoto(user);
    const pending = await presignAndUpload(user);

    const browse = await req('GET', `/admin/storage/browse?prefix=${encodeURIComponent(`avatars/${user.id}/`)}`, adminToken);
    expect(browse.status).toBe(200);
    const objects = ((await browse.json()) as Json).objects as Json[];
    const by = new Map(objects.map((o) => [o.key, o]));

    expect(by.get(live)).toMatchObject({ status: 'linked', hint: null });
    expect(by.get(live)!.references).toEqual([
      { kind: 'avatar', key: live, userId: user.id, user: { id: user.id, name: 'Carla Dias' }, contentType: 'image/jpeg' },
    ]);
    expect(by.get(pending)).toMatchObject({ status: 'pending', hint: null });
    expect(by.get(pending)!.references).toEqual([
      { kind: 'avatar-pending', key: pending, userId: user.id, user: { id: user.id, name: 'Carla Dias' }, contentType: 'image/jpeg' },
    ]);

    // The bucket-wide audit lists what is not linked: the live photo is absent,
    // the waiting upload is `pending`, and no avatar key is an orphan.
    const audit = await req('GET', '/admin/storage/audit', adminToken);
    expect(audit.status).toBe(200);
    const audited = (((await audit.json()) as Json).objects as Json[]).filter((o) => o.key.startsWith(`avatars/${user.id}/`));
    expect(audited.map((o) => [o.key, o.status])).toEqual([[pending, 'pending']]);
  });
});

describe('OpenAPI', () => {
  it('lists the three photo operations', async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(new IncomingRequest('http://example.com/openapi.json'), env as AppEnv, ctx);
    await waitOnExecutionContext(ctx);
    const doc = (await res.json()) as {
      components: { schemas: Record<string, { properties?: Record<string, unknown>; additionalProperties?: unknown }> };
      paths: Record<string, Record<string, { responses: Record<string, unknown>; security?: unknown; requestBody?: unknown }>>;
    };

    const presignOp = doc.paths['/v1/me/profile/avatar/presign'].post;
    expect(Object.keys(presignOp.responses).sort()).toEqual(['200', '400', '404', '429', '502']);
    expect(presignOp.security).toEqual([{ bearerAuth: [] }]);
    expect(Object.keys(doc.components.schemas.PresignAvatarBody.properties ?? {}).sort()).toEqual(
      ['contentType', 'fileName', 'sizeBytes'],
    );
    expect(doc.components.schemas.PresignAvatarBody.additionalProperties).toBe(false);
    expect(Object.keys(doc.components.schemas.AvatarUpload.properties ?? {}).sort()).toEqual(['expiresAt', 'uploadUrl']);

    const finalizeOp = doc.paths['/v1/me/profile/avatar/finalize'].post;
    expect(Object.keys(finalizeOp.responses).sort()).toEqual(['200', '404', '409', '422', '502']);
    expect(finalizeOp.requestBody).toBeUndefined();

    const deleteOp = doc.paths['/v1/me/profile/avatar'].delete;
    expect(Object.keys(deleteOp.responses).sort()).toEqual(['200', '404']);
  });
});
