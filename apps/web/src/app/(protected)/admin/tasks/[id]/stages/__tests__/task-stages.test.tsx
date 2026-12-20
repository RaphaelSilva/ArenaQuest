/**
 * `/admin/tasks/{id}/stages` — the *Etapas* tab: the ordered stage list,
 * *Nova etapa* and *Renomear* through one label dialog, *Mover para cima /
 * baixo* and native drag (one reorder carrying every id), and *Excluir* after
 * a confirmation. "parity #N" is the row of RFC 0030 *Capability parity*.
 */
import type { ReactNode } from 'react';
import { createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n/dict-pt';
import { AdminTasksApiError, type TaskStage } from '@web/lib/admin-tasks-api';

const mocks = vi.hoisted(() => ({
  client: {
    adminTasks: {
      getById: vi.fn(),
      update: vi.fn(),
      archive: vi.fn(),
      createStage: vi.fn(),
      updateStage: vi.fn(),
      deleteStage: vi.fn(),
      reorderStages: vi.fn(),
    },
    adminTopics: { list: vi.fn() },
  },
  pathname: '/admin/tasks/kata/stages',
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => mocks.pathname,
}));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode; [key: string]: unknown }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: false }),
  useHasRole: () => true,
}));
vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => mocks.client };
});

import AdminTaskStagesPage from '../page';
import { renderTaskRoute, task } from '../../__tests__/fixtures';

const d = dictPt.admin.tasks;
const s = d.stages;
const confirmLabels = dictPt.admin.topics.confirm;

const stage = (id: string, label: string, order: number): TaskStage => ({
  id, taskId: 'kata', label, order, createdAt: '2026-01-01T00:00:00Z',
});
const A = stage('a', 'Aquecimento', 0);
const B = stage('b', 'Oi Zuki', 1);
const C = stage('c', 'Envio do vídeo', 2);
/** A draft with three stages: A has one linked topic, B two, C none. */
const three = (stages: TaskStage[] = [A, B, C]) =>
  task({ status: 'draft', stages, stageTopicIds: { a: ['t1'], b: ['t1', 't2'] } });

async function openTab(detail = three()) {
  mocks.client.adminTasks.getById.mockResolvedValue(detail);
  await renderTaskRoute('kata', <AdminTaskStagesPage />);
  return screen.findByTestId('task-stages');
}

const labels = () => screen.getAllByTestId('stage-label').map((el) => el.textContent);
const rowOf = (label: string) => screen.getByText(label).closest('li') as HTMLElement;
const handleOf = (label: string) => within(rowOf(label)).getByTestId('stage-drag-handle');

async function openMenu(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('button', { name: s.rowMenuLabel(label) }));
  return screen.getByRole('menu', { name: s.rowMenuLabel(label) });
}
const choose = async (user: ReturnType<typeof userEvent.setup>, label: string, item: string) =>
  user.click(within(await openMenu(user, label)).getByRole('menuitem', { name: item }));
const menuItems = async (user: ReturnType<typeof userEvent.setup>, label: string) => {
  const items = within(await openMenu(user, label)).getAllByRole('menuitem').map((el) => el.textContent);
  await user.keyboard('{Escape}');
  return items;
};

/** jsdom's drag events carry no pointer position; a browser's do. */
function fireAt(type: 'dragOver' | 'drop', el: HTMLElement, clientY: number) {
  const event = createEvent[type](el);
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(el, event);
}
/** Drags `source` onto the upper (`before`) or lower (`after`) half of `target`. */
function drag(source: string, target: string, edge: 'before' | 'after') {
  const row = rowOf(target);
  row.getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
  const clientY = edge === 'before' ? 105 : 135;
  fireEvent.dragStart(handleOf(source));
  fireAt('dragOver', row, clientY);
  fireAt('drop', row, clientY);
  fireEvent.dragEnd(handleOf(source));
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pathname = '/admin/tasks/kata/stages';
  mocks.client.adminTopics.list.mockResolvedValue([]);
  mocks.client.adminTasks.createStage.mockResolvedValue(stage('n', 'x', 3));
  mocks.client.adminTasks.updateStage.mockResolvedValue(A);
  mocks.client.adminTasks.deleteStage.mockResolvedValue(undefined);
  mocks.client.adminTasks.reorderStages.mockResolvedValue([]);
});

