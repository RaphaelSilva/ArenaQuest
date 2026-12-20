import { describe, expect, it, vi } from 'vitest';
import type { HttpTransport } from '../api-client';
import { ProfileApiError, createProfileApi, profileFirstName, profileInitials } from '../profile-api';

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
