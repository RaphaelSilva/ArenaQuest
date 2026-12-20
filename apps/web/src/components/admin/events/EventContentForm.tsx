'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { FIELD_CLASS, MarkdownField } from '@web/components/admin/shared/MarkdownField';
import { SaveBar } from '@web/components/admin/shared/SaveBar';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { adminEventTabHref } from './AdminEventTabs';
import { DEFAULT_EVENT_TIMEZONE, instantToWallTime, wallTimeToInstant } from './event-datetime';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300';
const HINT_CLASS = 'mt-1 text-xs text-zinc-500 dark:text-zinc-400';

/** What the tab owns and saves: nothing else ever travels in its `PATCH`, `slug` included. */
type ContentValues = {
  title: string;
  summary: string;
  content: string;
  location: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
};

function valuesOf(event: AdminEvent): ContentValues {
  return {
    title: event.title,
    summary: event.summary,
    content: event.content,
    location: event.location,
    startsAt: instantToWallTime(event.startsAt, event.timezone),
    endsAt: event.endsAt ? instantToWallTime(event.endsAt, event.timezone) : '',
    timezone: event.timezone,
  };
}

/**
 * The *Conteúdo* tab: title, summary, when and where, and the Markdown
 * description with *Escrever* / *Visualizar*. The fields are keyed on the
 * event id, so they are seeded when an event is opened and never again — a
 * replaced event cannot wipe typed text.
 */
export function EventContentForm() {
  const { event } = useAdminEvent();
  if (!event) return null;
  return <ContentFields key={event.id} event={event} />;
}

function ContentFields({ event }: { event: AdminEvent }) {
  const client = useApiClient();
  const { replace } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;
  const { toast, showToast } = useToast();

  // The last saved values; the form is dirty while it differs from them.
  const [saved, setSaved] = useState<ContentValues>(() => valuesOf(event));
  const [values, setValues] = useState<ContentValues>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // A rename from the actions menu reaches an untouched title field; a title
  // being edited is never overwritten.
  const [seenTitle, setSeenTitle] = useState(event.title);
  if (event.title !== seenTitle) {
    setSeenTitle(event.title);
    if (values.title === saved.title) {
      setValues((current) => ({ ...current, title: event.title }));
      setSaved((current) => ({ ...current, title: event.title }));
    }
  }

  const set = <K extends keyof ContentValues>(key: K) => (value: ContentValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const dirty = (Object.keys(values) as (keyof ContentValues)[]).some((key) => values[key] !== saved[key]);
  useUnsavedChangesGuard(dirty, d.content.leaveConfirm);

  // The stored message still names the stored title while the title field differs from it.
  const storedMessage = event.whatsappMessage ?? '';
  const titleNote =
    event.title !== '' &&
    storedMessage.includes(event.title) &&
    values.title.trim() !== event.title;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;

    const timezone = values.timezone.trim() || DEFAULT_EVENT_TIMEZONE;
    const startsAtIso = wallTimeToInstant(values.startsAt, timezone);
    const endsAtIso = values.endsAt ? wallTimeToInstant(values.endsAt, timezone) : null;
    if (values.title.trim() === '') return setError(d.form.requiredTitle);
    if (startsAtIso === null) return setError(d.form.requiredStartsAt);
    if (values.endsAt !== '' && (endsAtIso === null || endsAtIso <= startsAtIso)) {
      return setError(d.form.invalidRange);
    }

    setError('');
    setSaving(true);
    const sent = values;
    try {
      const updated = await client.adminEvents.update(event.id, {
        title: sent.title.trim(),
        summary: sent.summary.trim(),
        content: sent.content,
        location: sent.location.trim(),
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        timezone,
      });
      setSaved(sent);
      replace(updated);
      showToast(d.content.saved, 'success');
    } catch {
      // The fields stay as typed; the API's error is a code, never shown raw.
      setError(d.form.errorSaving);
      showToast(d.form.errorSaving, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="flex min-w-0 flex-col gap-5" noValidate>
      <div>
        <label htmlFor="event-title" className={LABEL_CLASS}>{d.form.titleLabel}</label>
        <input
          id="event-title"
          type="text"
          value={values.title}
          onChange={(e) => set('title')(e.target.value)}
          placeholder={d.form.titlePlaceholder}
          maxLength={200}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
        {titleNote && (
          <p className="mt-2 text-xs" style={{ color: 'var(--aq-error)' }} data-testid="event-title-note">
            {d.content.titleChangedNote}{' '}
            <Link href={adminEventTabHref(event.id, 'audience')} className="inline-flex min-h-11 items-center font-semibold underline">
              {d.content.titleChangedLink}
            </Link>
          </p>
        )}
      </div>

      <div>
        <label htmlFor="event-summary" className={LABEL_CLASS}>{d.form.summaryLabel}</label>
        <input
          id="event-summary"
          type="text"
          value={values.summary}
          onChange={(e) => set('summary')(e.target.value)}
          maxLength={500}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
        <p className={HINT_CLASS}>{d.form.summaryHint}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="event-starts-at" className={LABEL_CLASS}>{d.form.startsAtLabel}</label>
          <input
            id="event-starts-at"
            type="datetime-local"
            value={values.startsAt}
            onChange={(e) => set('startsAt')(e.target.value)}
            className={`min-h-11 ${FIELD_CLASS}`}
          />
        </div>
        <div>
          <label htmlFor="event-ends-at" className={LABEL_CLASS}>{d.form.endsAtLabel}</label>
          <input
            id="event-ends-at"
            type="datetime-local"
            value={values.endsAt}
            onChange={(e) => set('endsAt')(e.target.value)}
            className={`min-h-11 ${FIELD_CLASS}`}
          />
          <p className={HINT_CLASS}>{d.form.endsAtHint}</p>
        </div>
      </div>

      <div>
        <label htmlFor="event-timezone" className={LABEL_CLASS}>{d.form.timezoneLabel}</label>
        <input
          id="event-timezone"
          type="text"
          value={values.timezone}
          onChange={(e) => set('timezone')(e.target.value)}
          maxLength={64}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
        <p className={HINT_CLASS}>{d.form.timezoneHint}</p>
      </div>

      <div>
        <label htmlFor="event-location" className={LABEL_CLASS}>{d.form.locationLabel}</label>
        <input
          id="event-location"
          type="text"
          value={values.location}
          onChange={(e) => set('location')(e.target.value)}
          placeholder={d.form.locationPlaceholder}
          maxLength={200}
          className={`min-h-11 ${FIELD_CLASS}`}
        />
      </div>

      <MarkdownField
        id="event-content"
        label={d.form.contentLabel}
        value={values.content}
        onChange={set('content')}
        modeLabel={d.content.modeLabel}
        writeLabel={d.content.write}
        previewLabel={d.content.preview}
        previewEmpty={d.content.previewEmpty}
        previewTestId="event-content-preview"
      />

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}

      <SaveBar dirty={dirty} saving={saving} unsavedLabel={d.content.unsaved} saveLabel={d.content.save} />

      {toast && <Toast toast={toast} />}
    </form>
  );
}
