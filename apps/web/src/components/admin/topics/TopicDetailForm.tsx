'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { TagCombobox, type TagChipValue } from '@web/components/admin/TagCombobox';
import { Button, Badge } from '@web/components/design-system';
import { useApiClient } from '@web/context/auth-context';
import { useAdminTopics } from '@web/context/admin-topic-context';
import { useDict } from '@web/context/dict-context';
import type { ShowToast } from './Toast';
import { TopicMediaSection } from './TopicMediaSection';
import { STATUS_BADGE_MAP } from './topic-status-badge';
import { useTopicMedia } from './use-topic-media';

const LABEL_CLASS = 'mb-1 block text-sm font-medium text-zinc-700 dark:text-zinc-300';
const FIELD_CLASS = 'rounded border border-zinc-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50';
const HELP_CLASS = 'mt-1 text-xs text-zinc-500 dark:text-zinc-400';

type TopicDetailFormProps = {
  /** The selected topic's id, or `null` when nothing is selected. */
  topicId: string | null;
  /** Publishing is an admin act: without it `published` is never offered. */
  canPublish: boolean;
  /** Clears the selection (the phone back button). */
  onBack: () => void;
  showToast: ShowToast;
};

/**
 * The detail pane's content: the "select a topic" placeholder, or the selected
 * topic's heading, edit form and media section. It stays mounted across
 * selections, as the form state did in the page.
 */
