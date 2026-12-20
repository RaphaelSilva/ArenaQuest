'use client';

import { useState, type FormEvent } from 'react';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { Button } from '@web/components/design-system';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { useHasRole } from '@web/hooks/use-auth';
import { useUnsavedChangesGuard } from '@web/hooks/use-unsaved-changes-guard';
import type { TopicNode } from '@web/lib/admin-topics-api';
import { SettingsSection } from '@web/components/admin/shared/SettingsSection';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { TopicArchiveSection } from './TopicArchiveSection';
import { TopicIdSection } from './TopicIdSection';
import { TopicPrerequisitesField } from './TopicPrerequisitesField';

const FIELD_CLASS = 'min-h-11 rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50';
const HELP_CLASS = 'mt-1 text-xs text-zinc-500 dark:text-zinc-400';
const FORM_ID = 'topic-settings-form';

/** What the tab owns and saves: nothing else ever travels in its `PATCH`. */
type SettingsValues = {
  status: TopicNode['status'];
  visibility: TopicNode['visibility'];
  estimatedMinutes: number;
  prerequisiteIds: string[];
};

function valuesOf(topic: TopicNode): SettingsValues {
  return {
    status: topic.status,
    visibility: topic.visibility,
    estimatedMinutes: topic.estimatedMinutes,
    prerequisiteIds: [...topic.prerequisiteIds],
  };
}

function sameValues(a: SettingsValues, b: SettingsValues): boolean {
  return a.status === b.status
    && a.visibility === b.visibility
    && a.estimatedMinutes === b.estimatedMinutes
    && a.prerequisiteIds.length === b.prerequisiteIds.length
    && a.prerequisiteIds.every((id, i) => id === b.prerequisiteIds[i]);
}

/**
 * The *Ajustes* tab: a list of sections — status, visibility, estimated
 * minutes, prerequisites, the topic id, *Arquivar* — and one save for the
 * first four. Like *Conteúdo*, the fields are keyed on the topic id, so a
 * list refresh never wipes what was typed.
 */
export function TopicSettingsForm() {
  const { topic } = useAdminTopics();
  if (!topic) return null;
  return <SettingsFields key={topic.id} topic={topic} />;
}

