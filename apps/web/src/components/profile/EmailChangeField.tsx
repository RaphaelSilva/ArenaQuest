'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { ProfileApiError, type Profile } from '@web/lib/profile-api';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/** A shape check only — the API's own validation decides. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const s = {
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--aq-text2)', letterSpacing: '0.3px', marginBottom: 6 },
  input: { width: '100%', minHeight: 44, padding: '11px 14px', background: 'var(--aq-bg3)', border: '1px solid var(--aq-border2)', borderRadius: 10, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', caretColor: 'var(--aq-accent)' },
  readOnly: { background: 'transparent', color: 'var(--aq-text2)' },
  inputError: { border: '1px solid var(--aq-error)', boxShadow: '0 0 0 3px var(--aq-error-bg)' },
  fieldError: { fontSize: 12, color: 'var(--aq-error)', margin: '6px 0 0' },
  helper: { fontSize: 12, lineHeight: 1.5, color: 'var(--aq-text2)', margin: '6px 0 0' },
  secondary: { minHeight: 44, padding: '10px 18px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)', cursor: 'pointer' },
  primary: { minHeight: 44, padding: '10px 18px', borderRadius: 10, border: 'none', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, background: 'var(--aq-accent)', color: '#0B0E17', cursor: 'pointer' },
  notice: { marginTop: 10, padding: '12px 14px', borderRadius: 10, border: '1px solid var(--aq-border)', background: 'var(--aq-bg)', fontSize: 13, lineHeight: 1.5, color: 'var(--aq-text)', overflowWrap: 'anywhere' },
  actions: { display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 },
} satisfies Record<string, CSSProperties>;

type Mode = 'idle' | 'editing';
type Errors = { newEmail?: string; currentPassword?: string; general?: string };
type FocusTarget = 'change' | 'new' | 'cancelPending' | null;

type EmailChangeFieldProps = {
  /** The saved profile: its `email` is the address in force, `pendingEmail` the one waiting for its link. */
  profile: Profile;
  /** Called with the profile after a request or a cancel, so `pendingEmail` shows everywhere. */
  onChanged: (profile: Profile) => void;
};

/**
 * The *E-mail* field of the profile form (RFC 0031 §8). It lives inside the
 * form but is never part of its save: it has its own action and its own
 * password prompt, and it is a `div`, not a nested `form` — Enter in its inputs
 * sends the request instead of submitting the profile.
 *
 * - normal: the current address, read-only, with *Change e-mail*;
 * - editing: the new address and the current password;
 * - pending (`pendingEmail`): the link was sent, the current address still applies, *Cancel*;
 * - no password (a Google-only account): read-only with the reason, no action.
 *
 * The address shown is always the one in force: nothing here claims the change
 * happened before the link is opened. The password typed is dropped from state
 * as soon as the request ends, whatever the answer.
 */
