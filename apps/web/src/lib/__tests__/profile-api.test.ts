import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HttpTransport } from '../api-client';
import { ProfileApiError, confirmEmailChange, createProfileApi, profileFirstName, profileInitials } from '../profile-api';

const profile = {
  id: 'u1',
  name: 'Marina Tavares',
  email: 'marina@example.com',
  phone: null,
  phoneWhatsapp: false,
  phoneTelegram: false,
  bio: '',
  avatarUrl: null,
  hasPassword: true,
  pendingEmail: null,
};

function transport(status: number, body: unknown) {
  return vi.fn<HttpTransport>(async () => new Response(JSON.stringify(body), { status }));
}

describe('createProfileApi', () => {
  it('reads the caller\'s profile from /me/profile', async () => {
    const http = transport(200, profile);
    await expect(createProfileApi(http).getProfile()).resolves.toEqual(profile);
    expect(http).toHaveBeenCalledWith('GET', '/me/profile', undefined);
  });

  it('PATCHes exactly the fields it was given', async () => {
    const http = transport(200, { ...profile, phone: '5511987654321' });
    await createProfileApi(http).updateProfile({ phone: '5511987654321', phoneWhatsapp: true });
    expect(http).toHaveBeenCalledWith('PATCH', '/me/profile', {
      body: JSON.stringify({ phone: '5511987654321', phoneWhatsapp: true }),
    });
  });

  it('reads someone else\'s profile from /users/{id}/profile', async () => {
    const view = { id: 'u2', name: 'Ana Souza', bio: '', avatarUrl: null, contact: null };
    const http = transport(200, view);
    await expect(createProfileApi(http).getUserProfile('u2')).resolves.toEqual(view);
    expect(http).toHaveBeenCalledWith('GET', '/users/u2/profile', undefined);
  });

  it('escapes the id it puts in the path', async () => {
    const http = transport(404, { error: 'NotFound' });
    await createProfileApi(http).getUserProfile('../me').catch(() => {});
    expect(http).toHaveBeenCalledWith('GET', '/users/..%2Fme/profile', undefined);
  });

  it('reports any miss on a read-only profile as NotFound', async () => {
    const http = transport(404, { error: 'NotFound' });
    const error = await createProfileApi(http).getUserProfile('nobody').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProfileApiError);
    expect((error as ProfileApiError).code).toBe('NotFound');
  });

  it('carries the field and the code of a refusal', async () => {
    const http = transport(400, { error: 'BadRequest', field: 'phone', detail: 'InvalidPhone' });
    const error = await createProfileApi(http).updateProfile({ phone: '1' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProfileApiError);
    expect(error).toMatchObject({ code: 'BadRequest', status: 400, field: 'phone', detail: 'InvalidPhone' });
  });

  it('ignores a field or a code it does not know', async () => {
    const http = transport(400, { error: 'BadRequest', field: 'roles', detail: 'Whatever' });
    const error = await createProfileApi(http).updateProfile({ name: 'x' }).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'BadRequest', field: undefined, detail: undefined });
  });

  it.each([
    [401, 'Unauthorized'],
    [404, 'NotFound'],
    [500, 'Unknown'],
  ])('maps a %i to %s', async (status, code) => {
    const error = await createProfileApi(transport(status, {})).getProfile().catch((e: unknown) => e);
    expect(error).toMatchObject({ code, status });
  });

  it('reports a transport failure as NetworkError', async () => {
    const http = vi.fn<HttpTransport>(async () => { throw new TypeError('offline'); });
    const error = await createProfileApi(http).getProfile().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'NetworkError', status: 0 });
  });
});

describe('profileInitials / profileFirstName', () => {
  it.each([
    ['Marina Tavares', 'MT', 'Marina'],
    ['  marina   de souza tavares ', 'MT', 'marina'],
    ['Marina', 'M', 'Marina'],
    ['Élcio Ávila', 'ÉÁ', 'Élcio'],
    ['', '', ''],
  ])('%j → %j, %j', (name, initials, first) => {
    expect(profileInitials(name)).toBe(initials);
    expect(profileFirstName(name)).toBe(first);
  });
});

