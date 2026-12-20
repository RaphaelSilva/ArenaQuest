'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { formatEventWhen } from '@web/components/events/event-format';
import { brand } from '@web/lib/brand';
import {
  AdminEventsApiError,
  type AdminEvent,
  type AdminEventAudience,
  type AdminEventAudienceGrants,
  type AdminEventStatus,
  type UpdateEventInput,
} from '@web/lib/admin-events-api';
import { AudienceSelector } from './AudienceSelector';
import { CONTACT_SECTION_ID } from './EventContentForm';
import { FlyerSection } from './FlyerSection';
import { PublishControls } from './PublishControls';
import { SlugField } from './SlugField';
import { WhatsappFields } from './WhatsappFields';

const EMPTY_GRANTS: AdminEventAudienceGrants = { groupIds: [], userIds: [] };

/** The audience call failed after the event itself was written. */
class GrantsFailed extends Error {}

/**
 * The sections that have no tab of their own yet — public link, audience,
 * contact, flyer and status — rendered below *Conteúdo* with the behaviour
 * they had in the single form. They save on their own button and never send
 * a *Conteúdo* field. Tasks 02–04 move each of them into a tab.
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
  const [audience, setAudience] = useState<AdminEventAudience>(event.audience);
  const [grants, setGrants] = useState<AdminEventAudienceGrants>(event.audienceGrants ?? EMPTY_GRANTS);
  const [whatsappNumber, setWhatsappNumber] = useState(event.whatsappNumber ?? brand.whatsapp);
  const [whatsappMessage, setWhatsappMessage] = useState(event.whatsappMessage ?? '');
  const [contactLabel, setContactLabel] = useState(event.contactLabel ?? '');

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [formError, setFormError] = useState('');
  const [transition, setTransition] = useState<AdminEventStatus | null>(null);
  const [transitionError, setTransitionError] = useState('');

  const suggestedMessage = useMemo(
    () => d.contact.messageTemplate(event.title.trim(), formatEventWhen(event, dict.events.locale).date),
    [d, dict.events.locale, event],
  );

  const handleSubmit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    setSaving(true);
    setSaved(false);
    setFormError('');
    try {
      const payload: UpdateEventInput = { audience, whatsappNumber: whatsappNumber.trim(), whatsappMessage, contactLabel: contactLabel.trim() };
      if (slugUnlocked && slug.trim() !== '' && slug.trim() !== event.slug) payload.slug = slug.trim();
      const updated = await client.adminEvents.update(event.id, payload);
      if (audience === 'restricted') {
        try {
          await client.adminEvents.replaceAudience(event.id, grants);
        } catch {
          throw new GrantsFailed();
        }
      }
      replace(audience === 'restricted' ? { ...updated, audienceGrants: grants } : updated);
      setSaved(true);
    } catch (error) {
      if (error instanceof GrantsFailed) setFormError(d.audience.errorSavingGrants);
      else if (error instanceof AdminEventsApiError && error.code === 'SlugConflict') setFormError(d.form.errorSlugConflict);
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

      <AudienceSelector audience={audience} onAudienceChange={setAudience} grants={grants} onGrantsChange={setGrants} />

      <div id={CONTACT_SECTION_ID}>
        <WhatsappFields
          number={whatsappNumber}
          onNumberChange={setWhatsappNumber}
          message={whatsappMessage}
          onMessageChange={setWhatsappMessage}
          contactLabel={contactLabel}
          onContactLabelChange={setContactLabel}
          suggestedMessage={suggestedMessage}
          onUseSuggestion={() => setWhatsappMessage(suggestedMessage)}
          titleChanged={false}
        />
      </div>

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
