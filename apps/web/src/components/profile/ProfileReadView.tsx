'use client';

import { useId, type CSSProperties } from 'react';
import { useDict } from '@web/context/dict-context';
import { formatPhone } from '@web/lib/format-phone';
import type { UserProfileView } from '@web/lib/profile-api';
import { Avatar } from './Avatar';
import { ProfileBio } from './ProfileBio';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** Card padding 28 → 20 px at 560 px and below, as in the editor's cards. */
const CARD_PADDING = 'clamp(20px, calc(20px + (100vw - 560px) * 0.1), 28px)';

const s = {
  card: { maxWidth: 760, background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 14, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', minWidth: 0 },
  section: { padding: CARD_PADDING, borderTop: '1px solid var(--aq-border)' },
  h2: { fontFamily: FONT_TITLE, fontSize: 17, fontWeight: 700, margin: 0 },
  term: { fontSize: 12, fontWeight: 600, color: 'var(--aq-text2)', letterSpacing: '0.3px', marginBottom: 6 },
  value: { margin: 0, fontSize: 15, lineHeight: 1.5, color: 'var(--aq-text)', overflowWrap: 'anywhere' },
  pill: { display: 'inline-flex', alignItems: 'center', padding: '3px 10px', borderRadius: 999, border: '1px solid var(--aq-border2)', background: 'var(--aq-bg3)', fontSize: 12, fontWeight: 600, lineHeight: 1.4, color: 'var(--aq-text2)', whiteSpace: 'nowrap' },
} satisfies Record<string, CSSProperties>;

type ProfileReadViewProps = {
  /** What the API answered. Everything in it is shown; nothing else is asked for. */
  profile: UserProfileView;
};

/**
 * Someone else's profile, read-only (RFC 0031 §10): one card with the photo
 * beside the name — the page's `<h1>` —, *About me*, and, when the response
 * carries `contact`, the staff-only *Contact* block.
 *
 * It holds no input and no action. Whether `contact` is there was decided by
 * the API; this component only draws what it received.
 */
export function ProfileReadView({ profile }: ProfileReadViewProps) {
  const dict = useDict();
  const copy = dict.profile;
  const id = useId();
  const aboutId = `${id}-about`;
  const contactId = `${id}-contact`;
  const { contact } = profile;

  const marks = contact
    ? [
        contact.phoneWhatsapp ? copy.personal.whatsapp : null,
        contact.phoneTelegram ? copy.personal.telegram : null,
      ].filter((mark): mark is string => mark !== null)
    : [];

  return (
    <article style={s.card}>
      <header style={{ padding: CARD_PADDING, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '16px 24px' }}>
        {/* The photo, or the initials; the name beside it already says who this is. */}
        <Avatar name={profile.name} url={profile.avatarUrl} size={112} fontSize={40} testId="profile-view-photo" />
        <div style={{ flex: '1 1 180px', minWidth: 0, overflowWrap: 'anywhere' }}>
          <p style={{ margin: '0 0 6px', fontSize: 12, fontWeight: 700, letterSpacing: '1.2px', textTransform: 'uppercase', color: 'var(--aq-text2)' }}>
            {copy.view.eyebrow}
          </p>
          <h1 style={{ fontFamily: FONT_TITLE, fontSize: 'clamp(22px, calc(18px + 1.1vw), 28px)', fontWeight: 700, lineHeight: 1.2, letterSpacing: '-0.4px', margin: 0 }}>
            {profile.name}
          </h1>
        </div>
      </header>

      <section aria-labelledby={aboutId} style={s.section}>
        <h2 id={aboutId} style={{ ...s.h2, marginBottom: 12 }}>{copy.about.title}</h2>
        {profile.bio ? (
          <ProfileBio content={profile.bio} testId="profile-view-bio" />
        ) : (
          <p style={{ margin: 0, fontSize: 14, color: 'var(--aq-text2)' }}>{copy.view.emptyBio}</p>
        )}
      </section>

      {contact && (
        <section aria-labelledby={contactId} style={s.section}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginBottom: 16 }}>
            <h2 id={contactId} style={s.h2}>{copy.view.contact.title}</h2>
            <span style={s.pill}>{copy.view.contact.staffOnly}</span>
          </div>

          {/* Two pairs side by side while both fit; one under the other on a phone. */}
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '18px 24px', margin: 0 }}>
            <div style={{ minWidth: 0 }}>
              <dt style={s.term}>{copy.personal.emailLabel}</dt>
              <dd style={s.value}>{contact.email}</dd>
            </div>
            <div style={{ minWidth: 0 }}>
              <dt style={s.term}>{copy.personal.phoneLabel}</dt>
              {contact.phone ? (
                <dd style={{ ...s.value, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px' }}>
                  <span style={{ whiteSpace: 'nowrap' }}>{formatPhone(contact.phone)}</span>
                  {marks.map((mark) => (
                    <span key={mark} data-testid="profile-view-mark" style={s.pill}>{mark}</span>
                  ))}
                </dd>
              ) : (
                <dd style={{ ...s.value, color: 'var(--aq-text2)' }}>{copy.view.contact.noPhone}</dd>
              )}
            </div>
          </dl>
        </section>
      )}
    </article>
  );
}
