import { describe, it, expect } from 'vitest';
import { ProfileController, type EmailChangeDeps } from '@api/controllers/profile.controller';
import type {
  IRateLimiter,
  IStorageAdapter,
  IUserProfileRepository,
  IUserRepository,
  OwnProfileRecord,
  UpsertUserProfileInput,
  UpdateUserInput,
} from '@arenaquest/shared/ports';
import { PROFILE_BIO_MAX, PROFILE_NAME_MAX } from '@arenaquest/shared/domain/profile/limits';
import { ROLES } from '@arenaquest/shared/constants/roles';
import type { ControllerResult } from '@api/core/result';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const USER_ID = 'user-profile-1';

// The photo has its own spec, `profile-avatar.controller.spec.ts`; no test in
// this file has a photo, so neither port is ever reached.
const NO_STORAGE = {} as unknown as IStorageAdapter;
const NO_LIMITER = {} as unknown as IRateLimiter;
// The e-mail change has its own spec, `profile-email-change.controller.spec.ts`;
// here nothing is ever pending.
const NO_EMAIL_CHANGE = {
  requests: { findPendingForUser: async () => null },
} as unknown as EmailChangeDeps;
const NO_PHOTO_METHODS = {
  setPendingAvatar: async () => null,
  promotePendingAvatar: async () => null,
  clearAvatar: async () => [],
  listStalePending: async () => [],
} satisfies Partial<IUserProfileRepository>;

interface Stored {
  name: string;
  email: string;
  hasPassword: boolean;
  phone: string | null;
  phoneWhatsapp: boolean;
  phoneTelegram: boolean;
  bio: string;
}

function makeDeps(initial: Partial<Stored> | null = {}) {
  const state: Stored | null =
    initial === null
      ? null
      : {
          name: 'Ana Souza',
          email: 'ana@example.com',
          hasPassword: true,
          phone: null,
          phoneWhatsapp: false,
          phoneTelegram: false,
          bio: '',
          ...initial,
        };
  const upserts: UpsertUserProfileInput[] = [];
  const nameUpdates: Array<Partial<UpdateUserInput>> = [];

  const profiles: IUserProfileRepository = {
    get: async (userId): Promise<OwnProfileRecord | null> => {
      if (!state || userId !== USER_ID) return null;
      return {
        profile: {
          userId,
          phone: state.phone,
          phoneWhatsapp: state.phoneWhatsapp,
          phoneTelegram: state.phoneTelegram,
          bio: state.bio,
          avatar: null,
          updatedAt: null,
        },
        name: state.name,
        email: state.email,
        hasPassword: state.hasPassword,
        pendingAvatar: null,
      };
    },
    // Mirrors the adapter's contract: fields present only, no mark without a number.
    upsert: async (_userId, input) => {
      upserts.push(input);
      if (!state) return;
      if (input.phone !== undefined) state.phone = input.phone;
      if (input.phoneWhatsapp !== undefined) state.phoneWhatsapp = input.phoneWhatsapp;
      if (input.phoneTelegram !== undefined) state.phoneTelegram = input.phoneTelegram;
      if (input.bio !== undefined) state.bio = input.bio;
      if (state.phone === null) {
        state.phoneWhatsapp = false;
        state.phoneTelegram = false;
      }
    },
    // The read-only view has its own fixture, `makeViewDeps`, below.
    getPublic: async () => null,
    getContact: async () => null,
    ...NO_PHOTO_METHODS,
  };

  const users = {
    update: async (_id: string, data: Partial<UpdateUserInput>) => {
      nameUpdates.push(data);
      if (state && data.name !== undefined) state.name = data.name;
      return {} as never;
    },
  } as unknown as IUserRepository;

  return { controller: new ProfileController(profiles, users, NO_STORAGE, NO_LIMITER, NO_EMAIL_CHANGE), upserts, nameUpdates, state };
}

function expectBadRequest(result: ControllerResult<unknown>, field?: string): void {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.status).toBe(400);
  expect(result.error).toBe('BadRequest');
  expect(result.meta?.field).toBe(field);
}