function SettingsFields({ topic }: { topic: TopicNode }) {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  // Publishing is an admin act: without the role `published` is never offered.
  const canPublish = useHasRole(ROLES.ADMIN);
  const dict = useDict();
  const d = dict.admin.topics;
  const { toast, showToast } = useToast();

  // The last saved values; the form is dirty while it differs from them.
  const [saved, setSaved] = useState<SettingsValues>(() => valuesOf(topic));
  const [status, setStatus] = useState(saved.status);
  const [visibility, setVisibility] = useState(saved.visibility);
  const [estimatedMinutes, setEstimatedMinutes] = useState(saved.estimatedMinutes);
  const [prerequisiteIds, setPrerequisiteIds] = useState(saved.prerequisiteIds);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // An archive made outside this tab (the topic actions menu) reaches the
  // list, not these fields: lock the status the same way `handleArchived` does.
  if (topic.status === 'archived' && saved.status !== 'archived') {
    setStatus('archived');
    setSaved({ ...saved, status: 'archived' });
  }

  const current: SettingsValues = { status, visibility, estimatedMinutes, prerequisiteIds };
  const dirty = !sameValues(current, saved);
  useUnsavedChangesGuard(dirty, d.content.leaveConfirm);

  // Archiving is one-way, so an archived topic's status is shown and locked.
  const statusLocked = saved.status === 'archived';

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !dirty) return;
    setError('');
    setSaving(true);
    const sent = current;
    // `status` travels only when it changed: the API refuses any body that
    // carries `published` from a content creator, even when the topic is
    // already published, so re-sending it would turn this save into a 403.
    const statusChanged = sent.status !== saved.status;
    try {
      // Only this tab's fields: title, content and tags belong to *Conteúdo*.
      await client.adminTopics.update(topic.id, {
        ...(statusChanged ? { status: sent.status } : {}),
        visibility: sent.visibility,
        estimatedMinutes: sent.estimatedMinutes,
        prerequisiteIds: sent.prerequisiteIds,
      });
      setSaved(sent);
      await refresh();
      showToast(d.toast.changesSaved, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : d.toast.failedSave;
      const attemptedPublish = statusChanged && sent.status === 'published';
      // The fields stay as typed; only the message explains the refusal.
      setError(attemptedPublish ? d.detail.publishForbidden(message) : message);
    } finally {
      setSaving(false);
    }
  }

  /** The archive went through: the status is now `archived`, the other edits stay. */
  function handleArchived() {
    setStatus('archived');
    setSaved((values) => ({ ...values, status: 'archived' }));
  }

  const statusHelp = statusLocked ? d.settings.statusLocked : !canPublish ? d.detail.publishAdminOnly : '';

  return (
    <div className="flex min-w-0 flex-1 flex-col" data-testid="topic-settings">
      <form id={FORM_ID} onSubmit={handleSave} noValidate>
        <SettingsSection headingId="ts-status-heading" heading={d.detail.statusLabel}>
          <select
            aria-labelledby="ts-status-heading"
            aria-describedby={statusHelp ? 'ts-status-help' : undefined}
            value={status}
            disabled={statusLocked}
            onChange={(e) => setStatus(e.target.value as SettingsValues['status'])}
            className={`w-full sm:max-w-sm ${FIELD_CLASS}`}
          >
            {statusLocked ? (
              <option value="archived">{d.detail.statusArchived}</option>
            ) : (
              <>
                <option value="draft">{d.detail.statusDraft}</option>
                {(canPublish || saved.status === 'published') && (
                  <option value="published">{d.detail.statusPublished}</option>
                )}
              </>
            )}
          </select>
          {statusHelp && <p id="ts-status-help" className={HELP_CLASS}>{statusHelp}</p>}
        </SettingsSection>

        <SettingsSection headingId="ts-visibility-heading" heading={d.detail.visibilityLabel}>
          <select
            aria-labelledby="ts-visibility-heading"
            aria-describedby="ts-visibility-help"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value as SettingsValues['visibility'])}
            className={`w-full sm:max-w-sm ${FIELD_CLASS}`}
          >
            <option value="public">{d.detail.visibilityPublic}</option>
            <option value="restricted">{d.detail.visibilityRestricted}</option>
            <option value="private">{d.detail.visibilityPrivate}</option>
          </select>
          <p id="ts-visibility-help" className={HELP_CLASS}>{d.detail.visibilityHelp}</p>
        </SettingsSection>

        <SettingsSection headingId="ts-minutes-heading" heading={d.detail.minutesLabel}>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            aria-labelledby="ts-minutes-heading"
            value={estimatedMinutes}
            onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
            className={`w-40 ${FIELD_CLASS}`}
          />
        </SettingsSection>

        <SettingsSection
          headingId="ts-prereqs-heading"
          heading={d.prereqs.heading}
          description={d.settings.prereqHelp}
          descriptionId="ts-prereqs-help"
        >
          {/* Picked by title, stored and sent as ids. */}
          <TopicPrerequisitesField
            labelledBy="ts-prereqs-heading"
            describedBy="ts-prereqs-help"
            topicId={topic.id}
            value={prerequisiteIds}
            onChange={setPrerequisiteIds}
          />
        </SettingsSection>
      </form>

      <TopicIdSection topicId={topic.id} />
      <TopicArchiveSection topic={topic} onArchived={handleArchived} showToast={showToast} />

      {error && (
        <p role="alert" className="pt-4 text-sm" style={{ color: 'var(--aq-error)' }}>{error}</p>
      )}

      {/* Same bar as *Conteúdo*: sticky inside the shell's scroll area. */}
      <div
        className="sticky bottom-0 z-10 -mx-4 mt-auto flex items-center justify-between gap-3 border-t px-4 py-3 sm:-mx-6 sm:px-6"
        style={{ borderColor: 'var(--aq-border)', background: 'var(--aq-bg)' }}
      >
        <span
          role="status"
          className="min-w-0 truncate text-sm font-medium"
          style={{ color: 'var(--aq-accent)' }}
          data-testid="topic-settings-unsaved"
        >
          {dirty ? d.content.unsaved : ''}
        </span>
        <Button type="submit" form={FORM_ID} variant="primary" size="md" className="min-h-11" disabled={saving || !dirty} isLoading={saving}>
          {d.content.save}
        </Button>
      </div>

      {toast && <Toast toast={toast} />}
    </div>
  );
}
