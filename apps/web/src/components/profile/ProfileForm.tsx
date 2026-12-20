'use client';

import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { normalizePhone } from '@arenaquest/shared/domain/contact/phone';
import { sanitizeProfileBio } from '@arenaquest/shared/domain/profile/bio';
import { PROFILE_BIO_MAX, PROFILE_NAME_MAX, PROFILE_NAME_MIN } from '@arenaquest/shared/domain/profile/limits';
import { MarkdownViewer } from '@web/components/catalog/MarkdownViewer';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { formatPhone } from '@web/lib/format-phone';
import { ProfileApiError, profileInitials, type Profile, type UpdateProfileInput } from '@web/lib/profile-api';

const FONT_BODY = 'var(--font-dm-sans), DM Sans, sans-serif';
const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

/**
 * Card padding 28 → 20 px at 560 px and below (RFC 0031 §2), as one fluid
 * value: the form has no breakpoint of its own for spacing.
 */
const CARD_PADDING = 'clamp(20px, calc(20px + (100vw - 560px) * 0.1), 28px)';

/**
 * The rendered bio takes its colours from the `--aq-*` tokens, like the rest of
 * the card, instead of the typography plugin's own light / inverted palettes.
 */
const BIO_PROSE = [
  '[&_.prose]:[--tw-prose-body:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-headings:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-bold:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-links:var(--aq-accent2)]',
  '[&_.prose]:[--tw-prose-bullets:var(--aq-text2)]',
  '[&_.prose]:[--tw-prose-counters:var(--aq-text2)]',
  '[&_.prose]:[--tw-prose-quotes:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-quote-borders:var(--aq-border3)]',
  '[&_.prose]:[--tw-prose-code:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-hr:var(--aq-border2)]',
].join(' ');

const s = {
  card: { background: 'var(--aq-bg2)', border: '1px solid var(--aq-border)', borderRadius: 14, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', minWidth: 0 },
  section: { padding: CARD_PADDING, borderBottom: '1px solid var(--aq-border)' },
  h2: { fontFamily: FONT_TITLE, fontSize: 17, fontWeight: 700, margin: '0 0 6px' },
  hint: { fontSize: 13, lineHeight: 1.5, color: 'var(--aq-text2)', margin: '0 0 20px' },
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--aq-text2)', letterSpacing: '0.3px', marginBottom: 6 },
  input: { width: '100%', minHeight: 44, padding: '11px 14px', background: 'var(--aq-bg3)', border: '1px solid var(--aq-border2)', borderRadius: 10, fontFamily: FONT_BODY, fontSize: 14, color: 'var(--aq-text)', caretColor: 'var(--aq-accent)' },
  inputError: { border: '1px solid var(--aq-error)', boxShadow: '0 0 0 3px var(--aq-error-bg)' },
  fieldError: { fontSize: 12, color: 'var(--aq-error)', margin: '6px 0 0' },
  helper: { fontSize: 12, lineHeight: 1.5, color: 'var(--aq-text2)', margin: '6px 0 0' },
  secondary: { minHeight: 44, padding: '10px 18px', borderRadius: 10, border: '1px solid var(--aq-border2)', background: 'transparent', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, color: 'var(--aq-text)' },
} satisfies Record<string, CSSProperties>;

type FieldErrors = { name?: string; phone?: string; bio?: string };
type BioMode = 'preview' | 'edit';

type ProfileFormProps = {
  /** The saved profile. The header block and the dirty check read it, never the typed values. */
  profile: Profile;
  /** Called with the profile the API returned after a successful save. */
  onSaved: (profile: Profile) => void;
};

/**
 * The profile form card (RFC 0031 §1): the photo row, *Personal details*,
 * *About me* and the footer with the one save button. Name, phone, the two
 * marks and the bio are saved together through `PATCH /v1/me/profile`, and only
 * the fields that differ from the saved profile are sent.
 *
 * Validation runs the functions the API enforces (`normalizePhone`,
 * `sanitizeProfileBio`, the shared limits), so a value refused here is one the
 * API would refuse too.
 */
