'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useDict } from '@web/context/dict-context';
import { ChangePasswordForm, PasswordChangedToast } from '@web/components/profile/ChangePasswordDialog';

export default function SettingsPage() {
  const dict = useDict();
  // The form itself lives in `ChangePasswordDialog.tsx` since the profile page
  // opens it in a dialog (RFC 0031 §3); this page mounts the same component.
  const [toast, setToast] = useState(false);

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '40px 24px', fontFamily: 'var(--font-dm-sans), DM Sans, sans-serif', color: 'var(--aq-text)' }}>
      <h1 style={{ fontFamily: 'var(--font-space-grotesk), Space Grotesk, sans-serif', fontSize: 26, fontWeight: 700, letterSpacing: '-0.4px', marginBottom: 8 }}>
        {dict.settings.title}
      </h1>
      <p style={{ fontSize: 13, color: 'var(--aq-text3)', marginBottom: 36 }}>
        {dict.settings.subtitle}
      </p>

      {/* The statement was reachable only from the payment-due card and the
          standing banner, both of which disappear once nothing is owed. */}
      <div style={{ background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 14, padding: '28px 28px', marginBottom: 20 }}>
        <h2 style={{ fontFamily: 'var(--font-space-grotesk)', fontSize: 17, fontWeight: 700, marginBottom: 6 }}>
          {dict.settings.billingLink.title}
        </h2>
        <p style={{ fontSize: 12, color: 'var(--aq-text3)', marginBottom: 20 }}>
          {dict.settings.billingLink.subtitle}
        </p>
        <Link
          href="/settings/billing"
          style={{ display: 'inline-block', padding: '11px 24px', borderRadius: 10, border: '1px solid var(--aq-border)', fontFamily: 'var(--font-space-grotesk), Space Grotesk, sans-serif', fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', textDecoration: 'none' }}
        >
          {dict.settings.billingLink.open}
        </Link>
      </div>

      <div style={{ background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 14, padding: '28px 28px' }}>
        <h2 style={{ fontFamily: 'var(--font-space-grotesk)', fontSize: 17, fontWeight: 700, marginBottom: 6 }}>
          {dict.settings.changePassword.title}
        </h2>
        <p style={{ fontSize: 12, color: 'var(--aq-text3)', marginBottom: 24 }}>
          {dict.settings.changePassword.subtitle}
        </p>

        <ChangePasswordForm onSuccess={() => setToast(true)} />
      </div>

      {toast && <PasswordChangedToast onDismiss={() => setToast(false)} />}
    </div>
  );
}
