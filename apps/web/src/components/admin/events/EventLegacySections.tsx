'use client';

import { useState, type FormEvent } from 'react';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import {
  AdminEventsApiError,
  type AdminEvent,
  type AdminEventStatus,
  type UpdateEventInput,
} from '@web/lib/admin-events-api';
import { FlyerSection } from './FlyerSection';
import { PublishControls } from './PublishControls';
import { SlugField } from './SlugField';

/**
 * The sections that have no tab of their own yet — public link, flyer and
 * status — rendered below *Conteúdo* with the behaviour
 * they had in the single form. They save on their own button and never send
 * a *Conteúdo* field. Tasks 03–04 move each of them into a tab.
 */
export function EventLegacySections({ canPublish }: { canPublish: boolean }) {
  const { event } = useAdminEvent();
  if (!event) return null;
  return <LegacyFields key={event.id} event={event} canPublish={canPublish} />;
}

function LegacyFields({ event, canPublish }: { event: AdminEvent; canPublish: boolean }) {
  const client = useApiClient();
  const { replace, refresh } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;

  const [slug, setSlug] = useState(event.slug);
  const [slugUnlocked, setSlugUnlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState('');
  const [transition, setTransition] = useState<AdminEventStatus | null>(null);
  const [transitionError, setTransitionError] = useState('');

  const handleSubmit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    setSaving(true);
    setSaved(false);
    setFormError('');
    try {
      const payload: UpdateEventInput = {};
      if (slugUnlocked && slug.trim() !== '' && slug.trim() !== event.slug) payload.slug = slug.trim();
      if (Object.keys(payload).length > 0) replace(await client.adminEvents.update(event.id, payload));
      setSaved(true);
    } catch (error) {
      if (error instanceof AdminEventsApiError && error.code === 'SlugConflict') setFormError(d.form.errorSlugConflict);
      else setFormError(d.form.errorSaving);
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (next: AdminEventStatus) => {
    setTransition(next);
    setTransitionError('');
    try {
      replace(await client.adminEvents.update(event.id, { status: next }));
    } catch (error) {
      setTransitionError(
        error instanceof AdminEventsApiError && error.status === 403 ? d.publish.forbidden : d.publish.errorTransition,
      );
    } finally {
      setTransition(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="mt-10 space-y-8 pb-6" data-testid="event-legacy-sections">
      <SlugField
        slug={slug}
        onSlugChange={setSlug}
        mode="edit"
        unlocked={slugUnlocked}
        onUnlock={() => setSlugUnlocked(true)}
      />

      <FlyerSection eventId={event.id} flyer={event.flyer} onFlyerChanged={() => void refresh()} />

      {formError && (
        <p role="alert" className="text-sm" style={{ color: 'var(--error)' }}>{formError}</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="min-h-11 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60"
          style={{ background: 'var(--accent)', color: '#0B0E17' }}
        >
          {saving ? d.form.saving : d.form.saveButton}
        </button>
        {saved && (
          <span role="status" className="text-sm" style={{ color: 'var(--text2)' }}>{d.form.saved}</span>
        )}
      </div>

      <PublishControls
        status={event.status}
        canPublish={canPublish}
        pending={transition}
        error={transitionError}
        onTransition={handleTransition}
      />
    </form>
  );
}
