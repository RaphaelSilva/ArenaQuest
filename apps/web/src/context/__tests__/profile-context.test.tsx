import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

  describe('an ageing photo address', () => {
    const PHOTO = 'https://storage.example.com/avatars/u1/a.jpg?sig=1';
    const withPhoto: Profile = { ...marina, avatarUrl: PHOTO };
    let now = 0;

    beforeEach(() => {
      now = 1_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => now);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const minutes = (n: number) => n * 60 * 1000;
    const focus = () => act(async () => { window.dispatchEvent(new Event('focus')); });

    it('reads the profile again when the tab regains focus more than 50 minutes after the load', async () => {
      getProfile.mockResolvedValue(withPhoto);
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(51);
      getProfile.mockResolvedValue({ ...withPhoto, avatarUrl: `${PHOTO}&renewed=1` });
      await focus();

      expect(getProfile).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.profile?.avatarUrl).toBe(`${PHOTO}&renewed=1`));
    });

    it('does the same when the tab becomes visible again', async () => {
      getProfile.mockResolvedValue(withPhoto);
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(51);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(getProfile).toHaveBeenCalledTimes(2);
    });

    it('leaves a younger address alone', async () => {
      getProfile.mockResolvedValue(withPhoto);
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(49);
      await focus();
      expect(getProfile).toHaveBeenCalledTimes(1);
    });

    it('asks nothing for a profile without a photo, however old', async () => {
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(600);
      await focus();
      expect(getProfile).toHaveBeenCalledTimes(1);
    });

    it('counts from the last profile it was given: an upload renews the address', async () => {
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(40);
      act(() => result.current.setProfile(withPhoto));
      now += minutes(40);
      await focus();
      expect(getProfile).toHaveBeenCalledTimes(1);

      now += minutes(11);
      await focus();
      expect(getProfile).toHaveBeenCalledTimes(2);
    });

    it('renews once when focus and visibility arrive together', async () => {
      getProfile.mockResolvedValue(withPhoto);
      const { result } = load();
      await waitFor(() => expect(state(result)).toBe('ready:Marina Tavares'));

      now += minutes(51);
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(getProfile).toHaveBeenCalledTimes(2);
    });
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
