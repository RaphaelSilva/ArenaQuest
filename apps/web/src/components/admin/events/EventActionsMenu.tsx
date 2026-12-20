'use client';

import { useState } from 'react';
import { ActionMenu, type ActionMenuItem } from '@web/components/admin/ActionMenu';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import { Toast, useToast } from '@web/components/admin/shared/Toast';
import { useAdminEvent } from '@web/context/admin-event-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';
import { RenameEventDialog } from './RenameEventDialog';
import { useArchiveEvent } from './use-archive-event';

/**
 * The shell's menu for the event itself: *Renomear*, *Arquivar* (or *Voltar
 * para rascunho* on an archived event), *Copiar ID* and — while the event is
 * published — *Abrir no mural*, which opens `/events/{slug}` in a new tab.
 * Archiving goes through the same hook as the *Ajustes* tab.
 */
export function EventActionsMenu({ event }: { event: AdminEvent }) {
  const client = useApiClient();
  const { replace } = useAdminEvent();
  const dict = useDict();
  const d = dict.admin.events;
  const { toast, showToast } = useToast();
  const archive = useArchiveEvent(showToast, replace);
  const [renaming, setRenaming] = useState(false);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(event.id);
      showToast(d.settings.idCopied, 'success');
    } catch {
      showToast(d.settings.idCopyFailed, 'error');
    }
  }

  async function backToDraft() {
    try {
      replace(await client.adminEvents.update(event.id, { status: 'draft' }));
      showToast(d.settings.movedToDraft, 'success');
    } catch {
      showToast(d.publish.errorTransition, 'error');
    }
  }

  const items: ActionMenuItem[] = [
    { key: 'rename', label: d.actions.rename, onSelect: () => setRenaming(true) },
    event.status === 'archived'
      ? { key: 'back-to-draft', label: d.actions.backToDraft, onSelect: () => void backToDraft() }
      : { key: 'archive', label: d.actions.archive, danger: true, onSelect: () => archive.request(event) },
    { key: 'copy-id', label: d.actions.copyId, onSelect: () => void copyId() },
    ...(event.status === 'published'
      ? [{
          key: 'open-on-board',
          label: d.actions.openOnBoard,
          onSelect: () => {
            window.open(`/events/${event.slug}`, '_blank', 'noopener,noreferrer');
          },
        }]
      : []),
  ];

  return (
    <>
      <ActionMenu label={d.actions.menuLabel} items={items} className="ml-auto flex-shrink-0" />
      {renaming && <RenameEventDialog event={event} onClose={() => setRenaming(false)} showToast={showToast} onRenamed={replace} />}
      {archive.target && (
        <ConfirmDialog message={archive.message} onConfirm={archive.confirm} onCancel={archive.cancel} />
      )}
      {toast && <Toast toast={toast} />}
    </>
  );
}
