'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { SaveBar } from '@web/components/admin/shared/SaveBar';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { formatEventWhen } from '@web/components/events/event-format';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import { brand } from '@web/lib/brand';
import type { AdminEvent, AdminEventAudience, AdminEventAudienceGrants } from '@web/lib/admin-events-api';
import { AudienceSelector } from './AudienceSelector';
import { WhatsappFields } from './WhatsappFields';

const EMPTY_GRANTS: AdminEventAudienceGrants = { groupIds: [], userIds: [] };

/** What the tab owns and saves; nothing else ever travels in its `PATCH`. */
type AudienceValues = {
  audience: AdminEventAudience;
  grants: AdminEventAudienceGrants;
  whatsappNumber: string;
  whatsappMessage: string;
  contactLabel: string;
};

function valuesOf(event: AdminEvent): AudienceValues {
  return {
    audience: event.audience,
    grants: event.audienceGrants ?? EMPTY_GRANTS,
    whatsappNumber: event.whatsappNumber ?? brand.whatsapp,
    whatsappMessage: event.whatsappMessage ?? '',
    contactLabel: event.contactLabel ?? '',
  };
}

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

function sameValues(a: AudienceValues, b: AudienceValues): boolean {
  return (
    a.audience === b.audience &&
    a.whatsappNumber === b.whatsappNumber &&
    a.whatsappMessage === b.whatsappMessage &&
    a.contactLabel === b.contactLabel &&
    sameIds(a.grants.groupIds, b.grants.groupIds) &&
    sameIds(a.grants.userIds, b.grants.userIds)
  );
}

/**
 * The *Público* tab: who can read the event and the WhatsApp contact. Fields
 * are keyed on the event id — seeded when an event is opened and never again,
 * so a stored message is never overwritten on load.
 */
export function EventAudienceForm() {
  const { event } = useAdminEvent();
  if (!event) return null;
  return <AudienceFields key={event.id} event={event} />;
}

function AudienceFields({ event }: { event: AdminEvent }) {
  const client = useApiClient();
  const { replace } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;
  const { toast, showToast } = useToast();

  const [saved, setSaved] = useState<AudienceValues>(() => valuesOf(event));
  const [values, setValues] = useState<AudienceValues>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const set = <K extends keyof AudienceValues>(key: K) => (value: AudienceValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const dirty = !sameValues(values, saved);
  useUnsavedChangesGuard(dirty, d.audienceTab.leaveConfirm);

  // The suggestion always comes from the STORED title and start.
  const suggestedMessage = useMemo(
    () => d.contact.messageTemplate(event.title.trim(), formatEventWhen(event, dict.events.locale).date),
    [d, dict.events.locale, event],
  );

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError('');
    setSaving(true);
    const sent = values;
    let updated: AdminEvent;
    try {
      updated = await client.adminEvents.update(event.id, {
        audience: sent.audience,
        whatsappNumber: sent.whatsappNumber.trim(),
        whatsappMessage: sent.whatsappMessage,
        contactLabel: sent.contactLabel.trim(),
      });
    } catch {
      setError(d.form.errorSaving);
      showToast(d.form.errorSaving, 'error');
      setSaving(false);
      return;
    }

    try {
      if (sent.audience === 'restricted') await client.adminEvents.replaceAudience(event.id, sent.grants);
      replace(sent.audience === 'restricted' ? { ...updated, audienceGrants: sent.grants } : updated);
      setSaved(sent);
      showToast(d.audienceTab.saved, 'success');
    } catch {
      // The event itself is saved: show it as saved, with the grants message only.
      replace(updated);
      setSaved({ ...sent, grants: saved.grants });
      setError(d.audience.errorSavingGrants);
      showToast(d.audience.errorSavingGrants, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="flex min-w-0 flex-col gap-8" noValidate>
      <AudienceSelector
        audience={values.audience}
        onAudienceChange={set('audience')}
        grants={values.grants}
        onGrantsChange={set('grants')}
      />

      <WhatsappFields
        number={values.whatsappNumber}
        onNumberChange={set('whatsappNumber')}
        message={values.whatsappMessage}
        onMessageChange={set('whatsappMessage')}
        contactLabel={values.contactLabel}
        onContactLabelChange={set('contactLabel')}
        suggestedMessage={suggestedMessage}
        onUseSuggestion={() => set('whatsappMessage')(suggestedMessage)}
        titleChanged={false}
      />

      {error && (
        <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}

      <SaveBar dirty={dirty} saving={saving} unsavedLabel={d.audienceTab.unsaved} saveLabel={d.audienceTab.save} />

      {toast && <Toast toast={toast} />}
    </form>
  );
}
