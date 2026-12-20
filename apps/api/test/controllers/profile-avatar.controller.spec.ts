import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  AVATAR_DOWNLOAD_URL_TTL_SECONDS,
  AVATAR_UPLOAD_URL_TTL_SECONDS,
  ProfileController,
  type EmailChangeDeps,
} from '@api/controllers/profile.controller';
import type {
  ClearAvatarScope,
  IRateLimiter,
  IStorageAdapter,
  IUserProfileRepository,
  IUserRepository,
  OwnProfileRecord,
  StorageObject,
} from '@arenaquest/shared/ports';
import { AVATAR_MAX_BYTES } from '@arenaquest/shared/domain/profile/limits';
import { ROLES } from '@arenaquest/shared/constants/roles';
import type { ControllerResult } from '@api/core/result';
import portSource from '../../../../packages/shared/ports/i-user-profile-repository.ts?raw';
import controllerSource from '../../src/controllers/profile.controller.ts?raw';
import sweepSource from '../../src/jobs/sweep-pending-avatars.ts?raw';

/**
 * The photo lifecycle (RFC 0031 section 6; M35 Task 07) against in-memory
 * ports: every branch of presign, finalize and delete, the order of the writes
 * (`ops` records storage and repository calls as they happen), and what a
 * failing storage leaves behind. The wire is pinned by
 * `test/routes/me-profile-avatar.router.spec.ts`, the SQL by
 * `test/db/d1-user-profile-repository.spec.ts`.
 */

const USER_ID = 'avatar-user';
const UUID_RE = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([1, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))));
const TEXT = new TextEncoder().encode('this is not an image at all');

interface Slot {
  key: string;
  type: string;
}

function makeDeps(opts: { exists?: boolean; avatar?: Slot; pending?: Slot } = {}) {
  const exists = opts.exists !== false;
  const state: { avatar: (Slot & { sizeBytes: number }) | null; pending: Slot | null } = {
    avatar: opts.avatar ? { ...opts.avatar, sizeBytes: 10 } : null,
    pending: opts.pending ?? null,
  };
  /** Storage and repository writes, in the order they happened. */
  const ops: string[] = [];
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const failing = { delete: false, sign: false, limiter: false };
  const hits = new Map<string, number>();

  const profiles: IUserProfileRepository = {
    get: async (userId): Promise<OwnProfileRecord | null> => {
      if (!exists || userId !== USER_ID) return null;
      return {
        profile: {
          userId,
          phone: null,
          phoneWhatsapp: false,
          phoneTelegram: false,
          bio: '',
          avatar: state.avatar ? { ...state.avatar } : null,
          updatedAt: null,
        },
        name: 'Ana Souza',
        email: 'ana@example.com',
        hasPassword: true,
        pendingAvatar: state.pending ? { ...state.pending, at: '2026-12-20 10:00:00' } : null,
      };
    },
    upsert: async () => {},
    getPublic: async (userId) =>
      exists && userId === USER_ID
        ? { userId, name: 'Ana Souza', bio: '', avatar: state.avatar ? { ...state.avatar } : null }
        : null,
    getContact: async () => null,
    setPendingAvatar: async (userId, input) => {
      if (!exists || userId !== USER_ID) return null;
      ops.push(`repo:setPending:${input.key}`);
      const replacedPendingKey = state.pending?.key ?? null;
      state.pending = { key: input.key, type: input.type };
      return { replacedPendingKey };
    },
    promotePendingAvatar: async (_userId, pendingKey, sizeBytes) => {
      if (state.pending?.key !== pendingKey) return null;
      ops.push(`repo:promote:${pendingKey}`);
      const displacedKey = state.avatar?.key ?? null;
      state.avatar = { key: pendingKey, type: state.pending.type, sizeBytes };
      state.pending = null;
      return { displacedKey };
    },
    clearAvatar: async (_userId, scope: ClearAvatarScope) => {
      if (scope.scope === 'pending') {
        if (state.pending?.key !== scope.key) return [];
        ops.push(`repo:clearPending:${scope.key}`);
        state.pending = null;
        return [scope.key];
      }
      const keys = [state.avatar?.key, state.pending?.key].filter((k): k is string => typeof k === 'string');
      if (keys.length === 0) return [];
      ops.push('repo:clearAll');
      state.avatar = null;
      state.pending = null;
      return keys;
    },
    listStalePending: async () => [],
  };

  const storage = {
    getPresignedUploadUrl: vi.fn(async (key: string) => {
      if (failing.sign) throw new Error(`cannot sign ${key}`);
      return `https://storage.test/put/${key}`;
    }),
    getPresignedDownloadUrl: vi.fn(async (key: string) => {
      if (failing.sign) throw new Error(`cannot sign ${key}`);
      return `https://storage.test/get/${key}`;
    }),
    headObject: vi.fn(async (key: string): Promise<StorageObject | null> => {
      const object = objects.get(key);
      if (!object) return null;
      return {
        key,
        size: object.bytes.byteLength,
        lastModified: new Date(0),
        ...(object.contentType ? { contentType: object.contentType } : {}),
      };
    }),
    readHead: vi.fn(async (key: string, bytes: number) => objects.get(key)?.bytes.slice(0, bytes) ?? null),
    deleteObject: vi.fn(async (key: string) => {
      if (failing.delete) throw new Error(`cannot delete ${key}`);
      ops.push(`storage:delete:${key}`);
      objects.delete(key);
    }),
    deleteObjects: vi.fn(async (keys: string[]) => {
      if (failing.delete) throw new Error(`cannot delete ${keys.join(',')}`);
      for (const key of keys) {
        ops.push(`storage:delete:${key}`);
        objects.delete(key);
      }
    }),
  };

  const limiter: IRateLimiter = {
    peek: async (key) => {
      if (failing.limiter) throw new Error('kv down');
      return (hits.get(key) ?? 0) >= 10 ? { allowed: false, retryAfterSeconds: 1800 } : { allowed: true };
    },
    hit: async (key) => {
      hits.set(key, (hits.get(key) ?? 0) + 1);
      return { allowed: true };
    },
  } as IRateLimiter;

  const controller = new ProfileController(
    profiles,
    {} as unknown as IUserRepository,
    storage as unknown as IStorageAdapter,
    limiter,
    // Nothing is pending: the e-mail change has its own spec.
    { requests: { findPendingForUser: async () => null } } as unknown as EmailChangeDeps,
  );
  const put = (key: string, bytes: Uint8Array, contentType?: string) => objects.set(key, { bytes, contentType });
  return { controller, state, ops, objects, storage, failing, hits, put };
}