describe('Etapas — the tab', () => {
  it('opens at its own address inside the shell, second in the tab bar and active', async () => {
    await openTab();

    const tabs = screen.getByRole('navigation', { name: d.tabs.navLabel });
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual([
      d.tabs.content, d.tabs.stages, d.tabs.topics, d.tabs.settings,
    ]);
    const link = within(tabs).getByRole('link', { name: d.tabs.stages });
    expect(link).toHaveAttribute('href', '/admin/tasks/kata/stages');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'Kata do mês' })).toBeInTheDocument();
  });

  it('lists the stages in order with position, label and linked-topic count, from the one task read', async () => {
    // The API's array order is not trusted: `order` decides.
    const tab = await openTab(three([C, A, B]));

    expect(labels()).toEqual(['Aquecimento', 'Oi Zuki', 'Envio do vídeo']);
    expect(within(rowOf('Aquecimento')).getByLabelText(s.position(1))).toHaveTextContent('1');
    expect(within(rowOf('Envio do vídeo')).getByLabelText(s.position(3))).toHaveTextContent('3');
    expect(screen.getAllByTestId('stage-topic-count').map((el) => el.textContent)).toEqual([
      s.topicCount(1), s.topicCount(2), s.topicCount(0),
    ]);
    expect(within(tab).getByRole('heading', { name: s.heading(3) })).toBeInTheDocument();
    expect(screen.getByTestId('stages-save-note')).toHaveTextContent(s.savedAtOnce);
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state with Nova etapa for a task with no stage', async () => {
    const tab = await openTab(task({ status: 'draft' }));

    expect(screen.getByTestId('stages-empty')).toHaveTextContent(s.emptyTab);
    expect(screen.queryByRole('list', { name: s.listLabel })).not.toBeInTheDocument();
    expect(within(tab).getByRole('button', { name: s.newStage })).toBeInTheDocument();
    expect(screen.getByTestId('stages-save-note')).toHaveTextContent(s.savedAtOnce);
  });
});

