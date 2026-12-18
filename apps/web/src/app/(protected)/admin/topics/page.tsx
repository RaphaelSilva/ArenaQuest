'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ROLES } from '@arenaquest/shared/constants/roles';
import { useAuth, useHasRole } from '@web/hooks/use-auth';
import { useApiClient } from '@web/context/auth-context';
import { AdminTopicProvider, useAdminTopics } from '@web/context/admin-topic-context';
import type { TopicNode, CreateTopicInput } from '@web/lib/admin-topics-api';
import { ConfirmDialog } from '@web/components/admin/topics/ConfirmDialog';
import { CreateTopicModal } from '@web/components/admin/topics/CreateTopicModal';
import { Toast, useToast } from '@web/components/admin/topics/Toast';
import { TopicDetailForm } from '@web/components/admin/topics/TopicDetailForm';
import { TopicTree } from '@web/components/admin/topics/TopicTree';
import { Spinner } from '@web/components/spinner';
import { Button } from '@web/components/design-system';
import { useDict } from '@web/context/dict-context';

// ---------------------------------------------------------------------------
// Screen — header, tree pane, detail pane, dialogs
// ---------------------------------------------------------------------------

function TopicsScreen() {
  const client = useApiClient();
  const { refresh } = useAdminTopics();
  // Publishing a topic is an admin act (the API's `requireRole` gate): a
  // session without that role is never offered `published` here, mirroring
  // the events backoffice's `PublishControls`.
  const canPublish = useHasRole(ROLES.ADMIN);
  const dict = useDict();
  const d = dict.admin.topics;

  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Create
  const [showCreate, setShowCreate] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);

  // Archive confirm
  const [archiveTarget, setArchiveTarget] = useState<TopicNode | null>(null);

  const { toast, showToast } = useToast();

  async function handleCreate(data: CreateTopicInput) {
    await client.adminTopics.create(data);
    await refresh();
    showToast(d.toast.topicCreated, 'success');
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    try {
      await client.adminTopics.archive(archiveTarget.id);
      setArchiveTarget(null);
      if (selectedId === archiveTarget.id) setSelectedId(null);
      await refresh();
      showToast(d.toast.topicArchived, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : d.toast.failedArchive, 'error');
      setArchiveTarget(null);
    }
  }

  return (
    <main className="flex flex-1 flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900 flex-shrink-0">
        <div>
          <h1 className="text-[28px] font-bold text-zinc-900 dark:text-zinc-50" style={{ fontFamily: "'Space Grotesk', sans-serif", letterSpacing: '-0.5px' }}>{d.title}</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{d.subtitle}</p>
        </div>
        <Button
          onClick={() => { setCreateParentId(null); setShowCreate(true); }}
          variant="primary"
          size="md"
        >
          {d.newRootButton}
        </Button>
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden" style={{ backgroundColor: 'var(--aq-bg)' }}>
        {/* Left: tree panel — full width on mobile, responsive on desktop */}
        <div className={`${selectedId ? 'hidden detail:flex' : 'flex'} w-full detail:max-w-[50%] min-w-0 flex-col overflow-y-auto border-r border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900`}>
          <TopicTree
            selectedId={selectedId}
            onSelect={setSelectedId}
            onAddChild={(parentId) => { setCreateParentId(parentId); setShowCreate(true); }}
            onArchive={setArchiveTarget}
            showToast={showToast}
          />
        </div>

        {/* Right: detail pane */}
        <div className={`${selectedId ? 'flex' : 'hidden detail:flex'} flex-1 flex-col overflow-y-auto p-6 detail:p-8`}>
          <TopicDetailForm
            topicId={selectedId}
            canPublish={canPublish}
            onBack={() => setSelectedId(null)}
            showToast={showToast}
          />
        </div>
      </div>

      {/* Modals */}
      {showCreate && (
        <CreateTopicModal
          parentId={createParentId}
          onSubmit={handleCreate}
          onClose={() => { setShowCreate(false); setCreateParentId(null); }}
        />
      )}

      {archiveTarget && (
        <ConfirmDialog
          message={d.confirm.archiveMessage(archiveTarget.title)}
          onConfirm={handleArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}

      {toast && <Toast toast={toast} />}
    </main>
  );
}

// ---------------------------------------------------------------------------
// Page — RBAC guard, then the topic list provider around the screen
// ---------------------------------------------------------------------------

export default function AdminTopicsPage() {
  const router = useRouter();
  const { isLoading: authLoading } = useAuth();
  const canAccess = useHasRole(ROLES.ADMIN, ROLES.CONTENT_CREATOR);

  useEffect(() => {
    if (!authLoading && !canAccess) {
      router.replace('/dashboard');
    }
  }, [authLoading, canAccess, router]);

  const authSpinner = (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner className="h-8 w-8 text-zinc-600" />
    </div>
  );

  // The list is requested as soon as the role allows it — also while the
  // session is still settling — so the provider wraps the spinner too.
  if (!canAccess) return authLoading ? authSpinner : null;

  return (
    <AdminTopicProvider>
      {authLoading ? authSpinner : <TopicsScreen />}
    </AdminTopicProvider>
  );
}
