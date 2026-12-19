'use client';

import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@web/components/admin/shared/ConfirmDialog';
import type { ShowToast } from '@web/components/admin/shared/Toast';
import { useAdminTask } from '@web/context/admin-task-context';
import { useApiClient } from '@web/context/auth-context';
import { useDict } from '@web/context/dict-context';
import { AdminTasksApiError, type TaskStage } from '@web/lib/admin-tasks-api';
import { StageLabelDialog } from './StageLabelDialog';
import { StageTopicsDialog } from './StageTopicsDialog';

type OpenDialog =
  | { kind: 'create' }
  | { kind: 'rename'; stage: TaskStage }
  | { kind: 'delete'; stage: TaskStage }
  | { kind: 'topics'; stage: TaskStage };

export type StageActions = {
  /** Opens *Nova etapa*. */
  create: () => void;
  /** Opens *Renomear* for a stage. */
  rename: (stage: TaskStage) => void;
  /** Opens *Tópicos da etapa…* for a stage. */
  editTopics: (stage: TaskStage) => void;
  /** Asks before deleting a stage. */
  remove: (stage: TaskStage) => void;
  /** The open dialog, if any; the tab renders it. */
  dialogs: ReactNode;
};

/**
 * The stage writes that go through a dialog: *Nova etapa* (one
 * `POST …/stages` with the typed label — the API appends it), *Renomear* (one
 * `PATCH …/stages/{id}`) and *Excluir* (asks, naming the stage, then one
 * `DELETE`) — and *Tópicos da etapa…*, whose dialog saves each change itself.
 * Each success re-reads the task, so the shell and the other tabs follow.
 */
export function useStageActions(showToast: ShowToast): StageActions {
  const client = useApiClient();
  const { task, refresh } = useAdminTask();
  const dict = useDict();
  const d = dict.admin.tasks.stages;
  const [open, setOpen] = useState<OpenDialog | null>(null);
  const close = () => setOpen(null);

  async function createStage(label: string) {
    if (!task) return;
    await client.adminTasks.createStage(task.id, label);
    await refresh();
    showToast(d.created, 'success');
  }

  async function renameStage(stage: TaskStage, label: string) {
    if (!task) return;
    await client.adminTasks.updateStage(task.id, stage.id, label);
    await refresh();
    showToast(d.renamed, 'success');
  }

  async function deleteStage(stage: TaskStage) {
    close();
    if (!task) return;
    try {
      await client.adminTasks.deleteStage(task.id, stage.id);
      await refresh();
      showToast(d.deleted, 'success');
    } catch (err) {
      const forbidden = err instanceof AdminTasksApiError && err.code === 'STAGE_DELETE_FORBIDDEN';
      showToast(forbidden ? d.errorDeleteForbidden : d.failedDelete, 'error');
    }
  }

  let dialogs: ReactNode = null;
  if (open?.kind === 'create') {
    dialogs = (
      <StageLabelDialog initialLabel={null} onSubmit={createStage} failedMessage={d.failedCreate} onClose={close} />
    );
  } else if (open?.kind === 'rename') {
    const stage = open.stage;
    dialogs = (
      <StageLabelDialog
        key={stage.id}
        initialLabel={stage.label}
        onSubmit={(label) => renameStage(stage, label)}
        failedMessage={d.failedRename}
        onClose={close}
      />
    );
  } else if (open?.kind === 'delete') {
    const stage = open.stage;
    dialogs = (
      <ConfirmDialog message={d.deleteConfirm(stage.label)} onConfirm={() => void deleteStage(stage)} onCancel={close} />
    );
  } else if (open?.kind === 'topics') {
    dialogs = <StageTopicsDialog key={open.stage.id} stage={open.stage} onClose={close} />;
  }

  return {
    create: () => setOpen({ kind: 'create' }),
    rename: (stage) => setOpen({ kind: 'rename', stage }),
    editTopics: (stage) => setOpen({ kind: 'topics', stage }),
    remove: (stage) => setOpen({ kind: 'delete', stage }),
    dialogs,
  };
}
