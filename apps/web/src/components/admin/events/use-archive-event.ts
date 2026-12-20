'use client';

import { useState } from 'react';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import type { AdminEvent } from '@web/lib/admin-events-api';

type ArchiveTarget = Pick<AdminEvent, 'id' | 'title'>;

/**
 * *Arquivar*, wherever it is offered (the *Ajustes* tab, the actions menu):
 * `request` asks, `confirm` sends one `PATCH { status: 'archived' }` and hands
 * the returned event to `onUpdated` (the shell, or the start screen's list), `cancel` drops the question. The caller
 * renders the `ConfirmDialog` while `target` is set, with `message`.
 */
export function useArchiveEvent(showToast: ShowToast, onUpdated: (event: AdminEvent) => void) {
  const client = useApiClient();
  const dict = useDict();
  const d = dict.admin.events;
  const [target, setTarget] = useState<ArchiveTarget | null>(null);
  const [archiving, setArchiving] = useState(false);

  async function confirm() {
    if (!target || archiving) return;
    const event = target;
    setTarget(null);
    setArchiving(true);
    try {
      onUpdated(await client.adminEvents.update(event.id, { status: 'archived' }));
      showToast(d.settings.archived, 'success');
    } catch {
      // The API's error is a code, never shown raw.
      showToast(d.settings.errorArchive, 'error');
    } finally {
      setArchiving(false);
    }
  }

  return {
    /** The event being asked about, or `null`. */
    target,
    /** The confirmation text for `target`. */
    message: target ? d.actions.archiveMessage(target.title || d.shell.untitled) : '',
    archiving,
    request: setTarget,
    cancel: () => setTarget(null),
    confirm,
  };
}