describe('createProfileApi — the photo', () => {
  const UPLOAD_URL = 'https://storage.example.com/avatars/u1/a.jpg?X-Amz-Signature=abc';
  const blob = new Blob([new Uint8Array(10)], { type: 'image/jpeg' });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('presigns with the declared name, type and size', async () => {
    const upload = { uploadUrl: UPLOAD_URL, expiresAt: '2026-01-01T00:00:00.000Z' };
    const http = transport(200, upload);
    const input = { fileName: 'avatar.jpg', contentType: 'image/jpeg' as const, sizeBytes: 10 };
    await expect(createProfileApi(http).presignAvatar(input)).resolves.toEqual(upload);
    expect(http).toHaveBeenCalledWith('POST', '/me/profile/avatar/presign', { body: JSON.stringify(input) });
  });

  it('reports a rate-limited presign as TooManyRequests', async () => {
    const http = transport(429, { error: 'TooManyRequests', retryAfterSeconds: 120 });
    const error = await createProfileApi(http)
      .presignAvatar({ fileName: 'avatar.jpg', contentType: 'image/jpeg', sizeBytes: 10 })
      .catch((e: unknown) => e);
    expect((error as ProfileApiError).code).toBe('TooManyRequests');
  });

  it('PUTs the blob straight to the signed address, outside the API transport and with no token', async () => {
    const put = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', put);
    const http = transport(200, {});

    await createProfileApi(http).uploadAvatar(UPLOAD_URL, blob);

    expect(http).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledWith(UPLOAD_URL, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
  });

  it('reports a refused or unreachable PUT as UploadFailed', async () => {
    const api = createProfileApi(transport(200, {}));

    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 403 })));
    const refused = await api.uploadAvatar(UPLOAD_URL, blob).catch((e: unknown) => e);
    expect((refused as ProfileApiError).code).toBe('UploadFailed');
    expect((refused as ProfileApiError).status).toBe(403);

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const unreachable = await api.uploadAvatar(UPLOAD_URL, blob).catch((e: unknown) => e);
    expect((unreachable as ProfileApiError).code).toBe('UploadFailed');
  });

  it('finalizes with no body and returns the profile', async () => {
    const withPhoto = { ...profile, avatarUrl: 'https://storage.example.com/a.jpg' };
    const http = transport(200, withPhoto);
    await expect(createProfileApi(http).finalizeAvatar()).resolves.toEqual(withPhoto);
    expect(http).toHaveBeenCalledWith('POST', '/me/profile/avatar/finalize', undefined);
  });

  it('throws on a finalize the API refused', async () => {
    const http = transport(422, { error: 'UPLOAD_MISMATCH' });
    const error = await createProfileApi(http).finalizeAvatar().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProfileApiError);
    expect((error as ProfileApiError).status).toBe(422);
  });

  it('removes the photo with DELETE and returns the profile', async () => {
    const http = transport(200, profile);
    await expect(createProfileApi(http).removeAvatar()).resolves.toEqual(profile);
    expect(http).toHaveBeenCalledWith('DELETE', '/me/profile/avatar', undefined);
  });
});

describe('createProfileApi — the e-mail change', () => {
  const input = { newEmail: 'new@example.org', currentPassword: 'Student1234!' };

  async function refusal(status: number, body: unknown) {
    const http = vi.fn<HttpTransport>(async () => new Response(JSON.stringify(body), { status }));
    return (await createProfileApi(http).requestEmailChange(input).catch((e: unknown) => e)) as ProfileApiError;
  }

  it('POSTs the new address and the current password, and reads no body from the 202', async () => {
    const http = vi.fn<HttpTransport>(async () => new Response(null, { status: 202 }));
    await expect(createProfileApi(http).requestEmailChange(input)).resolves.toBeUndefined();
    expect(http).toHaveBeenCalledWith('POST', '/me/email-change', { body: JSON.stringify(input) });
  });

  it('maps a wrong password onto InvalidCurrentPassword, on the password field', async () => {
    const error = await refusal(400, { error: 'InvalidCurrentPassword' });
    expect(error.code).toBe('InvalidCurrentPassword');
    expect(error.field).toBe('currentPassword');
  });

  it('keeps the field and detail of a BadRequest', async () => {
    const error = await refusal(400, { error: 'BadRequest', field: 'newEmail', detail: 'SameEmail' });
    expect(error.code).toBe('BadRequest');
    expect(error.field).toBe('newEmail');
    expect(error.detail).toBe('SameEmail');
  });

  it('maps a passwordless account onto EmailChangeUnavailable', async () => {
    expect((await refusal(409, { error: 'EMAIL_CHANGE_UNAVAILABLE' })).code).toBe('EmailChangeUnavailable');
  });

  it('carries the wait of a 429', async () => {
    const error = await refusal(429, { error: 'TooManyRequests', retryAfterSeconds: 1200 });
    expect(error.code).toBe('TooManyRequests');
    expect(error.retryAfterSeconds).toBe(1200);
  });

  it('cancels with DELETE and reads no body from the 204', async () => {
    const http = vi.fn<HttpTransport>(async () => new Response(null, { status: 204 }));
    await expect(createProfileApi(http).cancelEmailChange()).resolves.toBeUndefined();
    expect(http).toHaveBeenCalledWith('DELETE', '/me/email-change', undefined);
  });
});

describe('confirmEmailChange', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function answer(status: number, body?: unknown) {
    const fetchMock = vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('POSTs the token with no credentials and reads no body from the 200', async () => {
    const fetchMock = answer(200);
    await expect(confirmEmailChange('tok')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/v1\/auth\/confirm-email-change$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify({ token: 'tok' }));
    expect(init.credentials).toBeUndefined();
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it.each([
    [400, { error: 'InvalidToken' }, 'InvalidToken'],
    [400, { error: 'BadRequest', detail: 'Invalid' }, 'InvalidToken'],
    [404, { error: 'NotFound' }, 'InvalidToken'],
    [409, { error: 'EMAIL_TAKEN' }, 'EmailTaken'],
    [429, { error: 'TooManyRequests' }, 'TooManyRequests'],
    [500, { error: 'Boom' }, 'Unknown'],
  ])('maps %i %j onto %s', async (status, body, code) => {
    answer(status, body);
    const error = (await confirmEmailChange('tok').catch((e: unknown) => e)) as ProfileApiError;
    expect(error).toBeInstanceOf(ProfileApiError);
    expect(error.code).toBe(code);
  });

  it('reports an unreachable API as NetworkError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const error = (await confirmEmailChange('tok').catch((e: unknown) => e)) as ProfileApiError;
    expect(error.code).toBe('NetworkError');
  });
});
