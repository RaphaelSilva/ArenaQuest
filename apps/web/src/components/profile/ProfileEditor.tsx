'use client';

import { Spinner } from '@web/components/spinner';
import { AccountCards } from './AccountCards';
import { ProfileForm } from './ProfileForm';
import { useDict } from '@web/context/dict-context';
import { useProfile } from '@web/context/profile-context';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** Page gutter 24 → 16 px at 560 px and below (RFC 0031 §2), as one fluid value. */
const GUTTER = 'clamp(16px, calc(16px + (100vw - 560px) * 0.1), 24px)';

/**
 * The signed-in user's own, editable profile (RFC 0031 §1): the form card and,
 * beside it — under it once the two no longer fit — the *Billing* and
 * *Password* cards. The profile comes from `ProfileContext`, which the
 * navigation chip shares, so a save here shows in the bar at once.
 *
 * Rendered by `/profile` and by `/profile/{userId}` when the id is the
 * caller's own (§10), so the two addresses cannot drift apart.
 */
export function ProfileEditor() {
  const dict = useDict();
  const copy = dict.profile;
  const { profile, status, refresh, setProfile } = useProfile();

  return (
    <main style={{ flex: 1, overflowY: 'auto' }}>
      <div style={{ maxWidth: 1080, margin: '0 auto', padding: `32px ${GUTTER} 48px`, fontFamily: FONT_BODY, color: 'var(--aq-text)' }}>
        <h1 style={{ fontFamily: FONT_TITLE, fontSize: 26, fontWeight: 700, letterSpacing: '-0.4px', margin: '0 0 6px' }}>
          {copy.title}
        </h1>
        <p style={{ fontSize: 14, color: 'var(--aq-text2)', margin: '0 0 28px' }}>{copy.subtitle}</p>

        {profile ? (
          // No breakpoint: the side column wraps under the form by itself once
          // 560 px + the gap + 300 px no longer fit.
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24 }}>
            <div style={{ flex: '999 1 560px', minWidth: 0 }}>
              <ProfileForm profile={profile} onSaved={setProfile} />
            </div>
            <div style={{ flex: '1 1 300px', minWidth: 0 }}>
              <AccountCards hasPassword={profile.hasPassword} />
            </div>
          </div>
        ) : status === 'error' ? (
          <div role="alert" style={{ padding: 24, borderRadius: 14, border: '1px solid var(--aq-border)', background: 'var(--aq-bg2)' }}>
            <p style={{ margin: '0 0 16px', fontSize: 14, color: 'var(--aq-error)' }}>{copy.loadError}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              style={{ minHeight: 44, padding: '10px 18px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', cursor: 'pointer' }}
            >
              {dict.common.retry}
            </button>
          </div>
        ) : (
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '40px 0', fontSize: 14, color: 'var(--aq-text2)' }}>
            <Spinner className="h-5 w-5" />
            {copy.loading}
          </div>
        )}
      </div>
    </main>
  );
}
