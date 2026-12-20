'use client';

import { useState, type FormEvent } from 'react';
import { SaveBar } from '@web/components/admin/shared/SaveBar';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import { AdminEventsApiError, type AdminEvent } from '@web/lib/admin-events-api';
import { SlugField } from './SlugField';

/**
 * *Endereço público*: the slug, locked on a saved event. It is sent only
 * after the explicit unlock and only when it differs from the stored one —
 * and alone, so no other field of the event travels with it. It has its own
 * save bar, unsaved indicator and guard.
 */
export function EventSlugSection({ event, showToast }: { event: AdminEvent; showToast: ShowToast }) {
  const client = useApiClient();
  const { replace } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;

  const [slug, setSlug] = useState(event.slug);
  const [unlocked, setUnlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const dirty = unlocked && slug.trim() !== event.slug;
  useUnsavedChangesGuard(dirty, d.settings.slugLeaveConfirm);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !dirty || slug.trim() === '') return;
    setSaving(true);
    setError('');
    try {
      const updated = await client.adminEvents.update(event.id, { slug: slug.trim() });
      replace(updated);
      setSlug(updated.slug);
      setUnlocked(false);
      showToast(d.settings.slugSaved, 'success');
    } catch (err) {
      // The typed value stays, so it can be corrected.
      setError(err instanceof AdminEventsApiError && err.code === 'SlugConflict' ? d.form.errorSlugConflict : d.form.errorSaving);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection headingId="evs-slug-heading" heading={d.settings.slugHeading} description={d.settings.slugHelp}>
      <form onSubmit={handleSave} noValidate className="space-y-4">
        <SlugField slug={slug} onSlugChange={setSlug} mode="edit" unlocked={unlocked} onUnlock={() => setUnlocked(true)} />
        <p className="text-xs" style={{ color: 'var(--aq-text2)' }}>
          {d.settings.addressLabel}:{' '}
          <code className="font-mono" data-testid="event-address">/events/{event.slug}</code>
        </p>
        {error && (
          <p role="alert" className="text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
        )}
        {unlocked && (
          <SaveBar dirty={dirty} saving={saving} unsavedLabel={d.settings.slugUnsaved} saveLabel={d.settings.slugSave} />
        )}
      </form>
    </SettingsSection>
  );
}
