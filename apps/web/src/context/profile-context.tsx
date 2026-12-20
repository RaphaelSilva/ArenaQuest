'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import type { Profile } from '@web/lib/profile-api';

/**
 * The signed-in user's own profile (RFC 0031 §7), loaded once per session and
 * shared by the navigation chip and the profile page.
 *
 * A photo address in it is signed for one hour (§6). When the tab is looked at
 * again with a profile loaded more than 50 minutes ago that carries one, the
 * profile is read again, so the photo does not expire on screen.
 *
 * It is deliberately separate from the auth context: roles and identity keep
 * coming from the token, and nothing here decides what a user may do.
 */
/** How old a loaded profile may be before its signed photo address is renewed. */
export const AVATAR_URL_MAX_AGE_MS = 50 * 60 * 1000;

export type ProfileStatus = 'loading' | 'ready' | 'error';

type ProfileContextValue = {
  /** `null` until the first load answers, and after a load that failed. */
  profile: Profile | null;
  status: ProfileStatus;
  /** Reads the profile again from the API. Never rejects: a failure is `status: 'error'`. */
  refresh: () => Promise<void>;
  /** Replaces the profile with one the API just returned (a save, an upload). */
  setProfile: (profile: Profile) => void;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const client = useApiClient();
  // The client is rebuilt on every token refresh; the profile is not refetched for that.
  const clientRef = useRef(client);
  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  const [profile, setProfileState] = useState<Profile | null>(null);
  const [status, setStatus] = useState<ProfileStatus>('loading');
  const aliveRef = useRef(true);
  // What the focus handler reads: the photo address in hand, and when the API issued it.
  const avatarUrlRef = useRef<string | null>(null);
  const loadedAtRef = useRef(0);
  const renewingRef = useRef(false);

  const store = useCallback((next: Profile) => {
    avatarUrlRef.current = next.avatarUrl;
    loadedAtRef.current = Date.now();
    setProfileState(next);
    setStatus('ready');
  }, []);

  const refresh = useCallback(async () => {
    try {
      const loaded = await clientRef.current.profile.getProfile();
      if (!aliveRef.current) return;
      store(loaded);
    } catch {
      if (!aliveRef.current) return;
      setStatus((current) => (current === 'ready' ? current : 'error'));
    }
  }, [store]);

  // Every profile the API returns carries a freshly signed address.
  const setProfile = store;

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    return () => {
      aliveRef.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    // `focus` and `visibilitychange` often arrive together: one renewal at a time.
    function renewAgeingPhoto() {
      if (document.visibilityState !== 'visible' || renewingRef.current) return;
      if (avatarUrlRef.current === null) return;
      if (Date.now() - loadedAtRef.current <= AVATAR_URL_MAX_AGE_MS) return;
      renewingRef.current = true;
      void refresh().finally(() => {
        renewingRef.current = false;
      });
    }
    window.addEventListener('focus', renewAgeingPhoto);
    document.addEventListener('visibilitychange', renewAgeingPhoto);
    return () => {
      window.removeEventListener('focus', renewAgeingPhoto);
      document.removeEventListener('visibilitychange', renewAgeingPhoto);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ profile, status, refresh, setProfile }),
    [profile, status, refresh, setProfile],
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside ProfileProvider');
  return ctx;
}
