'use client';

import { useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useDict } from '@web/context/dict-context';
import { ChangePasswordDialog, PasswordChangedToast } from './ChangePasswordDialog';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** Where billing is served today; Task 06 of milestone 35 moves it to `/billing`. */
const BILLING_HREF = '/settings/billing';

const CARD_PADDING = 'clamp(20px, calc(20px + (100vw - 560px) * 0.1), 28px)';

const s = {
  card: { display: 'block', padding: CARD_PADDING, background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 14, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', textDecoration: 'none' },
  h2: { fontFamily: FONT_TITLE, fontSize: 17, fontWeight: 700, margin: 0 },
  text: { fontSize: 13, lineHeight: 1.5, color: 'var(--aq-text2)', margin: '6px 0 0' },
} satisfies Record<string, CSSProperties>;

type AccountCardsProps = {
  /** `false` for a Google-only account: the *Password* card explains instead of offering the dialog. */
  hasPassword: boolean;
};

/**
 * The two account cards beside the profile form (RFC 0031 §1): *Billing*, a
 * whole-card link, and *Password*, which opens the change-password dialog.
 */
export function AccountCards({ hasPassword }: AccountCardsProps) {
  const dict = useDict();
  const copy = dict.profile.password;
  const billing = dict.settings.billingLink;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toast, setToast] = useState(false);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
      <Link href={BILLING_HREF} style={s.card} className="transition-colors hover:border-[var(--aq-border3)]">
        <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={s.h2}>{billing.title}</h2>
          <span aria-hidden="true" style={{ fontSize: 22, lineHeight: 1, color: 'var(--aq-text2)' }}>›</span>
        </span>
        <span style={{ ...s.text, display: 'block' }}>{billing.subtitle}</span>
      </Link>

      <section style={s.card} aria-labelledby="profile-password-title">
        <h2 id="profile-password-title" style={s.h2}>{copy.title}</h2>
        {hasPassword ? (
          <>
            <p style={s.text}>{copy.description}</p>
            <button
              type="button"
              onClick={() => { setToast(false); setDialogOpen(true); }}
              aria-haspopup="dialog"
              style={{ width: '100%', minHeight: 44, marginTop: 16, padding: '10px 18px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', cursor: 'pointer' }}
            >
              {copy.open}
            </button>
          </>
        ) : (
          <p style={s.text}>{copy.googleOnly}</p>
        )}
      </section>

      {dialogOpen && (
        <ChangePasswordDialog
          onClose={() => setDialogOpen(false)}
          onSuccess={() => { setDialogOpen(false); setToast(true); }}
        />
      )}
      {toast && <PasswordChangedToast onDismiss={() => setToast(false)} />}
    </div>
  );
}