function data<T>(result: ControllerResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.status} ${result.error}`);
  return result.data;
}

// ---------------------------------------------------------------------------
// getOwn
// ---------------------------------------------------------------------------

describe('ProfileController.getOwn', () => {
  it('returns the empty profile of a user who never wrote one', async () => {
    const { controller, upserts } = makeDeps();
    expect(data(await controller.getOwn(USER_ID))).toEqual({
      id: USER_ID,
      name: 'Ana Souza',
      email: 'ana@example.com',
      phone: null,
      phoneWhatsapp: false,
      phoneTelegram: false,
      bio: '',
      avatarUrl: null,
      hasPassword: true,
      pendingEmail: null,
    });
    expect(upserts).toHaveLength(0);
  });

  it('reports hasPassword false for an account without a password', async () => {
    const { controller } = makeDeps({ hasPassword: false });
    expect(data(await controller.getOwn(USER_ID)).hasPassword).toBe(false);
  });

  it('answers 404 when the user no longer exists', async () => {
    const { controller } = makeDeps(null);
    expect(await controller.getOwn(USER_ID)).toMatchObject({ ok: false, status: 404, error: 'NotFound' });
  });
});

// ---------------------------------------------------------------------------
// updateOwn — body shape
// ---------------------------------------------------------------------------

describe('ProfileController.updateOwn — body', () => {
  it('refuses an unknown key and writes nothing', async () => {
    for (const body of [{ email: 'x@y.z' }, { status: 'active' }, { roles: ['admin'] }, { name: 'Valid Name', email: 'x@y.z' }]) {
      const { controller, upserts, nameUpdates } = makeDeps();
      expectBadRequest(await controller.updateOwn(USER_ID, body));
      expect(upserts).toHaveLength(0);
      expect(nameUpdates).toHaveLength(0);
    }
  });

  it('never echoes the refused value', async () => {
    const { controller } = makeDeps();
    const result = await controller.updateOwn(USER_ID, { email: 'secret@example.com', phone: '123' });
    expect(JSON.stringify(result)).not.toContain('secret@example.com');
    const phone = await controller.updateOwn(USER_ID, { phone: '987654321' });
    expect(JSON.stringify(phone)).not.toContain('987654321');
  });

  it('refuses an empty body', async () => {
    const { controller, upserts } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, {}));
    expect(upserts).toHaveLength(0);
  });

  it('refuses a body that is not an object', async () => {
    const { controller } = makeDeps();
    for (const body of [null, undefined, 'x', 3, []]) {
      expectBadRequest(await controller.updateOwn(USER_ID, body));
    }
  });

  it('names the field of a wrong type', async () => {
    const { controller } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { name: 5 }), 'name');
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: 5511987654321 }), 'phone');
    expectBadRequest(await controller.updateOwn(USER_ID, { phoneWhatsapp: 'yes' }), 'phoneWhatsapp');
    expectBadRequest(await controller.updateOwn(USER_ID, { phoneTelegram: 1 }), 'phoneTelegram');
    expectBadRequest(await controller.updateOwn(USER_ID, { bio: null }), 'bio');
  });

  it('answers 404 when the user no longer exists', async () => {
    const { controller } = makeDeps(null);
    expect(await controller.updateOwn(USER_ID, { bio: 'x' })).toMatchObject({ ok: false, status: 404 });
  });
});

// ---------------------------------------------------------------------------
// updateOwn — name
// ---------------------------------------------------------------------------

describe('ProfileController.updateOwn — name', () => {
  it('refuses a 1-character and an 81-character name', async () => {
    const { controller, nameUpdates } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { name: 'A' }), 'name');
    expectBadRequest(await controller.updateOwn(USER_ID, { name: 'a'.repeat(PROFILE_NAME_MAX + 1) }), 'name');
    expect(nameUpdates).toHaveLength(0);
  });

  it('counts the length after trimming', async () => {
    const { controller } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { name: '   A   ' }), 'name');
    expectBadRequest(await controller.updateOwn(USER_ID, { name: '     ' }), 'name');
  });

  it('accepts 2 and 80 characters and stores the trimmed name through the user port', async () => {
    const { controller, nameUpdates, upserts } = makeDeps();
    expect(data(await controller.updateOwn(USER_ID, { name: '  Jo  ' })).name).toBe('Jo');
    const longest = 'b'.repeat(PROFILE_NAME_MAX);
    expect(data(await controller.updateOwn(USER_ID, { name: longest })).name).toBe(longest);
    expect(nameUpdates).toEqual([{ name: 'Jo' }, { name: longest }]);
    // A name-only write does not create a profile row.
    expect(upserts).toHaveLength(0);
  });

  it('writes no name when another field of the same body is refused', async () => {
    const { controller, nameUpdates, upserts } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { name: 'Valid Name', phone: '123' }), 'phone');
    expect(nameUpdates).toHaveLength(0);
    expect(upserts).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// updateOwn — phone and marks
// ---------------------------------------------------------------------------

describe('ProfileController.updateOwn — phone', () => {
  it('refuses a 9-digit and a 16-digit phone', async () => {
    const { controller, upserts } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: '123456789' }), 'phone');
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: '1234567890123456' }), 'phone');
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: 'call me' }), 'phone');
    expect(upserts).toHaveLength(0);
  });

  it('stores a readable number as digits', async () => {
    const { controller, upserts } = makeDeps();
    expect(data(await controller.updateOwn(USER_ID, { phone: '+55 (11) 98765-4321' })).phone).toBe('5511987654321');
    expect(upserts).toEqual([{ phone: '5511987654321' }]);
  });

  it('clears the phone with null and with an empty string', async () => {
    for (const value of [null, '', '   ']) {
      const { controller, upserts } = makeDeps({ phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true });
      const profile = data(await controller.updateOwn(USER_ID, { phone: value }));
      expect(profile).toMatchObject({ phone: null, phoneWhatsapp: false, phoneTelegram: false });
      expect(upserts).toEqual([{ phone: null }]);
    }
  });

  it('refuses a mark with no number stored or sent', async () => {
    const { controller, upserts } = makeDeps();
    expectBadRequest(await controller.updateOwn(USER_ID, { phoneWhatsapp: true }), 'phoneWhatsapp');
    expectBadRequest(await controller.updateOwn(USER_ID, { phoneTelegram: true }), 'phoneTelegram');
    expect(upserts).toHaveLength(0);
  });

  it('refuses a mark asked for in the body that clears the number', async () => {
    const { controller, upserts } = makeDeps({ phone: '5511987654321' });
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: null, phoneWhatsapp: true }), 'phoneWhatsapp');
    expectBadRequest(await controller.updateOwn(USER_ID, { phone: '', phoneTelegram: true }), 'phoneTelegram');
    expect(upserts).toHaveLength(0);
  });

  it('accepts a mark with the number in the same body', async () => {
    const { controller } = makeDeps();
    const profile = data(await controller.updateOwn(USER_ID, { phone: '11 98765-4321', phoneWhatsapp: true, phoneTelegram: true }));
    expect(profile).toMatchObject({ phone: '11987654321', phoneWhatsapp: true, phoneTelegram: true });
  });

  it('accepts a mark against the stored number when phone is absent', async () => {
    const { controller } = makeDeps({ phone: '5511987654321' });
    expect(data(await controller.updateOwn(USER_ID, { phoneTelegram: true }))).toMatchObject({
      phone: '5511987654321',
      phoneWhatsapp: false,
      phoneTelegram: true,
    });
  });

  it('lets a number hold both marks, one or none', async () => {
    const { controller } = makeDeps({ phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true });
    expect(data(await controller.updateOwn(USER_ID, { phoneWhatsapp: false }))).toMatchObject({ phoneWhatsapp: false, phoneTelegram: true });
    expect(data(await controller.updateOwn(USER_ID, { phoneTelegram: false }))).toMatchObject({
      phone: '5511987654321',
      phoneWhatsapp: false,
      phoneTelegram: false,
    });
  });

  it('accepts false marks with no number', async () => {
    const { controller } = makeDeps();
    expect(data(await controller.updateOwn(USER_ID, { phoneWhatsapp: false, phoneTelegram: false }))).toMatchObject({
      phone: null,
      phoneWhatsapp: false,
      phoneTelegram: false,
    });
  });
});

// ---------------------------------------------------------------------------
// updateOwn — bio
// ---------------------------------------------------------------------------

describe('ProfileController.updateOwn — bio', () => {
  it('stores a bio of exactly 500 characters and refuses 501', async () => {
    const { controller, upserts } = makeDeps();
    const exact = 'a'.repeat(PROFILE_BIO_MAX);
    expect(data(await controller.updateOwn(USER_ID, { bio: exact })).bio).toBe(exact);
    expectBadRequest(await controller.updateOwn(USER_ID, { bio: 'a'.repeat(PROFILE_BIO_MAX + 1) }), 'bio');
    expect(upserts).toEqual([{ bio: exact }]);
  });

  it('counts the limit after sanitising, not on what was typed', async () => {
    const { controller } = makeDeps();
    const exact = 'a'.repeat(PROFILE_BIO_MAX);
    // Longer than 500 as typed, exactly 500 once the tags and padding are gone.
    expect(data(await controller.updateOwn(USER_ID, { bio: `  <b>${exact}</b>  ` })).bio).toBe(exact);
    expectBadRequest(await controller.updateOwn(USER_ID, { bio: `<b>${exact}a</b>` }), 'bio');
  });

  it('stores an image as its alt text and HTML without its tags', async () => {
    const { controller } = makeDeps();
    expect(data(await controller.updateOwn(USER_ID, { bio: '![x](https://example.com/p.png)' })).bio).toBe('x');
    expect(data(await controller.updateOwn(USER_ID, { bio: '<b>bold</b>' })).bio).toBe('bold');
  });

  it('keeps Markdown and clears with an empty string', async () => {
    const { controller } = makeDeps();
    expect(data(await controller.updateOwn(USER_ID, { bio: '**dan** [site](https://example.com)' })).bio).toBe(
      '**dan** [site](https://example.com)',
    );
    expect(data(await controller.updateOwn(USER_ID, { bio: '' })).bio).toBe('');
  });
});

describe('ProfileController.updateOwn — several fields', () => {
  it('writes every field present in one call', async () => {
    const { controller, upserts, nameUpdates } = makeDeps();
    const profile = data(
      await controller.updateOwn(USER_ID, { name: 'Ana S.', phone: '(11) 98765-4321', phoneWhatsapp: true, bio: 'oi' }),
    );
    expect(profile).toMatchObject({ name: 'Ana S.', phone: '11987654321', phoneWhatsapp: true, phoneTelegram: false, bio: 'oi' });
    expect(nameUpdates).toEqual([{ name: 'Ana S.' }]);
    expect(upserts).toEqual([{ phone: '11987654321', phoneWhatsapp: true, bio: 'oi' }]);
  });
});

// ---------------------------------------------------------------------------
// viewUser — the read-only view (RFC 0031 section 10)
// ---------------------------------------------------------------------------

const TARGET_ID = 'view-target';
const OTHER_ID = 'view-caller';

/**
 * A store with one visible user. `calls` records which port methods ran, in
 * order: the privacy rule is that `getContact` is absent from it, not that its
 * result was dropped.
 */
function makeViewDeps(opts: { visible?: boolean; contactGone?: boolean } = {}) {
  const calls: string[] = [];
  const profiles = {
    get: async () => {
      calls.push('get');
      return null;
    },
    upsert: async () => {
      calls.push('upsert');
    },
    getPublic: async (userId: string) => {
      calls.push(`getPublic:${userId}`);
      if (opts.visible === false || userId !== TARGET_ID) return null;
      return { userId, name: 'Ana Souza', bio: 'Faixa preta, **2º dan**.', avatar: null };
    },
    getContact: async (userId: string) => {
      calls.push(`getContact:${userId}`);
      if (opts.contactGone || userId !== TARGET_ID) return null;
      return { email: 'ana@example.com', phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: false };
    },
    ...NO_PHOTO_METHODS,
  } satisfies IUserProfileRepository;
  const controller = new ProfileController(profiles, {} as unknown as IUserRepository, NO_STORAGE, NO_LIMITER, NO_EMAIL_CHANGE);
  return { controller, calls };
}

const PUBLIC_HALF = { id: TARGET_ID, name: 'Ana Souza', bio: 'Faixa preta, **2º dan**.', avatarUrl: null };
const CONTACT = { email: 'ana@example.com', phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: false };

describe('ProfileController.viewUser', () => {
  for (const role of [ROLES.STUDENT, ROLES.TUTOR]) {
    it(`gives a ${role} contact: null and never reads the contact data`, async () => {
      const { controller, calls } = makeViewDeps();
      const view = data(await controller.viewUser(OTHER_ID, [role], TARGET_ID));
      expect(view).toEqual({ ...PUBLIC_HALF, contact: null });
      expect(calls).toEqual([`getPublic:${TARGET_ID}`]);
    });
  }

  for (const role of [ROLES.ADMIN, ROLES.CONTENT_CREATOR]) {
    it(`gives a ${role} the contact block`, async () => {
      const { controller, calls } = makeViewDeps();
      const view = data(await controller.viewUser(OTHER_ID, [role], TARGET_ID));
      expect(view).toEqual({ ...PUBLIC_HALF, contact: CONTACT });
      expect(calls).toEqual([`getPublic:${TARGET_ID}`, `getContact:${TARGET_ID}`]);
    });
  }

  it('gives the owner the contact block, whatever their role', async () => {
    const { controller } = makeViewDeps();
    const view = data(await controller.viewUser(TARGET_ID, [ROLES.STUDENT], TARGET_ID));
    expect(view.contact).toEqual(CONTACT);
  });

  it('reads contact for a caller holding a staff role among others', async () => {
    const { controller } = makeViewDeps();
    const view = data(await controller.viewUser(OTHER_ID, [ROLES.STUDENT, ROLES.CONTENT_CREATOR], TARGET_ID));
    expect(view.contact).toEqual(CONTACT);
  });

  it('gives a caller with no role, or an unknown one, contact: null', async () => {
    for (const roles of [[], ['superuser'], ['ADMIN']]) {
      const { controller, calls } = makeViewDeps();
      const view = data(await controller.viewUser(OTHER_ID, roles, TARGET_ID));
      expect(view.contact).toBeNull();
      expect(calls).toEqual([`getPublic:${TARGET_ID}`]);
    }
  });

  it('carries exactly id, name, bio, avatarUrl and contact', async () => {
    const { controller } = makeViewDeps();
    for (const roles of [[ROLES.STUDENT], [ROLES.ADMIN]]) {
      const view = data(await controller.viewUser(OTHER_ID, roles, TARGET_ID));
      expect(Object.keys(view).sort()).toEqual(['avatarUrl', 'bio', 'contact', 'id', 'name']);
    }
    const view = data(await controller.viewUser(OTHER_ID, [ROLES.ADMIN], TARGET_ID));
    expect(Object.keys(view.contact ?? {}).sort()).toEqual(['email', 'phone', 'phoneTelegram', 'phoneWhatsapp']);
  });

  it('is the same 404 for every caller when the store has no visible user, and reads no contact', async () => {
    const results: unknown[] = [];
    for (const [callerId, roles] of [
      [OTHER_ID, [ROLES.STUDENT]],
      [OTHER_ID, [ROLES.ADMIN]],
      [TARGET_ID, [ROLES.STUDENT]], // an owner whose own account is no longer active
    ] as const) {
      const { controller, calls } = makeViewDeps({ visible: false });
      results.push(await controller.viewUser(callerId, roles, TARGET_ID));
      expect(calls).toEqual([`getPublic:${TARGET_ID}`]);
    }
    for (const result of results) expect(result).toEqual({ ok: false, status: 404, error: 'NotFound' });
  });

  it('is the same 404 when the user vanishes between the two reads', async () => {
    const { controller } = makeViewDeps({ contactGone: true });
    expect(await controller.viewUser(OTHER_ID, [ROLES.ADMIN], TARGET_ID)).toEqual({
      ok: false,
      status: 404,
      error: 'NotFound',
    });
  });

  it('never reads the own-profile record or writes', async () => {
    const { controller, calls } = makeViewDeps();
    await controller.viewUser(OTHER_ID, [ROLES.ADMIN], TARGET_ID);
    expect(calls).not.toContain('get');
    expect(calls).not.toContain('upsert');
  });
});
