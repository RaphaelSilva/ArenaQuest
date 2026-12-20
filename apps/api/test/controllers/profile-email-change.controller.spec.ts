import { describe, it, expect, vi, afterEach } from 'vitest';
import { EMAIL_CHANGE_TOKEN_TTL_MS, ProfileController } from '@api/controllers/profile.controller';
import type {
  EmailChangeConsumeResult,
  IAuthAdapter,
  IEmailChangeRepository,
  IMailer,
  IRateLimiter,
  IRefreshTokenRepository,
  IStorageAdapter,
  IUserProfileRepository,
  IUserRepository,
  MailMessage,
  UserRecord,
} from '@arenaquest/shared/ports';
import { Entities } from '@arenaquest/shared/types/entities';
import emailChangePortSource from '../../../../packages/shared/ports/i-email-change-repository.ts?raw';
import userPortSource from '../../../../packages/shared/ports/i-user-repository.ts?raw';
import controllerSource from '../../src/controllers/profile.controller.ts?raw';

/**
 * The e-mail change (RFC 0031 section 8): request, cancel, confirm and
 * `pendingEmail`. Every branch asserts what was — and was not — mailed and
 * written. The wire is pinned by `test/routes/email-change.router.spec.ts`.
 */

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const USER_ID = 'email-change-user';
const OLD_EMAIL = 'ana@example.com';
const NEW_EMAIL = 'ana.nova@example.com';
const TAKEN_EMAIL = 'bruno@example.com';
const PASSWORD = 'Password123';
const WEB = 'https://web.example.com/';

interface StoredRequest {
  plainToken: string;
  userId: string;
  newEmail: string;
  expiresAt: Date;
  consumed: boolean;
}

function makeUser(id: string, email: string, passwordHash: string, name = 'Ana Souza'): UserRecord {
  return {
    id,
    name,
    email,
    passwordHash,
    status: Entities.Config.UserStatus.ACTIVE,
    roles: [],
    groups: [],
    createdAt: new Date(),
    timezone: 'UTC',
  };
}

function makeDeps(opts: { passwordHash?: string; limiterDown?: boolean; mailerDown?: boolean } = {}) {
  const userRows = new Map<string, UserRecord>([
    [USER_ID, makeUser(USER_ID, OLD_EMAIL, opts.passwordHash ?? `hashed:${PASSWORD}`)],
    ['other-user', makeUser('other-user', TAKEN_EMAIL, 'hashed:other', 'Bruno')],
  ]);
  const requests: StoredRequest[] = [];
  const sent: MailMessage[] = [];
  const revoked: string[] = [];
  const hits = new Map<string, number>();
  const verified: string[] = [];

  const users = {
    findById: async (id: string) => {
      const row = userRows.get(id);
      if (!row) return null;
      const { passwordHash: _hash, ...user } = row;
      return user;
    },
    findByEmail: async (email: string) => [...userRows.values()].find((u) => u.email === email) ?? null,
    updateEmail: async (id: string, email: string) => {
      const row = userRows.get(id);
      if (!row) return 'missing' as const;
      if ([...userRows.values()].some((u) => u.id !== id && u.email.toLowerCase() === email.toLowerCase())) {
        return 'taken' as const;
      }
      row.email = email;
      return 'updated' as const;
    },
  } as unknown as IUserRepository;

  const repo: IEmailChangeRepository = {
    create: async (input) => {
      for (let i = requests.length - 1; i >= 0; i--) if (requests[i].userId === input.userId) requests.splice(i, 1);
      requests.push({ ...input, consumed: false });
    },
    findPendingForUser: async (userId, now) => {
      const row = requests.find((r) => r.userId === userId && !r.consumed && r.expiresAt > now);
      return row ? { newEmail: row.newEmail, expiresAt: row.expiresAt } : null;
    },
    consumeByPlainToken: async (plainToken): Promise<EmailChangeConsumeResult> => {
      const row = requests.find((r) => r.plainToken === plainToken);
      if (!row) return { outcome: 'invalid' };
      if (row.consumed) return { outcome: 'already_used' };
      if (row.expiresAt <= new Date()) return { outcome: 'expired' };
      row.consumed = true;
      return { outcome: 'consumed', userId: row.userId, newEmail: row.newEmail };
    },
    deleteAllForUser: async (userId) => {
      for (let i = requests.length - 1; i >= 0; i--) if (requests[i].userId === userId) requests.splice(i, 1);
    },
  };

  const auth = {
    verifyPassword: async (plain: string, stored: string) => {
      verified.push(stored);
      return stored === `hashed:${plain}`;
    },
  } as unknown as IAuthAdapter;

  const refreshTokens = {
    deleteAllForUser: async (userId: string) => {
      revoked.push(userId);
    },
  } as unknown as IRefreshTokenRepository;

  const mailer: IMailer = {
    send: async (message) => {
      if (opts.mailerDown) throw new Error(`smtp refused ${message.to}`);
      sent.push(message);
    },
  };

  // Three an hour, like the container's `rl:email-change:` limiter.
  const rateLimiter = {
    peek: async (key: string) => {
      if (opts.limiterDown) throw new Error('kv down');
      return (hits.get(key) ?? 0) >= 3 ? { allowed: false, retryAfterSeconds: 1800 } : { allowed: true };
    },
    hit: async (key: string) => {
      hits.set(key, (hits.get(key) ?? 0) + 1);
      return { allowed: true };
    },
  } as unknown as IRateLimiter;

  const profiles = {
    get: async (userId: string) => {
      const row = userRows.get(userId);
      if (!row) return null;
      return {
        profile: { userId, phone: null, phoneWhatsapp: false, phoneTelegram: false, bio: '', avatar: null, updatedAt: null },
        name: row.name,
        email: row.email,
        hasPassword: row.passwordHash !== '',
        pendingAvatar: null,
      };
    },
  } as unknown as IUserProfileRepository;

  const controller = new ProfileController(
    profiles,
    users,
    {} as unknown as IStorageAdapter,
    {} as unknown as IRateLimiter,
    { requests: repo, auth, refreshTokens, mailer, webBaseUrl: WEB, rateLimiter },
  );

  const emailOf = (id: string) => userRows.get(id)!.email;
  return { controller, requests, sent, revoked, hits, verified, emailOf, userRows };
}