export function ProfileForm({ profile, onSaved }: ProfileFormProps) {
  const dict = useDict();
  const copy = dict.profile;
  const client = useApiClient();
  const id = useId();

  const [name, setName] = useState(profile.name);
  // Shown formatted (RFC 0031 §4); the dirty check below compares normalised
  // digits, so an untouched formatted value is not a change.
  const [phone, setPhone] = useState(formatPhone(profile.phone));
  const [whatsapp, setWhatsapp] = useState(profile.phoneWhatsapp);
  const [telegram, setTelegram] = useState(profile.phoneTelegram);
  const [bio, setBio] = useState(profile.bio);
  // An empty text opens in the textarea: there is nothing to preview.
  const [bioMode, setBioMode] = useState<BioMode>(profile.bio ? 'preview' : 'edit');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Focus follows a switch the user asked for, never the first render.
  const bioSwitchedRef = useRef(false);
  const bioSourceRef = useRef<HTMLTextAreaElement>(null);
  const bioEditRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!bioSwitchedRef.current) return;
    bioSwitchedRef.current = false;
    if (bioMode === 'edit') bioSourceRef.current?.focus();
    else bioEditRef.current?.focus();
  }, [bioMode]);

  const trimmedName = name.trim();
  const trimmedPhone = phone.trim();
  const phoneEmpty = trimmedPhone === '';
  const phoneDigits = phoneEmpty ? '' : normalizePhone(trimmedPhone);
  const phoneInvalid = !phoneEmpty && phoneDigits === '';
  const cleanBio = sanitizeProfileBio(bio);

  const nameChanged = trimmedName !== profile.name;
  const phoneChanged = phoneEmpty ? profile.phone !== null : phoneDigits !== profile.phone;
  const whatsappChanged = whatsapp !== profile.phoneWhatsapp;
  const telegramChanged = telegram !== profile.phoneTelegram;
  const bioChanged = cleanBio !== profile.bio;
  const dirty = nameChanged || phoneChanged || whatsappChanged || telegramChanged || bioChanged;

  /** Every edit clears the saved message and the error of the field it touches. */
  function edited(field?: keyof FieldErrors) {
    setSaved(false);
    setSaveError(false);
    if (field && errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function changePhone(value: string) {
    setPhone(value);
    // Clearing the number unticks both marks: there is nothing left for them to describe.
    if (value.trim() === '') {
      setWhatsapp(false);
      setTelegram(false);
    }
    edited('phone');
  }

  function switchBio(mode: BioMode) {
    bioSwitchedRef.current = true;
    setBioMode(mode);
  }

  function validate(): FieldErrors {
    const found: FieldErrors = {};
    if (trimmedName.length < PROFILE_NAME_MIN) found.name = copy.errors.nameTooShort(PROFILE_NAME_MIN);
    else if (trimmedName.length > PROFILE_NAME_MAX) found.name = copy.errors.nameTooLong(PROFILE_NAME_MAX);
    if (phoneInvalid) found.phone = copy.errors.phoneInvalid;
    if (cleanBio.length > PROFILE_BIO_MAX) found.bio = copy.errors.bioTooLong(PROFILE_BIO_MAX);
    return found;
  }

  /** A refusal from the API, placed under the field it names. */
  function refusalMessage(err: ProfileApiError): FieldErrors | null {
    if (err.field === 'name') {
      return { name: err.detail === 'TooLong' ? copy.errors.nameTooLong(PROFILE_NAME_MAX) : copy.errors.nameTooShort(PROFILE_NAME_MIN) };
    }
    if (err.field === 'phone') return { phone: copy.errors.phoneInvalid };
    if (err.field === 'phoneWhatsapp' || err.field === 'phoneTelegram') return { phone: copy.errors.phoneRequired };
    if (err.field === 'bio') return { bio: copy.errors.bioTooLong(PROFILE_BIO_MAX) };
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || saving) return;

    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      // A long text can only be fixed in the textarea.
      if (found.bio) setBioMode('edit');
      return;
    }

    const input: UpdateProfileInput = {};
    if (nameChanged) input.name = trimmedName;
    if (phoneChanged) input.phone = phoneEmpty ? null : phoneDigits;
    // Clearing the number already stores both marks as false.
    if (!phoneEmpty) {
      if (whatsappChanged) input.phoneWhatsapp = whatsapp;
      if (telegramChanged) input.phoneTelegram = telegram;
    }
    if (bioChanged) input.bio = cleanBio;

    setSaving(true);
    setSaveError(false);
    try {
      const next = await client.profile.updateProfile(input);
      setName(next.name);
      setPhone(formatPhone(next.phone));
      setWhatsapp(next.phoneWhatsapp);
      setTelegram(next.phoneTelegram);
      setBio(next.bio);
      if (!next.bio) setBioMode('edit');
      setSaved(true);
      onSaved(next);
    } catch (err) {
      const refusal = err instanceof ProfileApiError ? refusalMessage(err) : null;
      if (refusal) {
        setErrors(refusal);
        if (refusal.bio) setBioMode('edit');
      } else {
        setSaveError(true);
      }
    } finally {
      setSaving(false);
    }
  }

  const nameId = `${id}-name`;
  const phoneId = `${id}-phone`;
  const marksId = `${id}-marks`;
  const emailId = `${id}-email`;
  const bioId = `${id}-bio`;
  const personalId = `${id}-personal`;
  const aboutId = `${id}-about`;
  const canSave = dirty && !saving;

  return (
    <form onSubmit={handleSubmit} noValidate style={s.card} aria-label={copy.title}>
      {/* Photo row. It mirrors the saved profile; the buttons arrive with the upload. */}
      <div style={{ ...s.section, display: 'flex', alignItems: 'center', gap: 18 }}>
        <div
          aria-hidden="true"
          style={{ flexShrink: 0, width: 96, height: 96, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--aq-accent)', color: '#0B0E17', fontFamily: FONT_TITLE, fontSize: 34, fontWeight: 700, letterSpacing: '0.5px' }}
        >
          {profileInitials(profile.name)}
        </div>
        <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <p style={{ fontFamily: FONT_TITLE, fontSize: 20, fontWeight: 700, lineHeight: 1.25, margin: 0 }} data-testid="profile-saved-name">
            {profile.name}
          </p>
          <p style={{ fontSize: 14, color: 'var(--aq-text2)', margin: '4px 0 0' }}>{profile.email}</p>
        </div>
      </div>

      <section aria-labelledby={personalId} style={s.section}>
        <h2 id={personalId} style={s.h2}>{copy.personal.title}</h2>
        <p style={s.hint}>{copy.personal.audience}</p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
          <div>
            <label htmlFor={nameId} style={s.label}>{copy.personal.nameLabel}</label>
            <input
              id={nameId}
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => { setName(e.target.value); edited('name'); }}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${nameId}-error` : undefined}
              style={{ ...s.input, ...(errors.name ? s.inputError : {}) }}
            />
            {errors.name && <p id={`${nameId}-error`} role="alert" style={s.fieldError}>{errors.name}</p>}
          </div>

          <div>
            <label htmlFor={phoneId} style={s.label}>{copy.personal.phoneLabel}</label>
            <input
              id={phoneId}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder={copy.personal.phonePlaceholder}
              value={phone}
              onChange={(e) => changePhone(e.target.value)}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? `${phoneId}-error` : undefined}
              style={{ ...s.input, ...(errors.phone ? s.inputError : {}) }}
            />
            {errors.phone && <p id={`${phoneId}-error`} role="alert" style={s.fieldError}>{errors.phone}</p>}

            {/* The two marks stay on one row under the phone at every width. */}
            <div role="group" aria-labelledby={marksId} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, marginTop: 6, opacity: phoneEmpty ? 0.55 : 1 }}>
              <span id={marksId} style={{ fontSize: 12, fontWeight: 600, color: 'var(--aq-text2)', whiteSpace: 'nowrap' }}>
                {copy.personal.marksLegend}
              </span>
              {/* The legend may take its own line on a narrow phone; the two marks never split. */}
              <span style={{ display: 'inline-flex', flexWrap: 'nowrap', columnGap: 14 }}>
                {[
                  { key: 'whatsapp', label: copy.personal.whatsapp, checked: whatsapp, set: setWhatsapp },
                  { key: 'telegram', label: copy.personal.telegram, checked: telegram, set: setTelegram },
                ].map((mark) => (
                  <label key={mark.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, fontSize: 14, color: 'var(--aq-text)', cursor: phoneEmpty ? 'not-allowed' : 'pointer', whiteSpace: 'nowrap' }}>
                    <input
                      type="checkbox"
                      checked={mark.checked}
                      disabled={phoneEmpty}
                      onChange={(e) => { mark.set(e.target.checked); edited('phone'); }}
                      style={{ width: 18, height: 18, accentColor: 'var(--aq-accent)', cursor: 'inherit' }}
                    />
                    {mark.label}
                  </label>
                ))}
              </span>
            </div>
          </div>
        </div>

        <div style={{ marginTop: 10 }}>
          <label htmlFor={emailId} style={s.label}>{copy.personal.emailLabel}</label>
          <input
            id={emailId}
            type="email"
            value={profile.email}
            readOnly
            aria-describedby={`${emailId}-helper`}
            style={{ ...s.input, background: 'transparent', color: 'var(--aq-text2)' }}
          />
          <p id={`${emailId}-helper`} style={s.helper}>{copy.personal.emailHelper}</p>
        </div>
      </section>

      <section aria-labelledby={aboutId} style={s.section}>
        <h2 id={aboutId} style={s.h2}>{copy.about.title}</h2>
        <p style={{ ...s.hint, marginBottom: 14 }}>{copy.about.audience}</p>

        {bioMode === 'preview' ? (
          <>
            <div data-testid="profile-bio-preview" className={BIO_PROSE} style={{ padding: '14px 16px', borderRadius: 10, border: '1px solid var(--aq-border)', background: 'var(--aq-bg)', overflowWrap: 'anywhere' }}>
              <MarkdownViewer content={cleanBio} className="prose-sm" />
            </div>
            <div style={{ marginTop: 12 }}>
              <button ref={bioEditRef} type="button" onClick={() => switchBio('edit')} style={{ ...s.secondary, cursor: 'pointer' }}>
                {copy.about.edit}
              </button>
            </div>
          </>
        ) : (
          <>
            <textarea
              id={bioId}
              ref={bioSourceRef}
              aria-label={copy.about.sourceLabel}
              value={bio}
              rows={6}
              onChange={(e) => { setBio(e.target.value); edited('bio'); }}
              aria-invalid={errors.bio ? true : undefined}
              aria-describedby={errors.bio ? `${bioId}-error ${bioId}-count` : `${bioId}-count`}
              style={{ ...s.input, display: 'block', minHeight: 140, lineHeight: 1.55, resize: 'vertical', ...(errors.bio ? s.inputError : {}) }}
            />
            {errors.bio && <p id={`${bioId}-error`} role="alert" style={s.fieldError}>{errors.bio}</p>}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12 }}>
              <button
                type="button"
                onClick={() => switchBio('preview')}
                disabled={cleanBio === ''}
                style={{ ...s.secondary, cursor: cleanBio === '' ? 'not-allowed' : 'pointer', opacity: cleanBio === '' ? 0.5 : 1 }}
              >
                {copy.about.preview}
              </button>
              <span
                id={`${bioId}-count`}
                style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums', color: cleanBio.length > PROFILE_BIO_MAX ? 'var(--aq-error)' : 'var(--aq-text2)' }}
              >
                {copy.about.counter(cleanBio.length, PROFILE_BIO_MAX)}
              </span>
            </div>
          </>
        )}
      </section>

      <div style={{ padding: CARD_PADDING, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 14 }}>
        {/* Always mounted, so a screen reader announces the message when it appears. */}
        <p role="status" style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--aq-accent3)' }}>
          {saved ? copy.save.saved : ''}
        </p>
        {saveError && (
          <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--aq-error)' }}>{copy.save.error}</p>
        )}
        <button
          type="submit"
          disabled={!canSave}
          className="max-[560px]:w-full"
          style={{ minHeight: 44, padding: '11px 24px', borderRadius: 10, border: 'none', fontFamily: FONT_TITLE, fontSize: 14, fontWeight: 700, background: 'var(--aq-accent)', color: '#0B0E17', cursor: canSave ? 'pointer' : 'not-allowed', opacity: canSave ? 1 : 0.5, boxShadow: canSave ? '0 4px 20px oklch(0.74 0.19 52 / 0.35)' : 'none', transition: 'opacity 0.2s' }}
        >
          {saving ? copy.save.saving : dict.common.saveChanges}
        </button>
      </div>
    </form>
  );
}