const body = (over: Record<string, unknown> = {}) => ({
  fileName: 'Minha Foto.JPG',
  contentType: 'image/jpeg',
  sizeBytes: 4096,
  ...over,
});

function data<T>(result: ControllerResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.status} ${result.error}`);
  return result.data;
}

function refusal(result: ControllerResult<unknown>) {
  if (result.ok) throw new Error('expected a refusal');
  return { status: result.status, error: result.error, ...(result.meta ?? {}) };
}

afterEach(() => vi.restoreAllMocks());

// ---------------------------------------------------------------------------
// presign
// ---------------------------------------------------------------------------

describe('ProfileController.presignAvatar', () => {
  it('reserves avatars/{userId}/{uuid}-{sanitised name}, sets it pending and returns a one-hour PUT', async () => {
    const { controller, state, storage } = makeDeps();
    const before = Date.now();
    const upload = data(await controller.presignAvatar(USER_ID, body()));

    expect(state.pending?.key).toMatch(new RegExp(`^avatars/${USER_ID}/${UUID_RE}-minha-foto\\.jpg$`));
    expect(state.pending?.type).toBe('image/jpeg');
    expect(upload).toEqual({ uploadUrl: `https://storage.test/put/${state.pending!.key}`, expiresAt: expect.any(String) });
    const life = Date.parse(upload.expiresAt) - before;
    expect(life).toBeGreaterThanOrEqual(AVATAR_UPLOAD_URL_TTL_SECONDS * 1000);
    expect(life).toBeLessThan(AVATAR_UPLOAD_URL_TTL_SECONDS * 1000 + 5000);
    expect(storage.getPresignedUploadUrl).toHaveBeenCalledWith(state.pending!.key, {
      expiresInSeconds: AVATAR_UPLOAD_URL_TTL_SECONDS,
      contentType: 'image/jpeg',
      maxSizeBytes: 4096,
    });
  });

  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', async (contentType) => {
    const { controller } = makeDeps();
    expect((await controller.presignAvatar(USER_ID, body({ contentType }))).ok).toBe(true);
  });

  it.each(['application/pdf', 'video/mp4', 'image/gif', 'image/svg+xml', 'text/plain'])(
    'refuses %s with 400 and writes nothing',
    async (contentType) => {
      const { controller, state, ops } = makeDeps();
      expect(refusal(await controller.presignAvatar(USER_ID, body({ contentType })))).toEqual({
        status: 400,
        error: 'BadRequest',
        field: 'contentType',
        detail: 'UnsupportedMediaType',
      });
      expect(state.pending).toBeNull();
      expect(ops).toEqual([]);
    },
  );

  it('accepts a file exactly at the ceiling and refuses one byte over with 400', async () => {
    const { controller, state } = makeDeps();
    expect((await controller.presignAvatar(USER_ID, body({ sizeBytes: AVATAR_MAX_BYTES }))).ok).toBe(true);
    state.pending = null;
    expect(refusal(await controller.presignAvatar(USER_ID, body({ sizeBytes: AVATAR_MAX_BYTES + 1 })))).toEqual({
      status: 400,
      error: 'BadRequest',
      field: 'sizeBytes',
      detail: 'FileTooLarge',
      maxBytes: AVATAR_MAX_BYTES,
    });
    expect(state.pending).toBeNull();
  });

  it.each([
    ['an unknown key', body({ userId: 'someone-else' }), undefined, 'UnknownField'],
    ['a missing fileName', { contentType: 'image/jpeg', sizeBytes: 10 }, 'fileName', 'Invalid'],
    ['an empty fileName', body({ fileName: '' }), 'fileName', 'Invalid'],
    ['a zero size', body({ sizeBytes: 0 }), 'sizeBytes', 'Invalid'],
    ['a fractional size', body({ sizeBytes: 10.5 }), 'sizeBytes', 'Invalid'],
    ['a size sent as text', body({ sizeBytes: '10' }), 'sizeBytes', 'Invalid'],
    ['a non-string type', body({ contentType: 7 }), 'contentType', 'Invalid'],
    ['a body that is not an object', 'image/jpeg', undefined, 'Invalid'],
  ])('refuses %s with 400', async (_label, input, field, detail) => {
    const { controller, state } = makeDeps();
    const result = refusal(await controller.presignAvatar(USER_ID, input));
    expect(result).toMatchObject({ status: 400, error: 'BadRequest', detail });
    expect((result as Record<string, unknown>).field).toBe(field);
    expect(state.pending).toBeNull();
  });

  it('a second presign deletes the earlier pending object before replacing the key', async () => {
    const { controller, state, ops, objects, put } = makeDeps();
    data(await controller.presignAvatar(USER_ID, body()));
    const first = state.pending!.key;
    put(first, JPEG, 'image/jpeg');

    data(await controller.presignAvatar(USER_ID, body({ fileName: 'outra.png', contentType: 'image/png' })));
    const second = state.pending!.key;

    expect(second).not.toBe(first);
    expect(objects.has(first)).toBe(false);
    expect(ops.slice(-2)).toEqual([`storage:delete:${first}`, `repo:setPending:${second}`]);
  });

  it('leaves the live photo alone', async () => {
    const live = { key: `avatars/${USER_ID}/live.jpg`, type: 'image/jpeg' };
    const { controller, state, objects, put } = makeDeps({ avatar: live });
    put(live.key, JPEG);
    data(await controller.presignAvatar(USER_ID, body()));
    expect(state.avatar?.key).toBe(live.key);
    expect(objects.has(live.key)).toBe(true);
  });

  it('answers 502 and keeps the earlier pending key when its object cannot be deleted', async () => {
    const earlier = { key: `avatars/${USER_ID}/earlier.jpg`, type: 'image/jpeg' };
    const { controller, state, failing } = makeDeps({ pending: earlier });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.delete = true;
    expect(refusal(await controller.presignAvatar(USER_ID, body()))).toEqual({ status: 502, error: 'StorageUnavailable' });
    expect(state.pending?.key).toBe(earlier.key);
  });

  it('answers 502 and writes nothing when the storage cannot sign', async () => {
    const { controller, state, ops, failing } = makeDeps();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.sign = true;
    expect(refusal(await controller.presignAvatar(USER_ID, body()))).toEqual({ status: 502, error: 'StorageUnavailable' });
    expect(state.pending).toBeNull();
    expect(ops).toEqual([]);
  });

  it('is 404 for a user that no longer exists', async () => {
    const { controller } = makeDeps({ exists: false });
    expect(refusal(await controller.presignAvatar(USER_ID, body()))).toEqual({ status: 404, error: 'NotFound' });
  });

  it('allows ten presigns in the window and refuses the eleventh with 429, counting refused attempts too', async () => {
    const { controller } = makeDeps();
    for (let i = 0; i < 5; i++) expect((await controller.presignAvatar(USER_ID, body())).ok).toBe(true);
    // A refused body still spends the budget.
    for (let i = 0; i < 5; i++) {
      expect(refusal(await controller.presignAvatar(USER_ID, body({ contentType: 'text/plain' }))).status).toBe(400);
    }
    expect(refusal(await controller.presignAvatar(USER_ID, body()))).toEqual({
      status: 429,
      error: 'TooManyRequests',
      retryAfterSeconds: 1800,
    });
  });

  it('fails open when the limiter is down', async () => {
    const { controller, failing } = makeDeps();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.limiter = true;
    expect((await controller.presignAvatar(USER_ID, body())).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// finalize
// ---------------------------------------------------------------------------

describe('ProfileController.finalizeAvatar', () => {
  const PENDING = { key: `avatars/${USER_ID}/pending.jpg`, type: 'image/jpeg' };
  const LIVE = { key: `avatars/${USER_ID}/live.jpg`, type: 'image/jpeg' };

  it('is 409 AVATAR_NOT_PENDING with nothing pending, and touches no storage', async () => {
    const { controller, storage } = makeDeps({ avatar: LIVE });
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toEqual({ status: 409, error: 'AVATAR_NOT_PENDING' });
    expect(storage.headObject).not.toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('is 404 for a user that no longer exists', async () => {
    const { controller } = makeDeps({ exists: false });
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toEqual({ status: 404, error: 'NotFound' });
  });

  it('is 422 NotUploaded while no object was PUT, and keeps the pending upload', async () => {
    const { controller, state } = makeDeps({ pending: PENDING });
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toMatchObject({ status: 422, error: 'NotUploaded' });
    expect(state.pending?.key).toBe(PENDING.key);
  });

  it.each([
    ['image/jpeg', JPEG],
    ['image/png', PNG],
    ['image/webp', WEBP],
  ])('promotes a real %s and returns the profile with its presigned GET', async (type, bytes) => {
    const pending = { key: `avatars/${USER_ID}/pending-file`, type };
    const { controller, state, put, storage } = makeDeps({ pending });
    put(pending.key, bytes, type);

    const profile = data(await controller.finalizeAvatar(USER_ID));

    expect(state.pending).toBeNull();
    expect(state.avatar).toEqual({ key: pending.key, type, sizeBytes: bytes.byteLength });
    expect(profile.avatarUrl).toBe(`https://storage.test/get/${pending.key}`);
    expect(storage.getPresignedDownloadUrl).toHaveBeenCalledWith(pending.key, {
      expiresInSeconds: AVATAR_DOWNLOAD_URL_TTL_SECONDS,
    });
    expect(AVATAR_DOWNLOAD_URL_TTL_SECONDS).toBe(3600);
  });

  it('accepts an object whose storage reports no type', async () => {
    const { controller, state, put } = makeDeps({ pending: PENDING });
    put(PENDING.key, JPEG);
    data(await controller.finalizeAvatar(USER_ID));
    expect(state.avatar?.key).toBe(PENDING.key);
  });

  it('on a replace, promotes first and only then deletes the displaced object', async () => {
    const { controller, ops, objects, put } = makeDeps({ avatar: LIVE, pending: PENDING });
    put(LIVE.key, JPEG, 'image/jpeg');
    put(PENDING.key, JPEG, 'image/jpeg');

    data(await controller.finalizeAvatar(USER_ID));

    expect(ops).toEqual([`repo:promote:${PENDING.key}`, `storage:delete:${LIVE.key}`]);
    expect([...objects.keys()]).toEqual([PENDING.key]);
  });

  it('still succeeds when the displaced object cannot be deleted: the new photo is already live', async () => {
    const { controller, state, failing, put } = makeDeps({ avatar: LIVE, pending: PENDING });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    put(LIVE.key, JPEG, 'image/jpeg');
    put(PENDING.key, JPEG, 'image/jpeg');
    failing.delete = true;

    const profile = data(await controller.finalizeAvatar(USER_ID));
    expect(profile.avatarUrl).toBe(`https://storage.test/get/${PENDING.key}`);
    expect(state.avatar?.key).toBe(PENDING.key);
    // The log line names the error class, never the key (which holds a user id and a file name).
    expect(JSON.stringify(error.mock.calls)).not.toContain('avatars/');
  });

  it.each([
    ['text bytes declared as a JPEG', TEXT, 'image/jpeg', 'image/jpeg'],
    ['PNG bytes declared as a JPEG', PNG, 'image/jpeg', 'image/jpeg'],
    ['a JPEG stored under another type', JPEG, 'image/jpeg', 'text/plain'],
    ['an empty object', new Uint8Array(0), 'image/jpeg', 'image/jpeg'],
    ['a JPEG over the ceiling', Object.assign(new Uint8Array(AVATAR_MAX_BYTES + 1), { 0: 0xff, 1: 0xd8, 2: 0xff }), 'image/jpeg', 'image/jpeg'],
    ['a pending type that is not an image', JPEG, 'application/pdf', 'application/pdf'],
  ])('%s ends in 422 UPLOAD_MISMATCH: object deleted, pending cleared, previous photo untouched', async (_label, bytes, declared, storedType) => {
    const pending = { key: PENDING.key, type: declared };
    const { controller, state, ops, objects, put } = makeDeps({ avatar: LIVE, pending });
    put(LIVE.key, JPEG, 'image/jpeg');
    put(pending.key, bytes, storedType);

    expect(refusal(await controller.finalizeAvatar(USER_ID))).toMatchObject({ status: 422, error: 'UPLOAD_MISMATCH' });

    expect(ops).toEqual([`storage:delete:${pending.key}`, `repo:clearPending:${pending.key}`]);
    expect(state.pending).toBeNull();
    expect(state.avatar?.key).toBe(LIVE.key);
    expect([...objects.keys()]).toEqual([LIVE.key]);
    // The previous photo still resolves.
    expect(data(await controller.getOwn(USER_ID)).avatarUrl).toBe(`https://storage.test/get/${LIVE.key}`);
  });

  it('reads only the leading bytes of the object, never the whole of it', async () => {
    const { controller, storage, put } = makeDeps({ pending: PENDING });
    put(PENDING.key, JPEG, 'image/jpeg');
    data(await controller.finalizeAvatar(USER_ID));
    expect(storage.readHead).toHaveBeenCalledWith(PENDING.key, 32);
  });

  it('a mismatched object that cannot be deleted is 502 and stays pending, so the sweep retries it', async () => {
    const { controller, state, failing, put } = makeDeps({ pending: PENDING });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    put(PENDING.key, TEXT, 'image/jpeg');
    failing.delete = true;
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toEqual({ status: 502, error: 'StorageUnavailable' });
    expect(state.pending?.key).toBe(PENDING.key);
  });

  it('is 409 when a newer presign replaced the upload between the check and the promotion', async () => {
    const { controller, state, storage, put } = makeDeps({ avatar: LIVE, pending: PENDING });
    put(PENDING.key, JPEG, 'image/jpeg');
    storage.readHead.mockImplementationOnce(async () => {
      state.pending = { key: `avatars/${USER_ID}/newer.jpg`, type: 'image/jpeg' };
      return JPEG;
    });
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toEqual({ status: 409, error: 'AVATAR_NOT_PENDING' });
    expect(state.avatar?.key).toBe(LIVE.key);
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('a second finalize of the same upload is 409', async () => {
    const { controller, put } = makeDeps({ pending: PENDING });
    put(PENDING.key, JPEG, 'image/jpeg');
    data(await controller.finalizeAvatar(USER_ID));
    expect(refusal(await controller.finalizeAvatar(USER_ID))).toEqual({ status: 409, error: 'AVATAR_NOT_PENDING' });
  });
});

// ---------------------------------------------------------------------------
// delete
// ---------------------------------------------------------------------------

describe('ProfileController.deleteAvatar', () => {
  const PENDING = { key: `avatars/${USER_ID}/pending.jpg`, type: 'image/jpeg' };
  const LIVE = { key: `avatars/${USER_ID}/live.jpg`, type: 'image/jpeg' };

  it('clears the columns, then deletes both objects', async () => {
    const { controller, state, ops, objects, put } = makeDeps({ avatar: LIVE, pending: PENDING });
    put(LIVE.key, JPEG);
    put(PENDING.key, JPEG);

    const profile = data(await controller.deleteAvatar(USER_ID));

    expect(profile.avatarUrl).toBeNull();
    expect(state).toEqual({ avatar: null, pending: null });
    expect(objects.size).toBe(0);
    expect(ops).toEqual(['repo:clearAll', `storage:delete:${LIVE.key}`, `storage:delete:${PENDING.key}`]);
  });

  it('is a 200 with no photo, and calls no storage', async () => {
    const { controller, storage } = makeDeps();
    expect(data(await controller.deleteAvatar(USER_ID)).avatarUrl).toBeNull();
    expect(data(await controller.deleteAvatar(USER_ID)).avatarUrl).toBeNull();
    expect(storage.deleteObjects).not.toHaveBeenCalled();
  });

  it('removes an upload that was never finalized', async () => {
    const { controller, state, objects, put } = makeDeps({ pending: PENDING });
    put(PENDING.key, JPEG);
    data(await controller.deleteAvatar(USER_ID));
    expect(state.pending).toBeNull();
    expect(objects.size).toBe(0);
  });

  it('still answers 200 with no photo when the storage refuses the delete', async () => {
    const { controller, state, failing } = makeDeps({ avatar: LIVE });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.delete = true;
    expect(data(await controller.deleteAvatar(USER_ID)).avatarUrl).toBeNull();
    expect(state.avatar).toBeNull();
  });

  it('is 404 for a user that no longer exists', async () => {
    const { controller } = makeDeps({ exists: false });
    expect(refusal(await controller.deleteAvatar(USER_ID))).toEqual({ status: 404, error: 'NotFound' });
  });
});

// ---------------------------------------------------------------------------
// avatarUrl in the two profile responses
// ---------------------------------------------------------------------------

describe('avatarUrl', () => {
  const LIVE = { key: `avatars/${USER_ID}/live.jpg`, type: 'image/jpeg' };

  it('is a presigned GET of the live key in the own profile and in the read-only view', async () => {
    const { controller } = makeDeps({ avatar: LIVE });
    expect(data(await controller.getOwn(USER_ID)).avatarUrl).toBe(`https://storage.test/get/${LIVE.key}`);
    expect(data(await controller.viewUser('someone', [ROLES.STUDENT], USER_ID)).avatarUrl).toBe(
      `https://storage.test/get/${LIVE.key}`,
    );
  });

  it('is null without a photo, and no URL is signed', async () => {
    const { controller, storage } = makeDeps();
    expect(data(await controller.getOwn(USER_ID)).avatarUrl).toBeNull();
    expect(data(await controller.viewUser('someone', [ROLES.STUDENT], USER_ID)).avatarUrl).toBeNull();
    expect(storage.getPresignedDownloadUrl).not.toHaveBeenCalled();
  });

  it('never points at an upload that is only pending', async () => {
    const { controller } = makeDeps({ pending: { key: `avatars/${USER_ID}/pending.jpg`, type: 'image/jpeg' } });
    expect(data(await controller.getOwn(USER_ID)).avatarUrl).toBeNull();
  });

  it('a profile read answers without a photo when the URL cannot be signed', async () => {
    const { controller, failing } = makeDeps({ avatar: LIVE });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.sign = true;
    const result = await controller.getOwn(USER_ID);
    expect(data(result)).toMatchObject({ id: USER_ID, avatarUrl: null });
  });

  it('never calls the public URL of the storage', () => {
    expect(controllerSource).not.toContain('getPublicUrl');
  });
});

// ---------------------------------------------------------------------------
// Ports & Adapters
// ---------------------------------------------------------------------------

describe('no provider leaks into the port, the controller or the job', () => {
  it.each([
    ['i-user-profile-repository.ts', portSource],
    ['profile.controller.ts', controllerSource],
    ['sweep-pending-avatars.ts', sweepSource],
  ])('%s names no D1, R2, KV or Cloudflare symbol', (_file, source) => {
    const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*\bfrom\b/.test(line)).join('\n');
    expect(imports).not.toMatch(/cloudflare|aws-sdk|adapters\//i);
    expect(source).not.toMatch(/\b(D1Database|D1Result|R2Bucket|R2Object|KVNamespace)\b/);
  });
});
