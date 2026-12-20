'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Spinner } from '@web/components/spinner';
import { ProfileEditor } from '@web/components/profile/ProfileEditor';
import { ProfileReadView } from '@web/components/profile/ProfileReadView';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useCurrentUser } from '@web/hooks/use-auth';
import { ProfileApiError, type UserProfileView } from '@web/lib/profile-api';

export const runtime = 'edge';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** Page gutter 24 → 16 px at 560 px and below, as on `/profile`. */
const GUTTER = 'clamp(16px, calc(16px + (100vw - 560px) * 0.1), 24px)';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; profile: UserProfileView }
  | { status: 'not-found' }
  | { status: 'error' };

/**
 * Someone else's profile: fetched once per id and handed whole to
 * `ProfileReadView`. A `404` — an unknown id or a user who is not active — is
 * one state with one text, and the requested id is never put on the page.
 */
function OtherProfile({ userId }: { userId: string }) {
  const dict = useDict();
  const copy = dict.profile.view;
  const client = useApiClient();
  // The client is rebuilt on every token refresh; the profile is not refetched for that.
  const clientRef = useRef(client);
  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const aliveRef = useRef(true);

  const fetchProfile = useCallback(async () => {
    try {
      const profile = await clientRef.current.profile.getUserProfile(userId);
      if (aliveRef.current) setLoad({ status: 'ready', profile });
    } catch (err) {
      if (!aliveRef.current) return;
      const missing = err instanceof ProfileApiError && err.code === 'NotFound';
      setLoad({ status: missing ? 'not-found' : 'error' });
    }
  }, [userId]);

  useEffect(() => {
    aliveRef.current = true;
    void fetchProfile();
    return () => {
      aliveRef.current = false;
    };
  }, [fetchProfile]);

  function retry() {
    setLoad({ status: 'loading' });
    void fetchProfile();
  }

  if (load.status === 'ready') return <ProfileReadView profile={load.profile} />;

  if (load.status === 'not-found') {
    return (
      <div style={{ maxWidth: 760, padding: 24, borderRadius: 14, border: '1px solid var(--aq-border)', background: 'var(--aq-bg2)' }}>
        <h1 style={{ fontFamily: FONT_TITLE, fontSize: 22, fontWeight: 700, letterSpacing: '-0.4px', margin: '0 0 8px' }}>
          {copy.notFound.title}
        </h1>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--aq-text2)' }}>{copy.notFound.body}</p>
      </div>
    );
  }

  if (load.status === 'error') {
    return (
      <div role="alert" style={{ maxWidth: 760, padding: 24, borderRadius: 14, border: '1px solid var(--aq-border)', background: 'var(--aq-bg2)' }}>
        <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--aq-error)' }}>{copy.loadError}</p>
        <button
          type="button"
          onClick={retry}
          style={{ minHeight: 44, padding: '10px 18px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', cursor: 'pointer' }}
        >
          {dict.common.retry}
        </button>
      </div>
    );
  }

  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '40px 0', fontSize: 14, color: 'var(--aq-text2)' }}>
      <Spinner className="h-5 w-5" />
      {copy.loading}
    </div>
  );
}

/**
 * `/profile/{userId}` (RFC 0031 §10). The caller's own id is the editable page
 * of `/profile`; anyone else's is the read-only view.
 *
 * The comparison only picks a component. What a viewer may read — the contact
 * block above all — is decided by the API, and whatever arrives is shown.
 */
export default function UserProfilePage() {
  const params = useParams<{ userId: string }>();
  const viewer = useCurrentUser();
  const userId = params.userId;

  // The protected layout renders its pages only with a session.
  if (!userId || !viewer) return null;
  if (userId === viewer.id) return <ProfileEditor />;

  return (
    <main style={{ flex: 1, overflowY: 'auto' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: `32px ${GUTTER} 48px`, fontFamily: FONT_BODY, color: 'var(--aq-text)' }}>
        <OtherProfile key={userId} userId={userId} />
      </div>
    </main>
  );
}