export function EmailChangeField({ profile, onChanged }: EmailChangeFieldProps) {
  const dict = useDict();
  const copy = dict.profile;
  const e = copy.email;
  const client = useApiClient();
  const id = useId();

  const [mode, setMode] = useState<Mode>('idle');
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  // A `409 EMAIL_CHANGE_UNAVAILABLE` the loaded profile did not foresee.
  const [unavailable, setUnavailable] = useState(false);

  const changeRef = useRef<HTMLButtonElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const cancelPendingRef = useRef<HTMLButtonElement>(null);
  const focusRef = useRef<FocusTarget>(null);

  const pending = profile.pendingEmail;
  const locked = !profile.hasPassword || unavailable;
  const view: 'locked' | 'pending' | Mode = locked ? 'locked' : pending ? 'pending' : mode;

  // Focus follows an action the user took, never the first render.
  useEffect(() => {
    const target = focusRef.current;
    if (!target) return;
    focusRef.current = null;
    if (target === 'change') changeRef.current?.focus();
    else if (target === 'new') newRef.current?.focus();
    else cancelPendingRef.current?.focus();
  }, [view]);

  function open() {
    setErrors({});
    setCancelled(false);
    focusRef.current = 'new';
    setMode('editing');
  }

  function close() {
    setNewEmail('');
    setPassword('');
    setErrors({});
    focusRef.current = 'change';
    setMode('idle');
  }

  function validate(address: string): Errors {
    const found: Errors = {};
    if (!EMAIL_SHAPE.test(address)) found.newEmail = e.errors.invalid;
    else if (address === profile.email.trim().toLowerCase()) found.newEmail = e.errors.same;
    if (password === '') found.currentPassword = e.errors.passwordRequired;
    return found;
  }

  function refusal(err: unknown): Errors {
    if (!(err instanceof ProfileApiError)) return { general: e.errors.request };
    switch (err.code) {
      case 'InvalidCurrentPassword':
        return { currentPassword: e.errors.wrongPassword };
      case 'TooManyRequests':
        return { general: e.errors.rateLimited };
      case 'BadRequest':
        if (err.field === 'newEmail') return { newEmail: err.detail === 'SameEmail' ? e.errors.same : e.errors.invalid };
        if (err.field === 'currentPassword') return { currentPassword: e.errors.passwordRequired };
        return { general: e.errors.request };
      default:
        return { general: e.errors.request };
    }
  }

  async function submit() {
    if (busy) return;
    const address = newEmail.trim().toLowerCase();
    const found = validate(address);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      await client.profile.requestEmailChange({ newEmail: address, currentPassword: password });
      // The 202 has no body: read the profile back for `pendingEmail`, or
      // apply the address that was accepted when that read fails.
      let next: Profile;
      try {
        next = await client.profile.getProfile();
      } catch {
        next = { ...profile, pendingEmail: address };
      }
      setNewEmail('');
      setMode('idle');
      focusRef.current = 'cancelPending';
      onChanged(next.pendingEmail ? next : { ...next, pendingEmail: address });
    } catch (err) {
      if (err instanceof ProfileApiError && err.code === 'EmailChangeUnavailable') {
        setUnavailable(true);
        setMode('idle');
        setNewEmail('');
      } else {
        setErrors(refusal(err));
      }
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  async function cancelPending() {
    if (busy) return;
    setBusy(true);
    setErrors({});
    try {
      await client.profile.cancelEmailChange();
      setMode('idle');
      setCancelled(true);
      focusRef.current = 'change';
      onChanged({ ...profile, pendingEmail: null });
    } catch {
      setErrors({ general: e.errors.cancel });
    } finally {
      setBusy(false);
    }
  }

  /** Enter sends the request — never the profile form around this field. */
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void submit();
  }

  const currentId = `${id}-current`;
  const newId = `${id}-new`;
  const passwordId = `${id}-password`;

  const current = (describedBy: string) => (
    <input
      id={currentId}
      type="email"
      value={profile.email}
      readOnly
      aria-describedby={describedBy}
      style={{ ...s.input, ...s.readOnly }}
    />
  );

  const general = errors.general && (
    <p role="alert" style={{ ...s.fieldError, marginTop: 10 }}>{errors.general}</p>
  );

  return (
    <div data-testid="email-change-field">
      <label htmlFor={currentId} style={s.label}>{copy.personal.emailLabel}</label>

      {view === 'locked' && (
        <>
          {current(`${currentId}-helper`)}
          <p id={`${currentId}-helper`} style={s.helper}>
            {unavailable && profile.hasPassword ? e.errors.unavailable : e.googleOnly}
          </p>
        </>
      )}

      {view === 'pending' && pending && (
        <>
          {current(`${currentId}-pending`)}
          <p id={`${currentId}-pending`} role="status" style={s.notice}>{e.pending(pending, profile.email)}</p>
          <div style={s.actions}>
            <button ref={cancelPendingRef} type="button" onClick={() => void cancelPending()} disabled={busy} style={{ ...s.secondary, opacity: busy ? 0.5 : 1 }}>
              {busy ? e.cancelling : e.cancelPending}
            </button>
          </div>
          {general}
        </>
      )}

      {view === 'idle' && (
        <>
          {current(`${currentId}-helper`)}
          <p id={`${currentId}-helper`} style={s.helper}>{copy.personal.emailHelper}</p>
          <div style={s.actions}>
            <button ref={changeRef} type="button" onClick={open} style={s.secondary}>{e.change}</button>
          </div>
          <p role="status" style={{ ...s.helper, color: 'var(--aq-accent3)', fontWeight: 600, margin: cancelled ? '8px 0 0' : 0 }}>
            {cancelled ? e.cancelled : ''}
          </p>
        </>
      )}

      {view === 'editing' && (
        <>
          {current(`${currentId}-helper`)}
          <p id={`${currentId}-helper`} style={s.helper}>{copy.personal.emailHelper}</p>

          <div role="group" aria-label={e.change} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 16, alignItems: 'start', marginTop: 14 }}>
            <div>
              <label htmlFor={newId} style={s.label}>{e.newLabel}</label>
              <input
                id={newId}
                ref={newRef}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder={e.newPlaceholder}
                value={newEmail}
                disabled={busy}
                onChange={(ev) => { setNewEmail(ev.target.value); if (errors.newEmail || errors.general) setErrors((c) => ({ ...c, newEmail: undefined, general: undefined })); }}
                onKeyDown={onKeyDown}
                aria-invalid={errors.newEmail ? true : undefined}
                aria-describedby={errors.newEmail ? `${newId}-error` : undefined}
                style={{ ...s.input, ...(errors.newEmail ? s.inputError : {}) }}
              />
              {errors.newEmail && <p id={`${newId}-error`} role="alert" style={s.fieldError}>{errors.newEmail}</p>}
            </div>
            <div>
              <label htmlFor={passwordId} style={s.label}>{e.passwordLabel}</label>
              <input
                id={passwordId}
                type="password"
                autoComplete="current-password"
                value={password}
                disabled={busy}
                onChange={(ev) => { setPassword(ev.target.value); if (errors.currentPassword || errors.general) setErrors((c) => ({ ...c, currentPassword: undefined, general: undefined })); }}
                onKeyDown={onKeyDown}
                aria-invalid={errors.currentPassword ? true : undefined}
                aria-describedby={errors.currentPassword ? `${passwordId}-error ${passwordId}-helper` : `${passwordId}-helper`}
                style={{ ...s.input, ...(errors.currentPassword ? s.inputError : {}) }}
              />
              {errors.currentPassword && <p id={`${passwordId}-error`} role="alert" style={s.fieldError}>{errors.currentPassword}</p>}
              <p id={`${passwordId}-helper`} style={s.helper}>{e.passwordHelper}</p>
            </div>
          </div>

          <div style={s.actions}>
            <button type="button" onClick={() => void submit()} disabled={busy} style={{ ...s.primary, opacity: busy ? 0.5 : 1, cursor: busy ? 'not-allowed' : 'pointer' }}>
              {busy ? e.sending : e.submit}
            </button>
            <button type="button" onClick={close} disabled={busy} style={s.secondary}>{e.cancelEdit}</button>
          </div>
          {general}
        </>
      )}
    </div>
  );
}
