'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApiClient } from '@web/context/auth-context';
import type { Profile } from '@web/lib/profile-api';

/**
 * The signed-in user's own profile (RFC 0031 §7), loaded once per session and
 * shared by the navigation chip and the profile page.
 *
 * It is deliberately separate from the auth context: roles and identity keep
 * coming from the token, and nothing here decides what a user may do.
 */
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

  const refresh = useCallback(async () => {
    try {
      const loaded = await clientRef.current.profile.getProfile();
      if (!aliveRef.current) return;
      setProfileState(loaded);
      setStatus('ready');
    } catch {
      if (!aliveRef.current) return;
      setStatus((current) => (current === 'ready' ? current : 'error'));
    }
  }, []);

  const setProfile = useCallback((next: Profile) => {
    setProfileState(next);
    setStatus('ready');
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    return () => {
      aliveRef.current = false;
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
