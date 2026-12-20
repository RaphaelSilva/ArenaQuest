import { act, render, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '@web/lib/profile-api';

const getProfile = vi.fn<() => Promise<Profile>>();
let client = { profile: { getProfile } };

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => client,
}));

import { ProfileProvider, useProfile } from '../profile-context';

const marina: Profile = {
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

function load() {
  return renderHook(() => useProfile(), { wrapper: ProfileProvider });
}

/** `status:name`, the two things every assertion below reads. */
const state = (hook: { current: ReturnType<typeof useProfile> }) =>
  `${hook.current.status}:${hook.current.profile?.name ?? '-'}`;

beforeEach(() => {
  vi.clearAllMocks();
  client = { profile: { getProfile } };
  getProfile.mockResolvedValue(marina);
});

describe('ProfileProvider', () => {
  it('starts with no profile, then exposes the loaded one', async () => {
    const { result } = load();
    expect(state(result)).toBe('loading:-');
    await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));
  });

  it('loads once per session, even when the API client is rebuilt by a token refresh', async () => {
    const { result, rerender } = load();
    await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

    client = { profile: { getProfile } };
    rerender();
    rerender();
    expect(getProfile).toHaveBeenCalledTimes(1);
  });

  it('reports a failed load without throwing, and recovers on refresh()', async () => {
    getProfile.mockRejectedValueOnce(new Error('down'));
    const { result } = load();
    await waitFor(() => expect(state(result)).toBe('error:-'));

    await act(() => result.current.refresh());
    expect(state(result)).toBe('ready:Marina Tavares');
  });

  it('refresh() reads the profile again', async () => {
    const { result } = load();
    await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

    getProfile.mockResolvedValue({ ...marina, name: 'Marina T.' });
    await act(() => result.current.refresh());
    expect(state(result)).toBe('ready:Marina T.');
    expect(getProfile).toHaveBeenCalledTimes(2);
  });

  it('keeps the profile it has when a later refresh fails', async () => {
    const { result } = load();
    await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

    getProfile.mockRejectedValueOnce(new Error('down'));
    await act(() => result.current.refresh());
    expect(state(result)).toBe('ready:Marina Tavares');
  });

  it('setProfile() replaces the profile without a request', async () => {
    const { result } = load();
    await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

    act(() => result.current.setProfile({ ...marina, name: 'Marina Souza' }));
    expect(state(result)).toBe('ready:Marina Souza');
    expect(getProfile).toHaveBeenCalledTimes(1);
  });

  it('refuses to be read outside its provider', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    function Outside() {
      useProfile();
      return null;
    }
    expect(() => render(<Outside />)).toThrow(/ProfileProvider/);
    quiet.mockRestore();
  });
});
