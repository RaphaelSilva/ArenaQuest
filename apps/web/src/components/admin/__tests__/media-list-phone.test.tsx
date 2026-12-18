/**
 * The admin `MediaList` under 640 px: one actions button per row opening a
 * sheet, plus the *Reordenar* toggle. Each sheet action must issue the request
 * the desktop control issues — `media-list.test.tsx` covers the desktop row.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dictPt } from '@web/i18n';
import { DictProvider } from '@web/context/dict-context';
import { AdminMediaApiError, type Media } from '@web/lib/admin-media-api';

const mockAdminMedia = vi.hoisted(() => ({
  list: vi.fn(),
  updateMedia: vi.fn(),
  reorderMedia: vi.fn(),
  move: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => ({ adminMedia: mockAdminMedia }) };
});

import { MediaList } from '../MediaList';

const list = dictPt.admin.topics.media.list;

function media(id: string, extra: Partial<Media> = {}): Media {
  return {
    id,
    topicNodeId: 't1',
    url: `https://media.test/${id}`,
    type: 'video/mp4',
    storageKey: `topics/t1/${id}`,
    sizeBytes: 1024,
    originalName: `${id}_clip.mp4`,
    uploadedById: 'u1',
    status: 'ready',
    title: null,
    sortOrder: 0,
    durationSeconds: null,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...extra,
  };
}

/** Three ready rows with a pending one in between: the pending row is never part of a reorder. */
const rows = () => [media('a'), media('b'), media('p', { status: 'pending' }), media('c')];

