'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@web/components/design-system';
import { formatEventWhen } from '@web/components/events/event-format';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminEventsApiError, type AdminEvent, type CreateEventInput } from '@web/lib/admin-events-api';
import { brand } from '@web/lib/brand';
import { DEFAULT_EVENT_TIMEZONE, wallTimeToInstant } from './event-datetime';
import { slugifyTitle } from './event-slug';

type CreateEventDialogProps = {
  /** Called with the new draft; the screen opens it. */
  onCreated: (event: AdminEvent) => void;
  onClose: () => void;
};

const FIELD_CLASS =
  'min-h-11 w-full rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50';

/**
 * *Novo evento*: title, start and timezone, with the public link derived from
 * the title until someone types in it. It creates the same draft the old form
 * did — audience `restricted`, the site's WhatsApp number and the message
 * composed from the dictionary template with this title and date — and the
 * rest is authored on the event's own page. A taken link keeps the dialog open.
 * Full screen under 640 px.
 */
export function CreateEventDialog({ onCreated, onClose }: CreateEventDialogProps) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.events;

  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [timezone, setTimezone] = useState(DEFAULT_EVENT_TIMEZONE);
  // `null` until a person types in the link's field; the link then follows the title.
  const [typedSlug, setTypedSlug] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const slug = typedSlug ?? slugifyTitle(title);

  const zone = timezone.trim() || DEFAULT_EVENT_TIMEZONE;
  const startsAtIso = wallTimeToInstant(startsAt, zone);

  /** The dictionary template, composed with this event's title and date. */
  const message = useMemo(() => {
    const when = startsAtIso
      ? formatEventWhen({ startsAt: startsAtIso, endsAt: null, timezone: zone }, dict.events.locale).date
      : '';
    return d.contact.messageTemplate(title.trim(), when);
  }, [d, dict.events.locale, startsAtIso, zone, title]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (title.trim() === '') return setError(d.form.requiredTitle);
    if (startsAtIso === null) return setError(d.form.requiredStartsAt);

    const payload: CreateEventInput = {
      title: title.trim(),
      summary: '',
      content: '',
      location: '',
      startsAt: startsAtIso,
      endsAt: null,
      timezone: zone,
      audience: 'restricted',
      whatsappNumber: brand.whatsapp.trim(),
      whatsappMessage: message,
      contactLabel: '',
    };
    // The slug is named explicitly, so what the field showed is what the event gets.
    if (slug.trim() !== '') payload.slug = slug.trim();

    setError('');
    setSubmitting(true);
    try {
      onCreated(await client.adminEvents.create(payload));
    } catch (failure) {
      // The API's error is a code, never shown raw.
      setError(
        failure instanceof AdminEventsApiError && failure.code === 'SlugConflict'
          ? d.form.errorSlugConflict
          : d.form.errorSaving,
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cev-heading"
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/40 sm:items-center sm:p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !submitting) onClose();
      }}
    >
      <div
        className="w-full overflow-y-auto border p-6 shadow-xl sm:max-w-md sm:rounded-lg"
        style={{ background: 'var(--aq-bg2)', borderColor: 'var(--aq-border2)' }}
      >
        <h2 id="cev-heading" className="mb-4 text-lg font-semibold" style={{ color: 'var(--aq-text)' }}>
          {d.start.createHeading}
        </h2>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="cev-title" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.form.titleLabel}
            </label>
            <input
              id="cev-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={d.form.titlePlaceholder}
              maxLength={200}
              className={FIELD_CLASS}
              autoFocus
            />
          </div>

          <div>
            <label htmlFor="cev-starts-at" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.form.startsAtLabel}
            </label>
            <input
              id="cev-starts-at"
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>

          <div>
            <label htmlFor="cev-timezone" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.form.timezoneLabel}
            </label>
            <input
              id="cev-timezone"
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              maxLength={64}
              className={FIELD_CLASS}
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--aq-text3)' }}>{d.form.timezoneHint}</p>
          </div>

          <div>
            <label htmlFor="cev-slug" className="mb-1 block text-sm font-medium" style={{ color: 'var(--aq-text2)' }}>
              {d.slug.label}
            </label>
            <input
              id="cev-slug"
              type="text"
              value={slug}
              onChange={(e) => setTypedSlug(e.target.value)}
              maxLength={120}
              className={`${FIELD_CLASS} font-mono`}
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--aq-text3)' }}>{d.slug.generatedHint}</p>
          </div>

          {error && <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" onClick={onClose} variant="secondary" size="md" className="min-h-11" disabled={submitting}>
              {d.start.createCancel}
            </Button>
            <Button type="submit" variant="primary" size="md" className="min-h-11" disabled={submitting} isLoading={submitting}>
              {d.form.createButton}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