export function TopicDetailForm({ topicId, canPublish, onBack, showToast }: TopicDetailFormProps) {
  const client = useApiClient();
  const { nodes, refresh } = useAdminTopics();
  const dict = useDict();
  const d = dict.admin.topics;

  const selectedNode = nodes.find((n) => n.id === topicId) ?? null;

  const [detailTitle, setDetailTitle] = useState('');
  const [detailContent, setDetailContent] = useState('');
  const [detailStatus, setDetailStatus] = useState<'draft' | 'published' | 'archived'>('draft');
  const [detailVisibility, setDetailVisibility] = useState<'public' | 'restricted' | 'private'>('restricted');
  const [detailMinutes, setDetailMinutes] = useState(0);
  const [detailTags, setDetailTags] = useState<TagChipValue[]>([]);
  const [detailPrereqIds, setDetailPrereqIds] = useState('');
  const [detailError, setDetailError] = useState('');
  const [detailSaving, setDetailSaving] = useState(false);

  const searchTags = useCallback(
    (q: string) => client.adminTags.list({ q, limit: 10 }),
    [client],
  );

  // Sync the form when the selected node changes
  useEffect(() => {
    setDetailTitle(selectedNode?.title ?? '');
    setDetailContent(selectedNode?.content ?? '');
    setDetailStatus(selectedNode?.status ?? 'draft');
    setDetailVisibility(selectedNode?.visibility ?? 'restricted');
    setDetailMinutes(selectedNode?.estimatedMinutes ?? 0);
    setDetailTags(selectedNode ? selectedNode.tags.map((t) => ({ name: t.name, isNew: false })) : []);
    setDetailPrereqIds(selectedNode ? selectedNode.prerequisiteIds.join(', ') : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicId, client, d]);

  const { media, loading: loadingMedia, reload: reloadMedia } = useTopicMedia(topicId, selectedNode !== null, showToast);

  async function handleDetailSave(e: FormEvent) {
    e.preventDefault();
    if (!topicId) return;
    setDetailError('');
    setDetailSaving(true);
    try {
      const prereqIds = detailPrereqIds
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      // `status` travels only when it changed: the API refuses any body that
      // carries `published` from a content creator, even when the topic is
      // already published, so re-sending it would turn a rename into a 403.
      const statusChanged = detailStatus !== selectedNode?.status;
      await client.adminTopics.update(topicId, {
        title: detailTitle,
        content: detailContent,
        ...(statusChanged ? { status: detailStatus } : {}),
        visibility: detailVisibility,
        estimatedMinutes: detailMinutes,
        tags: detailTags.map((t) => t.name),
        prerequisiteIds: prereqIds,
      });
      await refresh();
      showToast(d.toast.changesSaved, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : d.toast.failedSave;
      const attemptedPublish = detailStatus === 'published' && detailStatus !== selectedNode?.status;
      // The form values stay as typed; only the message explains the refusal.
      setDetailError(attemptedPublish ? d.detail.publishForbidden(message) : message);
    } finally {
      setDetailSaving(false);
    }
  }

  if (!selectedNode || !topicId) {
    return (
      <div className="flex h-full flex-col items-center justify-center space-y-4">
        <div className="rounded-full bg-zinc-100 p-6 dark:bg-zinc-800/50">
          <svg className="h-12 w-12 text-zinc-400 dark:text-zinc-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
        </div>
        <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">{d.selectToEdit}</p>
      </div>
    );
  }

  return (
    <>
      {/* Mobile back button */}
      <button
        onClick={onBack}
        className="mb-4 flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-50 detail:hidden"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        {d.backToTopics}
      </button>
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[28px] font-bold text-zinc-900 dark:text-zinc-50" style={{ fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}>
              {detailTitle || d.untitledTopic}
            </h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">{d.topicIdLabel} <code className="font-mono text-xs">{topicId}</code></p>
          </div>
          <Badge status={STATUS_BADGE_MAP[detailStatus] || 'draft'}>
            {detailStatus}
          </Badge>
        </div>

        <form onSubmit={handleDetailSave} className="space-y-6" noValidate>
          <div>
            <label htmlFor="dp-title" className={LABEL_CLASS}>{d.detail.titleLabel}</label>
            <input
              id="dp-title"
              type="text"
              value={detailTitle}
              onChange={(e) => setDetailTitle(e.target.value)}
              className={`w-full ${FIELD_CLASS}`}
            />
          </div>

          <div>
            <label htmlFor="dp-status" className={LABEL_CLASS}>{d.detail.statusLabel}</label>
            <select
              id="dp-status"
              value={detailStatus}
              onChange={(e) => setDetailStatus(e.target.value as typeof detailStatus)}
              className={`w-full ${FIELD_CLASS}`}
            >
              <option value="draft">{d.detail.statusDraft}</option>
              {(canPublish || selectedNode.status === 'published') && (
                <option value="published">{d.detail.statusPublished}</option>
              )}
              <option value="archived">{d.detail.statusArchived}</option>
            </select>
            {!canPublish && <p className={HELP_CLASS}>{d.detail.publishAdminOnly}</p>}
          </div>

          <div>
            <label htmlFor="dp-visibility" className={LABEL_CLASS}>{d.detail.visibilityLabel}</label>
            <select
              id="dp-visibility"
              value={detailVisibility}
              onChange={(e) => setDetailVisibility(e.target.value as typeof detailVisibility)}
              className={`w-full ${FIELD_CLASS}`}
            >
              <option value="public">{d.detail.visibilityPublic}</option>
              <option value="restricted">{d.detail.visibilityRestricted}</option>
              <option value="private">{d.detail.visibilityPrivate}</option>
            </select>
            <p className={HELP_CLASS}>{d.detail.visibilityHelp}</p>
          </div>

          <div>
            <label htmlFor="dp-content" className={LABEL_CLASS}>{d.detail.contentLabel}</label>
            <textarea
              id="dp-content"
              value={detailContent}
              onChange={(e) => setDetailContent(e.target.value)}
              rows={8}
              className="w-full rounded border border-zinc-300 px-3 py-2 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50"
            />
          </div>

          <div>
            <label htmlFor="dp-minutes" className={LABEL_CLASS}>{d.detail.minutesLabel}</label>
            <input
              id="dp-minutes"
              type="number"
              min={0}
              value={detailMinutes}
              onChange={(e) => setDetailMinutes(Number(e.target.value))}
              className={`w-40 ${FIELD_CLASS}`}
            />
          </div>

          <div>
            <label htmlFor="dp-tags" className={LABEL_CLASS}>{d.detail.tagsLabel}</label>
            <TagCombobox
              id="dp-tags"
              value={detailTags}
              onChange={setDetailTags}
              searchTags={searchTags}
            />
          </div>

          <div>
            <label htmlFor="dp-prereqs" className={LABEL_CLASS}>
              {d.detail.prereqIdsLabel} <span className="font-normal text-zinc-400">{d.detail.prereqIdsHint}</span>
            </label>
            <input
              id="dp-prereqs"
              type="text"
              value={detailPrereqIds}
              onChange={(e) => setDetailPrereqIds(e.target.value)}
              placeholder={d.detail.prereqIdsPlaceholder}
              className={`w-full ${FIELD_CLASS}`}
            />
          </div>

          {detailError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{detailError}</p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <Button
              type="submit"
              disabled={detailSaving}
              variant="primary"
              size="md"
              isLoading={detailSaving}
            >
              {d.detail.saveButton}
            </Button>
          </div>
        </form>

        <TopicMediaSection
          topicId={topicId}
          media={media}
          loading={loadingMedia}
          onReload={reloadMedia}
          showToast={showToast}
        />
      </div>
    </>
  );
}