/** Answers the list's `(min-width: 640px)` query. */
function stubViewport(wide: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: wide,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function renderList(items: Media[] = rows()) {
  const props = {
    topicId: 't1',
    media: items,
    topics: [],
    onMediaDeleted: vi.fn(),
    onMediaMoved: vi.fn(),
  };
  render(
    <DictProvider value={dictPt}>
      <MediaList {...props} />
    </DictProvider>,
  );
  return props;
}

const actionsButton = (name: string) => screen.getByRole('button', { name: list.actionsLabel(name) });
const openSheet = (name: string) => {
  fireEvent.click(actionsButton(name));
  return screen.getByRole('menu', { name: list.actionsLabel(name) });
};
const choose = (name: string, action: string) =>
  fireEvent.click(within(openSheet(name)).getByRole('menuitem', { name: action }));
/** The titles shown by the rows, top to bottom. */
const shownTitles = () => screen.getAllByTestId('media-phone-title').map((el) => el.textContent);
const reorderToggle = () => screen.getByRole('button', { name: list.reorderToggle });
const upButton = (name: string) => screen.getByRole('button', { name: list.moveUp(name) }) as HTMLButtonElement;
const downButton = (name: string) => screen.getByRole('button', { name: list.moveDown(name) }) as HTMLButtonElement;

describe('admin MediaList at phone width', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubViewport(false);
    mockAdminMedia.updateMedia.mockImplementation(async (_topicId: string, id: string, body: { title: string | null }) =>
      media(id, body),
    );
    mockAdminMedia.reorderMedia.mockImplementation(async (_topicId: string, ids: string[]) =>
      ids.map((id, index) => media(id, { sortOrder: index })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows the title, the file and one 44 px actions button per row — none of the desktop controls', () => {
    renderList([media('a', { title: 'Opening' }), media('b')]);

    expect(shownTitles()).toEqual(['Opening', 'b clip']);
    expect(screen.getByText('a_clip.mp4')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTitle(list.dragToReorder)).toBeNull();
    expect(screen.queryByRole('button', { name: list.moveUp('Opening') })).toBeNull();
    expect(screen.queryByTitle(list.delete)).toBeNull();

    const row = screen.getAllByTestId('media-phone-row')[0];
    const buttons = within(row).getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toBe(actionsButton('Opening'));
    expect(buttons[0].className).toContain('h-11 w-11');
  });

  it('lists the six actions in the sheet and closes it on Escape and on an outside tap', () => {
    renderList();

    const sheet = openSheet('b clip');
    const items = within(sheet).getAllByRole('menuitem');
    expect(items.map((el) => el.textContent)).toEqual([
      list.rename,
      list.sheetMoveUp,
      list.sheetMoveDown,
      list.moveToTopic,
      list.openFile,
      list.delete,
    ]);
    for (const item of items) expect(item.className).toContain('min-h-11');

    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    openSheet('b clip');
    fireEvent.click(screen.getByTestId('action-menu-backdrop'));
    expect(screen.queryByRole('menu')).toBeNull();

    openSheet('b clip');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers a row that is not ready only open and delete', () => {
    renderList();

    const sheet = openSheet('p_clip.mp4');
    expect(within(sheet).getAllByRole('menuitem').map((el) => el.textContent)).toEqual([list.openFile, list.delete]);
  });

  describe('Renomear', () => {
    it('parity #18 (phone sheet) — edits the title in place and sends one PATCH with the trimmed title', async () => {
      renderList();
      choose('a clip', list.rename);

      const field = screen.getByLabelText(list.titleLabel('a_clip.mp4')) as HTMLInputElement;
      expect(field).toHaveFocus();
      expect(field.className).toContain('h-11');
      fireEvent.change(field, { target: { value: '  Kihon basics  ' } });
      fireEvent.keyDown(field, { key: 'Enter' });

      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.titleSaved));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'a', { title: 'Kihon basics' });
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(shownTitles()).toEqual(['Kihon basics', 'b clip', 'p_clip.mp4', 'c clip']);
    });

    it('parity #18 (phone sheet) — sends null when saved empty and falls back to the file-name title', async () => {
      renderList([media('a', { title: 'Opening' })]);
      choose('Opening', list.rename);

      const field = screen.getByLabelText(list.titleLabel('a_clip.mp4')) as HTMLInputElement;
      expect(field.value).toBe('Opening');
      fireEvent.change(field, { target: { value: '   ' } });
      fireEvent.blur(field);

      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.titleCleared));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'a', { title: null });
      expect(shownTitles()).toEqual(['a clip']);
    });

    it('sends nothing when the title is unchanged or Escape cancels', async () => {
      renderList([media('a', { title: 'Opening' })]);

      choose('Opening', list.rename);
      fireEvent.blur(screen.getByRole('textbox'));
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());

      choose('Opening', list.rename);
      const field = screen.getByRole('textbox');
      fireEvent.change(field, { target: { value: 'Draft' } });
      fireEvent.keyDown(field, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());

      expect(mockAdminMedia.updateMedia).not.toHaveBeenCalled();
      expect(shownTitles()).toEqual(['Opening']);
    });

    it('reports a failed save and keeps the stored title', async () => {
      mockAdminMedia.updateMedia.mockRejectedValue(new AdminMediaApiError(400, 'BadRequest'));
      renderList([media('a', { title: 'Opening' })]);
      choose('Opening', list.rename);
      const field = screen.getByRole('textbox');
      fireEvent.change(field, { target: { value: 'Other' } });
      fireEvent.blur(field);

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.titleSaveFailed));
      expect(shownTitles()).toEqual(['Opening']);
    });
  });

  describe('move up and down from the sheet', () => {
    it('cannot move the first row up or the last row down', () => {
      renderList();

      let sheet = openSheet('a clip');
      expect(within(sheet).getByRole('menuitem', { name: list.sheetMoveUp })).toBeDisabled();
      expect(within(sheet).getByRole('menuitem', { name: list.sheetMoveDown })).toBeEnabled();
      fireEvent.keyDown(sheet, { key: 'Escape' });

      sheet = openSheet('c clip');
      expect(within(sheet).getByRole('menuitem', { name: list.sheetMoveUp })).toBeEnabled();
      expect(within(sheet).getByRole('menuitem', { name: list.sheetMoveDown })).toBeDisabled();
    });

    it('parity #19 (phone sheet) — each sends one reorder request with every ready id in the new order', async () => {
      renderList();

      choose('a clip', list.sheetMoveDown);
      expect(shownTitles()).toEqual(['b clip', 'a clip', 'p_clip.mp4', 'c clip']);
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.reorderSaved));
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledWith('t1', ['b', 'a', 'c']);

      choose('c clip', list.sheetMoveUp);
      await waitFor(() => expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(2));
      expect(mockAdminMedia.reorderMedia).toHaveBeenLastCalledWith('t1', ['b', 'c', 'a']);
      await waitFor(() => expect(shownTitles()).toEqual(['b clip', 'c clip', 'p_clip.mp4', 'a clip']));
    });

    it('a refused reorder reloads the list and shows the stale-list message', async () => {
      mockAdminMedia.reorderMedia.mockRejectedValue(new AdminMediaApiError(400, 'MediaOrderStale'));
      mockAdminMedia.list.mockResolvedValue([media('a'), media('b'), media('c'), media('n')]);
      renderList();
      choose('a clip', list.sheetMoveDown);

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.reorderStale));
      expect(mockAdminMedia.list).toHaveBeenCalledWith('t1');
      expect(shownTitles()).toEqual(['a clip', 'b clip', 'c clip', 'n clip']);
    });

    it('any other failure restores the previous order and reports it', async () => {
      mockAdminMedia.reorderMedia.mockRejectedValue(new AdminMediaApiError(500, 'HTTP_500'));
      renderList();
      choose('a clip', list.sheetMoveDown);

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.reorderFailed));
      expect(mockAdminMedia.list).not.toHaveBeenCalled();
      expect(shownTitles()).toEqual(['a clip', 'b clip', 'p_clip.mp4', 'c clip']);
    });
  });

  describe('Reordenar', () => {
    it('shows 44 px up and down controls on every ready row and hides them when turned off', () => {
      renderList();
      expect(reorderToggle()).toHaveAttribute('aria-pressed', 'false');
      expect(reorderToggle().className).toContain('min-h-11');
      expect(screen.queryByRole('button', { name: list.moveUp('a clip') })).toBeNull();

      fireEvent.click(reorderToggle());
      expect(reorderToggle()).toHaveAttribute('aria-pressed', 'true');
      for (const name of ['a clip', 'b clip', 'c clip']) {
        expect(upButton(name).className).toContain('h-11 w-11');
        expect(downButton(name).className).toContain('h-11 w-11');
        // One set of controls: the sheet, which also moves, steps aside.
        expect(screen.queryByRole('button', { name: list.actionsLabel(name) })).toBeNull();
      }
      expect(upButton('a clip').disabled).toBe(true);
      expect(downButton('c clip').disabled).toBe(true);
      // A row that is not ready takes no part in reordering and keeps its sheet.
      expect(actionsButton('p_clip.mp4')).toBeInTheDocument();

      fireEvent.click(reorderToggle());
      expect(screen.queryByRole('button', { name: list.moveUp('b clip') })).toBeNull();
      expect(actionsButton('b clip')).toBeInTheDocument();
    });

    it('parity #19 (phone Reordenar mode) — several moves in a row leave the list in the order shown', async () => {
      renderList();
      fireEvent.click(reorderToggle());

      fireEvent.click(upButton('c clip'));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.reorderSaved));
      fireEvent.click(upButton('c clip'));
      await waitFor(() => expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.reorderSaved));
      fireEvent.click(downButton('a clip'));
      await waitFor(() => expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(3));

      expect(mockAdminMedia.reorderMedia.mock.calls.map((call) => call[1])).toEqual([
        ['a', 'c', 'b'],
        ['c', 'a', 'b'],
        ['c', 'b', 'a'],
      ]);
      await waitFor(() => expect(shownTitles()).toEqual(['c clip', 'b clip', 'p_clip.mp4', 'a clip']));
    });

    it('a refused reorder reloads the list and shows the stale-list message', async () => {
      mockAdminMedia.reorderMedia.mockRejectedValue(new AdminMediaApiError(400, 'MediaOrderStale'));
      mockAdminMedia.list.mockResolvedValue([media('b'), media('a'), media('c')]);
      renderList();
      fireEvent.click(reorderToggle());
      fireEvent.click(downButton('b clip'));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.reorderStale));
      expect(mockAdminMedia.list).toHaveBeenCalledWith('t1');
      expect(shownTitles()).toEqual(['b clip', 'a clip', 'c clip']);
    });

    it('is not offered when there is nothing to sort', () => {
      renderList([media('a'), media('p', { status: 'pending' })]);
      expect(screen.queryByRole('button', { name: list.reorderToggle })).toBeNull();
    });
  });

  it('parity #21 (phone sheet) — Mover para outro tópico… opens the existing move dialog', () => {
    renderList();
    choose('b clip', list.moveToTopic);

    expect(screen.getByText(dictPt.admin.topics.media.move.heading)).toBeInTheDocument();
    expect(screen.getByText(dictPt.admin.topics.media.move.itemLabel('b_clip.mp4'))).toBeInTheDocument();
  });

  it('parity #20 (phone sheet) — Abrir arquivo opens the file in a new tab', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    renderList();
    choose('b clip', list.openFile);

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('https://media.test/b', '_blank', 'noopener,noreferrer');
  });

  it('parity #22 (phone sheet) — Excluir asks for confirmation before deleting', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    mockAdminMedia.delete.mockResolvedValue(undefined);
    const props = renderList();

    choose('b clip', list.delete);
    expect(confirm).toHaveBeenCalledWith(list.deleteConfirm);
    expect(mockAdminMedia.delete).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    choose('b clip', list.delete);
    await waitFor(() => expect(props.onMediaDeleted).toHaveBeenCalledTimes(1));
    expect(mockAdminMedia.delete).toHaveBeenCalledTimes(1);
    expect(mockAdminMedia.delete).toHaveBeenCalledWith('t1', 'b');
  });

  it('from 640 px up mounts the desktop row and none of the phone controls', () => {
    stubViewport(true);
    renderList();

    expect(screen.getAllByRole('textbox')).toHaveLength(3);
    expect(screen.getAllByTitle(list.dragToReorder)).toHaveLength(3);
    expect(screen.queryByTestId('media-phone-row')).toBeNull();
    expect(screen.queryByRole('button', { name: list.reorderToggle })).toBeNull();
    expect(screen.queryByRole('button', { name: list.actionsLabel('a clip') })).toBeNull();
  });
});
