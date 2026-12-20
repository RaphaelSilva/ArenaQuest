'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AccountApiError } from '@web/lib/account-api';

const LockIcon = () => (
  <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
    <rect x="3" y="6.5" width="9" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
    <path d="M5 6.5V4.5a2.5 2.5 0 015 0V6.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const EyeIcon = ({ off }: { off: boolean }) =>
  off ? (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path d="M2 2l11 11M6.3 6.4A2 2 0 019.6 9.7M4 4.5C2.5 5.7 1.5 7.5 1.5 7.5S4 12 7.5 12c1.2 0 2.3-.4 3.2-1M6 3.2C6.5 3.1 7 3 7.5 3c3.5 0 6 4.5 6 4.5s-.5 1-1.5 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  ) : (
    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
      <path d="M1.5 7.5S4 3 7.5 3 13.5 7.5 13.5 7.5 11 12 7.5 12 1.5 7.5 1.5 7.5z" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7.5" cy="7.5" r="2" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );

const AlertIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
    <circle cx="5.5" cy="5.5" r="4.5" stroke="currentColor" strokeWidth="1.1" />
    <path d="M5.5 3.5v2.5M5.5 7.5v.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

const s = {
  inputWrap: { position: 'relative' as const, display: 'flex', alignItems: 'center' },
  inputIcon: { position: 'absolute' as const, left: 13, color: 'var(--aq-text2)', display: 'flex', alignItems: 'center', pointerEvents: 'none' as const },
  input: { width: '100%', minHeight: 44, padding: '11px 16px 11px 40px', background: 'var(--aq-bg3)', border: '1px solid var(--aq-border2)', borderRadius: 10, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', caretColor: 'var(--aq-accent)' },
  inputError: { border: '1px solid var(--aq-error)', boxShadow: '0 0 0 3px var(--aq-error-bg)' },
  fieldLabel: { fontSize: 12, fontWeight: 600, color: 'var(--aq-text2)', letterSpacing: '0.3px', marginBottom: 6, display: 'block' },
  fieldError: { fontSize: 12, color: 'var(--aq-error)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 },
  eye: { position: 'absolute' as const, right: 0, top: 0, width: 44, height: '100%', minHeight: 44, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--aq-text2)', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  primary: { minHeight: 44, padding: '11px 24px', borderRadius: 10, border: 'none', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, background: 'var(--aq-accent)', color: '#0B0E17', boxShadow: '0 4px 20px oklch(0.74 0.19 52 / 0.35)', transition: 'opacity 0.2s' },
  secondary: { minHeight: 44, padding: '11px 20px', borderRadius: 10, border: '1px solid var(--aq-border2)', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, background: 'transparent', color: 'var(--aq-text)', cursor: 'pointer' },
};

type FieldErrors = { currentPw?: string; newPw?: string; confirmPw?: string };

type ChangePasswordFormProps = {
  /** Called after the API accepted the new password. */
  onSuccess: () => void;
  /** When given, a *Cancel* button is rendered beside the submit button. */
  onCancel?: () => void;
  /** Receives the *Current password* input, so a dialog can move focus to it. */
  currentPasswordRef?: RefObject<HTMLInputElement | null>;
};

/**
 * The password form (RFC 0031 §3): the three fields, the show / hide toggle,
 * the validations and the call to `POST /v1/me/change-password`. It is what the
 * settings page rendered inline; the dialog below and that page both mount it.
 */
export function ChangePasswordForm({ onSuccess, onCancel, currentPasswordRef }: ChangePasswordFormProps) {
  const dict = useDict();
  const copy = dict.settings.changePassword;
  const client = useApiClient();
  const id = useId();

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [generalError, setGeneralError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  function validate(): boolean {
    const errs: FieldErrors = {};
    if (!currentPw) errs.currentPw = copy.errorRequired;
    if (!newPw) errs.newPw = copy.errorRequired;
    else if (newPw.length < 8) errs.newPw = copy.errorMinLength;
    else if (!/\d/.test(newPw)) errs.newPw = copy.errorNoDigit;
    if (!confirmPw) errs.confirmPw = copy.errorRequired;
    else if (newPw !== confirmPw) errs.confirmPw = copy.errorMismatch;
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    if (!validate()) return;
    setGeneralError('');
    setLoading(true);
    try {
      await client.account.changePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      onSuccess();
    } catch (err) {
      if (err instanceof AccountApiError && err.code === 'InvalidCurrentPassword') {
        setFieldErrors({ currentPw: copy.errorCurrentInvalid });
      } else {
        setGeneralError(copy.errorGeneral);
      }
    } finally {
      setLoading(false);
    }
  }

  const fields = [
    { key: 'currentPw' as const, label: copy.currentPasswordLabel, placeholder: copy.currentPasswordPlaceholder, value: currentPw, set: setCurrentPw, autoComplete: 'current-password', ref: currentPasswordRef, toggle: true },
    { key: 'newPw' as const, label: copy.newPasswordLabel, placeholder: copy.newPasswordPlaceholder, value: newPw, set: setNewPw, autoComplete: 'new-password', ref: undefined, toggle: false },
    { key: 'confirmPw' as const, label: copy.confirmPasswordLabel, placeholder: copy.confirmPasswordPlaceholder, value: confirmPw, set: setConfirmPw, autoComplete: 'new-password', ref: undefined, toggle: false },
  ];

  return (
    <form onSubmit={handleSubmit} noValidate>
      {generalError && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 9, background: 'var(--aq-error-bg)', border: '1px solid oklch(0.65 0.22 15 / 0.3)', marginBottom: 18, fontSize: 13, color: 'var(--aq-error)' }}>
          <AlertIcon /> {generalError}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 24 }}>
        {fields.map((field) => {
          const error = fieldErrors[field.key];
          const inputId = `${id}-${field.key}`;
          return (
            <div key={field.key}>
              <label htmlFor={inputId} style={s.fieldLabel}>{field.label}</label>
              <div style={s.inputWrap}>
                <span style={s.inputIcon}><LockIcon /></span>
                <input
                  id={inputId}
                  ref={field.ref}
                  type={showPw ? 'text' : 'password'}
                  placeholder={field.placeholder}
                  value={field.value}
                  onChange={(e) => field.set(e.target.value)}
                  autoComplete={field.autoComplete}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${inputId}-error` : undefined}
                  style={{ ...s.input, ...(field.toggle ? { paddingRight: 48 } : {}), ...(error ? s.inputError : {}) }}
                />
                {field.toggle && (
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    style={s.eye}
                    aria-label={showPw ? copy.hidePassword : copy.showPassword}
                    aria-pressed={showPw}
                  >
                    <EyeIcon off={showPw} />
                  </button>
                )}
              </div>
              {error && <div id={`${inputId}-error`} style={s.fieldError}><AlertIcon />{error}</div>}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: 10, justifyContent: onCancel ? 'flex-end' : 'flex-start' }}>
        {onCancel && (
          <button type="button" onClick={onCancel} style={s.secondary}>
            {dict.common.cancel}
          </button>
        )}
        <button
          type="submit"
          disabled={loading}
          style={{ ...s.primary, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.5 : 1 }}
        >
          {loading ? copy.loadingButton : copy.submitButton}
        </button>
      </div>
    </form>
  );
}

/** The success toast the password form has always shown, bottom right. */
export function PasswordChangedToast({ onDismiss }: { onDismiss: () => void }) {
  const copy = useDict().settings.changePassword;
  return (
    <div
      role="status"
      style={{ position: 'fixed', bottom: 28, right: 28, left: 'auto', maxWidth: 'calc(100% - 32px)', zIndex: 100, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px', borderRadius: 10, background: 'var(--aq-accent)', color: '#0B0E17', fontWeight: 600, fontSize: 14, boxShadow: '0 8px 32px oklch(0.74 0.19 52 / 0.4)', fontFamily: FONT_BODY }}
    >
      {copy.successToast}
      <button
        type="button"
        onClick={onDismiss}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0B0E17', fontSize: 16, lineHeight: 1, padding: 0, marginLeft: 4, opacity: 0.7 }}
        aria-label={copy.closeToast}
      >
        ×
      </button>
    </div>
  );
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type ChangePasswordDialogProps = {
  /** Called for *Cancel*, the × button and `Esc`. Never for a backdrop click. */
  onClose: () => void;
  /** Called once the password was changed; the caller closes and shows the toast. */
  onSuccess: () => void;
};

/**
 * The modal around the password form (RFC 0031 §3).
 *
 * Mount it to open it and unmount it to close it: each opening is a new
 * instance, so it always starts empty and what was typed is discarded. Focus
 * moves to *Current password*, stays inside while it is open, and returns to
 * the element that had it — the *Change password* button — when it unmounts.
 */
export function ChangePasswordDialog({ onClose, onSuccess }: ChangePasswordDialogProps) {
  const dict = useDict();
  const copy = dict.settings.changePassword;
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstFieldRef.current?.focus();

    // The page behind does not scroll while the dialog is open.
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, []);

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !panelRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !panelRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    // The backdrop takes no click handler on purpose: three typed passwords are
    // too easy to lose to a stray click.
    <div
      data-testid="change-password-backdrop"
      style={{ position: 'fixed', inset: 0, zIndex: 90, display: 'flex', overflowY: 'auto', overscrollBehavior: 'contain', padding: 20, background: 'rgba(5, 7, 12, 0.62)' }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={trapFocus}
        style={{ width: 'min(440px, 100%)', margin: 'auto', padding: 24, borderRadius: 14, background: 'var(--aq-bg2)', border: '1px solid var(--aq-border2)', boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)', fontFamily: FONT_BODY, color: 'var(--aq-text)' }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
          <h2 id={titleId} style={{ fontFamily: FONT_TITLE, fontSize: 18, fontWeight: 700, lineHeight: '28px', margin: 0 }}>
            {copy.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={dict.common.close}
            style={{ flexShrink: 0, width: 44, height: 44, margin: '-8px -10px 0 0', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: 10, cursor: 'pointer', color: 'var(--aq-text2)', fontSize: 22, lineHeight: 1 }}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--aq-text2)', margin: '0 0 20px' }}>{copy.subtitle}</p>

        <ChangePasswordForm onSuccess={onSuccess} onCancel={onClose} currentPasswordRef={firstFieldRef} />
      </div>
    </div>
  );
}