describe('Etapas — the label dialog', () => {
  it('parity #7 — Nova etapa sends one create with the typed label, trimmed, and the stage appears last', async () => {
    const user = userEvent.setup();
    await openTab();

    await user.click(screen.getByRole('button', { name: s.newStage }));
    const dialog = screen.getByRole('dialog', { name: s.newHeading });
    const input = within(dialog).getByLabelText(s.labelField);
    expect(input).toHaveValue('');
    expect(mocks.client.adminTasks.createStage).not.toHaveBeenCalled();

    mocks.client.adminTasks.getById.mockResolvedValue(three([A, B, C, stage('n', 'Alongamento', 3)]));
    await user.type(input, '  Alongamento {Enter}');

    await waitFor(() => expect(labels()).toEqual(['Aquecimento', 'Oi Zuki', 'Envio do vídeo', 'Alongamento']));
    expect(mocks.client.adminTasks.createStage).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.createStage).toHaveBeenCalledWith('kata', 'Alongamento');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText(s.created)).toBeInTheDocument();
  });

  it('refuses an empty label before any request, on create and on rename', async () => {
    const user = userEvent.setup();
    await openTab();

    await user.click(screen.getByRole('button', { name: s.newStage }));
    let dialog = screen.getByRole('dialog', { name: s.newHeading });
    await user.type(within(dialog).getByLabelText(s.labelField), '   ');
    await user.click(within(dialog).getByRole('button', { name: s.createSubmit }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(s.labelRequired);
    await user.click(within(dialog).getByRole('button', { name: s.cancel }));

    await choose(user, 'Oi Zuki', s.rename);
    dialog = screen.getByRole('dialog', { name: s.renameHeading });
    await user.clear(within(dialog).getByLabelText(s.labelField));
    await user.click(within(dialog).getByRole('button', { name: s.renameSubmit }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(s.labelRequired);

    expect(mocks.client.adminTasks.createStage).not.toHaveBeenCalled();
    expect(mocks.client.adminTasks.updateStage).not.toHaveBeenCalled();
  });

  it('parity #8 — Renomear sends one update with the trimmed label', async () => {
    const user = userEvent.setup();
    await openTab();

    await choose(user, 'Oi Zuki', s.rename);
    const dialog = screen.getByRole('dialog', { name: s.renameHeading });
    const input = within(dialog).getByLabelText(s.labelField);
    expect(input).toHaveValue('Oi Zuki');
    await user.clear(input);
    mocks.client.adminTasks.getById.mockResolvedValue(three([A, stage('b', 'Gyaku Zuki', 1), C]));
    await user.type(input, '  Gyaku Zuki  {Enter}');

    await waitFor(() => expect(labels()).toEqual(['Aquecimento', 'Gyaku Zuki', 'Envio do vídeo']));
    expect(mocks.client.adminTasks.updateStage).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.updateStage).toHaveBeenCalledWith('kata', 'b', 'Gyaku Zuki');
    expect(await screen.findByText(s.renamed)).toBeInTheDocument();
  });

  it('closes on an unchanged label and on Escape without a request', async () => {
    const user = userEvent.setup();
    await openTab();

    await choose(user, 'Oi Zuki', s.rename);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: s.renameSubmit }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await choose(user, 'Oi Zuki', s.rename);
    await user.type(within(screen.getByRole('dialog')).getByLabelText(s.labelField), ' novo{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.updateStage).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with a message when the create fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.createStage.mockRejectedValue(new AdminTasksApiError('CREATE_STAGE_FAILED', 500));
    await openTab();

    await user.click(screen.getByRole('button', { name: s.newStage }));
    const dialog = screen.getByRole('dialog', { name: s.newHeading });
    await user.type(within(dialog).getByLabelText(s.labelField), 'Alongamento{Enter}');

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(s.failedCreate);
    expect(labels()).toHaveLength(3);
  });
});

describe('Etapas — reorder', () => {
  it('parity #9 — Mover para baixo on the first of three sends one reorder with all three ids in the new order', async () => {
    const user = userEvent.setup();
    await openTab();

    mocks.client.adminTasks.getById.mockResolvedValue(three([stage('b', 'Oi Zuki', 0), stage('a', 'Aquecimento', 1), C]));
    await choose(user, 'Aquecimento', s.moveDown);

    await waitFor(() => expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledWith('kata', ['b', 'a', 'c']);
    expect(await screen.findByText(s.orderSaved)).toBeInTheDocument();
    expect(labels()).toEqual(['Oi Zuki', 'Aquecimento', 'Envio do vídeo']);
    // The keyboard can keep going from the moved row's menu.
    await waitFor(() => expect(screen.getByRole('button', { name: s.rowMenuLabel('Aquecimento') })).toHaveFocus());
  });

  it('parity #9 — moves up with the keyboard alone', async () => {
    const user = userEvent.setup();
    await openTab();

    screen.getByRole('button', { name: s.rowMenuLabel('Envio do vídeo') }).focus();
    await user.keyboard('{Enter}{ArrowDown}{Enter}');

    await waitFor(() => expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledWith('kata', ['a', 'c', 'b']));
  });

  it('parity #9 — offers no Mover para cima on the first stage and no Mover para baixo on the last', async () => {
    const user = userEvent.setup();
    await openTab();

    expect(await menuItems(user, 'Aquecimento')).toEqual([s.rename, s.moveDown, s.stageTopics, s.deleteButton]);
    expect(await menuItems(user, 'Oi Zuki')).toEqual([s.rename, s.moveUp, s.moveDown, s.stageTopics, s.deleteButton]);
    expect(await menuItems(user, 'Envio do vídeo')).toEqual([s.rename, s.moveUp, s.stageTopics, s.deleteButton]);
  });

  it('offers a lone stage neither move, and no drag handle', async () => {
    const user = userEvent.setup();
    await openTab(three([A]));

    expect(await menuItems(user, 'Aquecimento')).toEqual([s.rename, s.stageTopics, s.deleteButton]);
    expect(screen.queryByTestId('stage-drag-handle')).not.toBeInTheDocument();
  });

  it('parity #9 — dragging a stage to a new place sends the same single reorder request', async () => {
    await openTab();
    expect(handleOf('Aquecimento')).toHaveAttribute('draggable', 'true');

    drag('Aquecimento', 'Envio do vídeo', 'after');

    await waitFor(() => expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledTimes(1));
    expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledWith('kata', ['b', 'c', 'a']);
    expect(rowOf('Envio do vídeo')).not.toHaveAttribute('data-drop-edge');
  });

  it('drops above a row at that row\'s place, and sends nothing for a drop that changes nothing', async () => {
    await openTab();

    drag('Oi Zuki', 'Envio do vídeo', 'before');
    drag('Oi Zuki', 'Aquecimento', 'after');
    drag('Oi Zuki', 'Oi Zuki', 'after');
    expect(mocks.client.adminTasks.reorderStages).not.toHaveBeenCalled();

    drag('Envio do vídeo', 'Aquecimento', 'before');
    await waitFor(() => expect(mocks.client.adminTasks.reorderStages).toHaveBeenCalledWith('kata', ['c', 'a', 'b']));
  });

  it('shows the new order at once, and on a failed reorder restores the server order and says why', async () => {
    const user = userEvent.setup();
    let fail!: (err: unknown) => void;
    mocks.client.adminTasks.reorderStages.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    await openTab();

    await choose(user, 'Aquecimento', s.moveDown);
    await waitFor(() => expect(labels()).toEqual(['Oi Zuki', 'Aquecimento', 'Envio do vídeo']));

    fail(new AdminTasksApiError('REORDER_FAILED', 500));

    expect(await screen.findByText(s.reorderFailed)).toBeInTheDocument();
    expect(labels()).toEqual(['Aquecimento', 'Oi Zuki', 'Envio do vídeo']);
    // The list was re-read from the server.
    expect(mocks.client.adminTasks.getById).toHaveBeenCalledTimes(2);
  });

  it('names a stage list that changed underneath the reorder', async () => {
    mocks.client.adminTasks.reorderStages.mockRejectedValue(new AdminTasksApiError('STAGE_SET_MISMATCH', 409));
    await openTab();

    drag('Aquecimento', 'Oi Zuki', 'after');

    expect(await screen.findByText(s.errorSetMismatch)).toBeInTheDocument();
    expect(labels()).toEqual(['Aquecimento', 'Oi Zuki', 'Envio do vídeo']);
  });
});

describe('Etapas — delete', () => {
  it('parity #10 — Excluir names the stage, sends nothing until confirmed, then one delete', async () => {
    const user = userEvent.setup();
    await openTab();

    await choose(user, 'Oi Zuki', s.deleteButton);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(s.deleteConfirm('Oi Zuki'))).toBeInTheDocument();
    expect(mocks.client.adminTasks.deleteStage).not.toHaveBeenCalled();

    mocks.client.adminTasks.getById.mockResolvedValue(three([A, C]));
    await user.click(within(dialog).getByRole('button', { name: confirmLabels.confirmButton }));

    await waitFor(() => expect(labels()).toEqual(['Aquecimento', 'Envio do vídeo']));
    expect(mocks.client.adminTasks.deleteStage).toHaveBeenCalledTimes(1);
    expect(mocks.client.adminTasks.deleteStage).toHaveBeenCalledWith('kata', 'b');
    expect(await screen.findByText(s.deleted)).toBeInTheDocument();
  });

  it('sends nothing when the question is declined', async () => {
    const user = userEvent.setup();
    await openTab();

    await choose(user, 'Oi Zuki', s.deleteButton);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmLabels.cancelButton }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mocks.client.adminTasks.deleteStage).not.toHaveBeenCalled();
  });

  it('keeps the stage and says why when the delete fails', async () => {
    const user = userEvent.setup();
    mocks.client.adminTasks.deleteStage.mockRejectedValue(new AdminTasksApiError('DELETE_STAGE_FAILED', 500));
    await openTab();

    await choose(user, 'Oi Zuki', s.deleteButton);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: confirmLabels.confirmButton }));

    expect(await screen.findByText(s.failedDelete)).toBeInTheDocument();
    expect(labels()).toHaveLength(3);
  });

  it('turns Excluir off on a published task, as the API refuses it, and says so', async () => {
    const user = userEvent.setup();
    await openTab({ ...three(), status: 'published' });

    const menu = await openMenu(user, 'Oi Zuki');
    expect(within(menu).getByRole('menuitem', { name: s.deleteButton })).toBeDisabled();
    expect(screen.getByTestId('stages-save-note')).toHaveTextContent(s.errorDeleteForbidden);
  });
});