const body = (over: Record<string, unknown> = {}) => ({ newEmail: NEW_EMAIL, currentPassword: PASSWORD, ...over });

/** The token the mail carried, read the way the page reads it: off the link. */
function tokenIn(message: MailMessage): string {
  const match = message.text.match(/\/auth\/confirm-email\?token=([\w-]+)/);
  if (!match) throw new Error('no confirmation link in the mail');
  return match[1];
}

async function pendingEmailOf(controller: ProfileController): Promise<string | null> {
  const result = await controller.getOwn(USER_ID);
  if (!result.ok) throw new Error('profile read failed');
  return result.data.pendingEmail;
}

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

describe('ProfileController.requestEmailChange', () => {
  it('a valid request stores one request, mails the new address only and leaves the e-mail alone', async () => {
    const { controller, requests, sent, revoked, emailOf } = makeDeps();
    const before = Date.now();

    const result = await controller.requestEmailChange(USER_ID, body());

    expect(result).toEqual({ ok: true, data: null });
    expect(requests).toHaveLength(1);
    expect(requests[0].newEmail).toBe(NEW_EMAIL);
    expect(requests[0].expiresAt.getTime()).toBeGreaterThanOrEqual(before + EMAIL_CHANGE_TOKEN_TTL_MS);
    expect(requests[0].expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + EMAIL_CHANGE_TOKEN_TTL_MS);
    expect(sent.map((m) => m.to)).toEqual([NEW_EMAIL]);
    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(revoked).toEqual([]);
    expect(await pendingEmailOf(controller)).toBe(NEW_EMAIL);
  });

  it('mails a link to the web confirmation page carrying the stored token', async () => {
    const { controller, requests, sent } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());

    // One slash, whatever the configured origin ends with.
    expect(sent[0].text).toContain(`https://web.example.com/auth/confirm-email?token=${requests[0].plainToken}`);
    expect(sent[0].html).toContain(`https://web.example.com/auth/confirm-email?token=${requests[0].plainToken}`);
    expect(requests[0].plainToken.length).toBeGreaterThanOrEqual(43);
  });

  it('trims and lower-cases the address', async () => {
    const { controller, requests, sent } = makeDeps();
    await controller.requestEmailChange(USER_ID, body({ newEmail: '  Ana.Nova@Example.COM ' }));
    expect(requests[0].newEmail).toBe(NEW_EMAIL);
    expect(sent[0].to).toBe(NEW_EMAIL);
  });

  it('a wrong current password is 400 InvalidCurrentPassword: nothing stored, no mail', async () => {
    const { controller, requests, sent } = makeDeps();

    const result = await controller.requestEmailChange(USER_ID, body({ currentPassword: 'not-the-password' }));

    expect(result).toEqual({ ok: false, status: 400, error: 'InvalidCurrentPassword' });
    expect(requests).toHaveLength(0);
    expect(sent).toHaveLength(0);
    expect(await pendingEmailOf(controller)).toBeNull();
  });

  it('a wrong password leaves an earlier pending request in place', async () => {
    const { controller, requests } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    await controller.requestEmailChange(USER_ID, body({ newEmail: 'else@example.com', currentPassword: 'wrong' }));
    expect(requests.map((r) => r.newEmail)).toEqual([NEW_EMAIL]);
  });

  it('an account with no password is 409 EMAIL_CHANGE_UNAVAILABLE, before any password check or budget', async () => {
    const { controller, requests, sent, hits, verified } = makeDeps({ passwordHash: '' });

    const result = await controller.requestEmailChange(USER_ID, body());

    expect(result).toEqual({ ok: false, status: 409, error: 'EMAIL_CHANGE_UNAVAILABLE' });
    expect(verified).toEqual([]);
    expect(hits.size).toBe(0);
    expect(requests).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it('an address another account holds answers like a free one, mails nothing and stores nothing usable', async () => {
    const { controller, requests, sent, emailOf } = makeDeps();

    const result = await controller.requestEmailChange(USER_ID, body({ newEmail: TAKEN_EMAIL }));

    // The same answer and the same pending state as a free address…
    expect(result).toEqual({ ok: true, data: null });
    expect(await pendingEmailOf(controller)).toBe(TAKEN_EMAIL);
    // …but no mail left, so the token exists nowhere outside the store…
    expect(sent).toHaveLength(0);
    // …and even that token could not take the address.
    expect(await controller.confirmEmailChange({ token: requests[0].plainToken })).toEqual({
      ok: false,
      status: 409,
      error: 'EMAIL_TAKEN',
    });
    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(emailOf('other-user')).toBe(TAKEN_EMAIL);
  });

  it('the fourth request in an hour is 429 with retryAfterSeconds; wrong passwords count', async () => {
    const { controller, sent } = makeDeps();

    expect((await controller.requestEmailChange(USER_ID, body())).ok).toBe(true);
    expect((await controller.requestEmailChange(USER_ID, body({ currentPassword: 'wrong' }))).ok).toBe(false);
    expect((await controller.requestEmailChange(USER_ID, body())).ok).toBe(true);

    const fourth = await controller.requestEmailChange(USER_ID, body());
    expect(fourth).toEqual({ ok: false, status: 429, error: 'TooManyRequests', meta: { retryAfterSeconds: 1800 } });
    expect(sent).toHaveLength(2);
  });

  it('a body that fails validation spends no budget', async () => {
    const { controller, hits } = makeDeps();
    await controller.requestEmailChange(USER_ID, body({ newEmail: 'nope' }));
    await controller.requestEmailChange(USER_ID, body({ newEmail: OLD_EMAIL }));
    expect(hits.size).toBe(0);
  });

  it('fails open when the limiter is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { controller, sent } = makeDeps({ limiterDown: true });
    expect((await controller.requestEmailChange(USER_ID, body())).ok).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('a second request invalidates the first link', async () => {
    const { controller, sent, emailOf } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    await controller.requestEmailChange(USER_ID, body({ newEmail: 'segunda@example.com' }));

    expect(await controller.confirmEmailChange({ token: tokenIn(sent[0]) })).toEqual({
      ok: false,
      status: 400,
      error: 'InvalidToken',
    });
    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(await pendingEmailOf(controller)).toBe('segunda@example.com');

    expect((await controller.confirmEmailChange({ token: tokenIn(sent[1]) })).ok).toBe(true);
    expect(emailOf(USER_ID)).toBe('segunda@example.com');
  });

  it('is still accepted when the mail cannot be sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { controller, requests } = makeDeps({ mailerDown: true });
    expect(await controller.requestEmailChange(USER_ID, body())).toEqual({ ok: true, data: null });
    expect(requests).toHaveLength(1);
  });

  it('is 404 for a user that no longer exists', async () => {
    const { controller } = makeDeps();
    expect(await controller.requestEmailChange('ghost', body())).toEqual({ ok: false, status: 404, error: 'NotFound' });
  });

  describe('validation — strict body, fixed codes, nothing echoed', () => {
    const cases: Array<[string, unknown, Record<string, unknown>]> = [
      ['an unknown key', { ...body(), role: 'admin' }, { detail: 'UnknownField' }],
      ['a missing address', { currentPassword: PASSWORD }, { field: 'newEmail', detail: 'Invalid' }],
      ['a malformed address', body({ newEmail: 'not-an-email' }), { field: 'newEmail', detail: 'Invalid' }],
      ['an address over 254 characters', body({ newEmail: `${'a'.repeat(250)}@example.com` }), { field: 'newEmail', detail: 'Invalid' }],
      ['a non-string address', body({ newEmail: 42 }), { field: 'newEmail', detail: 'Invalid' }],
      ['a missing password', { newEmail: NEW_EMAIL }, { field: 'currentPassword', detail: 'Invalid' }],
      ['an empty password', body({ currentPassword: '' }), { field: 'currentPassword', detail: 'Invalid' }],
      ['the current address', body({ newEmail: OLD_EMAIL }), { field: 'newEmail', detail: 'SameEmail' }],
      ['the current address in another case', body({ newEmail: 'ANA@example.com' }), { field: 'newEmail', detail: 'SameEmail' }],
      ['a body that is not an object', 'newEmail', { detail: 'Invalid' }],
    ];

    for (const [name, input, meta] of cases) {
      it(`${name} is 400 BadRequest`, async () => {
        const { controller, requests, sent } = makeDeps();
        const result = await controller.requestEmailChange(USER_ID, input);
        expect(result).toEqual({ ok: false, status: 400, error: 'BadRequest', meta });
        expect(requests).toHaveLength(0);
        expect(sent).toHaveLength(0);
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------

describe('ProfileController.cancelEmailChange', () => {
  it('clears the pending request and its link stops working', async () => {
    const { controller, sent, emailOf } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());

    expect(await controller.cancelEmailChange(USER_ID)).toEqual({ ok: true, data: null });

    expect(await pendingEmailOf(controller)).toBeNull();
    expect(await controller.confirmEmailChange({ token: tokenIn(sent[0]) })).toEqual({
      ok: false,
      status: 400,
      error: 'InvalidToken',
    });
    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
  });

  it('is idempotent: with nothing pending it still succeeds', async () => {
    const { controller } = makeDeps();
    expect(await controller.cancelEmailChange(USER_ID)).toEqual({ ok: true, data: null });
  });
});

// ---------------------------------------------------------------------------
// Confirm
// ---------------------------------------------------------------------------

describe('ProfileController.confirmEmailChange', () => {
  it('a valid token changes the e-mail, revokes every refresh token and mails the old address', async () => {
    const { controller, sent, revoked, emailOf } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    const token = tokenIn(sent[0]);

    const result = await controller.confirmEmailChange({ token });

    expect(result).toEqual({ ok: true, data: null });
    expect(emailOf(USER_ID)).toBe(NEW_EMAIL);
    expect(revoked).toEqual([USER_ID]);
    expect(sent.map((m) => m.to)).toEqual([NEW_EMAIL, OLD_EMAIL]);
    // The notice names the new address and carries no link back in.
    expect(sent[1].text).toContain(NEW_EMAIL);
    expect(sent[1].text).not.toContain('token=');
    expect(sent[1].html).not.toContain('token=');
    expect(await pendingEmailOf(controller)).toBeNull();
  });

  it('a used token is 400 InvalidToken and changes nothing more', async () => {
    const { controller, sent, revoked } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    const token = tokenIn(sent[0]);
    await controller.confirmEmailChange({ token });

    expect(await controller.confirmEmailChange({ token })).toEqual({ ok: false, status: 400, error: 'InvalidToken' });
    expect(revoked).toEqual([USER_ID]);
    expect(sent).toHaveLength(2);
  });

  it('an expired token is 400 InvalidToken and changes nothing', async () => {
    const { controller, requests, sent, revoked, emailOf } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    requests[0].expiresAt = new Date(Date.now() - 1);

    expect(await controller.confirmEmailChange({ token: tokenIn(sent[0]) })).toEqual({
      ok: false,
      status: 400,
      error: 'InvalidToken',
    });
    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(revoked).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it('an unknown token is 400 InvalidToken', async () => {
    const { controller, revoked, sent } = makeDeps();
    expect(await controller.confirmEmailChange({ token: 'never-issued' })).toEqual({
      ok: false,
      status: 400,
      error: 'InvalidToken',
    });
    expect(revoked).toEqual([]);
    expect(sent).toHaveLength(0);
  });

  it('an address taken in the meantime is 409 EMAIL_TAKEN and the request is consumed', async () => {
    const { controller, requests, sent, revoked, emailOf, userRows } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    const token = tokenIn(sent[0]);
    // Someone registers the address before the link is opened.
    userRows.set('late-user', makeUser('late-user', NEW_EMAIL, 'hashed:x', 'Late'));

    expect(await controller.confirmEmailChange({ token })).toEqual({ ok: false, status: 409, error: 'EMAIL_TAKEN' });

    expect(emailOf(USER_ID)).toBe(OLD_EMAIL);
    expect(requests[0].consumed).toBe(true);
    expect(revoked).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(await pendingEmailOf(controller)).toBeNull();
    // Spent: the address being freed later does not revive the link.
    userRows.delete('late-user');
    expect(await controller.confirmEmailChange({ token })).toEqual({ ok: false, status: 400, error: 'InvalidToken' });
  });

  it('a token whose user is gone is 400 InvalidToken', async () => {
    const { controller, sent, userRows } = makeDeps();
    await controller.requestEmailChange(USER_ID, body());
    userRows.delete(USER_ID);
    expect(await controller.confirmEmailChange({ token: tokenIn(sent[0]) })).toEqual({
      ok: false,
      status: 400,
      error: 'InvalidToken',
    });
  });

  it('still succeeds when the notice cannot be sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const deps = makeDeps();
    await deps.controller.requestEmailChange(USER_ID, body());
    const token = tokenIn(deps.sent[0]);
    // The mailer breaks between the request and the confirmation.
    const failing = makeDeps({ mailerDown: true });
    failing.requests.push({ plainToken: token, userId: USER_ID, newEmail: NEW_EMAIL, expiresAt: new Date(Date.now() + 60_000), consumed: false });

    expect(await failing.controller.confirmEmailChange({ token })).toEqual({ ok: true, data: null });
    expect(failing.emailOf(USER_ID)).toBe(NEW_EMAIL);
    expect(failing.revoked).toEqual([USER_ID]);
  });

  describe('validation — strict body', () => {
    const cases: Array<[string, unknown, string]> = [
      ['an unknown key', { token: 'abc', userId: USER_ID }, 'UnknownField'],
      ['a missing token', {}, 'Invalid'],
      ['an empty token', { token: '' }, 'Invalid'],
      ['a non-string token', { token: 123 }, 'Invalid'],
      ['an oversized token', { token: 'x'.repeat(513) }, 'Invalid'],
    ];
    for (const [name, input, detail] of cases) {
      it(`${name} is 400 BadRequest`, async () => {
        const { controller } = makeDeps();
        expect(await controller.confirmEmailChange(input)).toEqual({
          ok: false,
          status: 400,
          error: 'BadRequest',
          meta: { detail },
        });
      });
    }
  });
});

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

describe('e-mail change — nothing private reaches a log line or an error body', () => {
  it('no token, address or password is logged or returned across every branch, failures included', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      });
    }
    const results: unknown[] = [];

    // The happy path, then every refusal.
    const ok = makeDeps();
    results.push(await ok.controller.requestEmailChange(USER_ID, body()));
    const token = tokenIn(ok.sent[0]);
    results.push(await ok.controller.requestEmailChange(USER_ID, body({ currentPassword: 'Wrong-Secret-1' })));
    results.push(await ok.controller.requestEmailChange(USER_ID, body({ newEmail: TAKEN_EMAIL })));
    results.push(await ok.controller.requestEmailChange(USER_ID, body()));
    results.push(await ok.controller.confirmEmailChange({ token: 'never-issued-token' }));
    results.push(await ok.controller.cancelEmailChange(USER_ID));

    // A mailer and a limiter that throw, the mailer quoting the address.
    const broken = makeDeps({ mailerDown: true, limiterDown: true });
    results.push(await broken.controller.requestEmailChange(USER_ID, body()));
    const brokenToken = broken.requests[0].plainToken;
    results.push(await broken.controller.confirmEmailChange({ token: brokenToken }));

    // Both failure paths did log something — the assertion below is not vacuous.
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const haystack = `${lines.join('\n')}\n${JSON.stringify(results)}`;
    for (const secret of [token, brokenToken, 'never-issued-token', OLD_EMAIL, NEW_EMAIL, TAKEN_EMAIL, PASSWORD, 'Wrong-Secret-1']) {
      expect(haystack).not.toContain(secret);
    }
  });
});

// ---------------------------------------------------------------------------
// Ports & Adapters
// ---------------------------------------------------------------------------

describe('no provider leaks into the ports or the controller', () => {
  it.each([
    ['i-email-change-repository.ts', emailChangePortSource],
    ['i-user-repository.ts', userPortSource],
    ['profile.controller.ts', controllerSource],
  ])('%s names no D1, R2, KV or Cloudflare symbol', (_file, source: string) => {
    const imports = source.split('\n').filter((line) => /^\s*(import|export)\b.*\bfrom\b/.test(line)).join('\n');
    expect(imports).not.toMatch(/cloudflare|aws-sdk|adapters\//i);
    expect(source).not.toMatch(/\b(D1Database|D1Result|R2Bucket|R2Object|KVNamespace)\b/);
  });
});
