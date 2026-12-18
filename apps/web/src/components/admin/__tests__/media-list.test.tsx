import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
    url: '',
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

const titleField = (id: string) => screen.getByLabelText(list.titleLabel(`${id}_clip.mp4`)) as HTMLInputElement;
const upButton = (id: string) => screen.getByRole('button', { name: list.moveUp(`${id} clip`) });
const downButton = (id: string) => screen.getByRole('button', { name: list.moveDown(`${id} clip`) });
/** The ids of the ready rows, top to bottom. */
const readyOrder = () =>
  screen.getAllByRole('textbox').map((input) => (input as HTMLInputElement).placeholder.replace(' clip', ''));

describe('admin MediaList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminMedia.updateMedia.mockImplementation(async (_topicId: string, id: string, body: { title: string | null }) =>
      media(id, body),
    );
    mockAdminMedia.reorderMedia.mockImplementation(async (_topicId: string, ids: string[]) =>
      ids.map((id, index) => media(id, { sortOrder: index })),
    );
  });

  it('renders the rows in the given order, with a title field on ready rows only', () => {
    renderList([media('c'), media('p', { status: 'pending' }), media('a', { title: 'Opening' })]);

    expect(readyOrder()).toEqual(['c', 'a']);
    expect(titleField('c').value).toBe('');
    expect(titleField('c').placeholder).toBe('c clip');
    expect(titleField('a').value).toBe('Opening');
    expect(screen.queryByLabelText(list.titleLabel('p_clip.mp4'))).toBeNull();
    expect(screen.getByText('p_clip.mp4')).toBeDefined();
  });

  describe('title', () => {
    it('parity #18 (desktop row) — sends one PATCH with the trimmed title on blur', async () => {
      renderList();
      fireEvent.change(titleField('a'), { target: { value: '  Kihon basics  ' } });
      fireEvent.blur(titleField('a'));

      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.titleSaved));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'a', { title: 'Kihon basics' });
      expect(titleField('a').value).toBe('Kihon basics');
    });

    it('saves on Enter', async () => {
      renderList();
      const field = titleField('b');
      field.focus();
      fireEvent.change(field, { target: { value: 'Kata' } });
      fireEvent.keyDown(field, { key: 'Enter' });

      await waitFor(() => expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'b', { title: 'Kata' }));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledTimes(1);
    });

    it('sends null when the title is emptied and falls back to the file-name title', async () => {
      renderList([media('a', { title: 'Opening' })]);
      fireEvent.change(titleField('a'), { target: { value: '   ' } });
      fireEvent.blur(titleField('a'));

      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.titleCleared));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'a', { title: null });
      expect(titleField('a').value).toBe('');
      expect(titleField('a').placeholder).toBe('a clip');
      expect(screen.queryByRole('button', { name: list.titleClear('a_clip.mp4') })).toBeNull();
    });

    it('parity #18 (desktop row) — clears a stored title with the clear button', async () => {
      renderList([media('a', { title: 'Opening' })]);
      fireEvent.click(screen.getByRole('button', { name: list.titleClear('a_clip.mp4') }));

      await waitFor(() => expect(titleField('a').value).toBe(''));
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.updateMedia).toHaveBeenCalledWith('t1', 'a', { title: null });
    });

    it('sends nothing when the trimmed title is unchanged or Escape reverts it', () => {
      renderList([media('a', { title: 'Opening' }), media('b')]);

      fireEvent.change(titleField('a'), { target: { value: ' Opening ' } });
      fireEvent.blur(titleField('a'));
      expect(titleField('a').value).toBe('Opening');

      fireEvent.blur(titleField('b'));

      const field = titleField('b');
      field.focus();
      fireEvent.change(field, { target: { value: 'Draft' } });
      fireEvent.keyDown(field, { key: 'Escape' });
      expect(field.value).toBe('');

      expect(mockAdminMedia.updateMedia).not.toHaveBeenCalled();
    });

    it('reports a failed save and puts the stored title back', async () => {
      mockAdminMedia.updateMedia.mockRejectedValue(new AdminMediaApiError(400, 'BadRequest'));
      renderList([media('a', { title: 'Opening' })]);
      fireEvent.change(titleField('a'), { target: { value: 'Other' } });
      fireEvent.blur(titleField('a'));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.titleSaveFailed));
      expect(titleField('a').value).toBe('Opening');
    });
  });

  describe('reorder', () => {
    it('disables move up on the first ready row and move down on the last', () => {
      renderList();
      expect((upButton('a') as HTMLButtonElement).disabled).toBe(true);
      expect((downButton('a') as HTMLButtonElement).disabled).toBe(false);
      expect((upButton('b') as HTMLButtonElement).disabled).toBe(false);
      expect((downButton('b') as HTMLButtonElement).disabled).toBe(false);
      expect((upButton('c') as HTMLButtonElement).disabled).toBe(false);
      expect((downButton('c') as HTMLButtonElement).disabled).toBe(true);
    });

    it('parity #19 (desktop row) — move down sends one request with every ready id in the new order', async () => {
      renderList();
      fireEvent.click(downButton('a'));

      expect(readyOrder()).toEqual(['b', 'a', 'c']);
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.reorderSaved));
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledWith('t1', ['b', 'a', 'c']);
      expect(readyOrder()).toEqual(['b', 'a', 'c']);
      // The pending row is still listed.
      expect(screen.getByText('p_clip.mp4')).toBeDefined();
    });

    it('move up keeps focus on the moved row, switching button when it reaches the top', async () => {
      renderList();
      upButton('c').focus();
      fireEvent.click(upButton('c'));

      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledWith('t1', ['a', 'c', 'b']);
      await waitFor(() => expect(screen.getByRole('status')).toBeDefined());
      expect(document.activeElement).toBe(upButton('c'));

      fireEvent.click(upButton('c'));
      expect(mockAdminMedia.reorderMedia).toHaveBeenLastCalledWith('t1', ['c', 'a', 'b']);
      await waitFor(() => expect(document.activeElement).toBe(downButton('c')));
    });

    it('parity #19 (desktop row) — drag and drop sends the whole ready order once', async () => {
      renderList();
      const handles = screen.getAllByTitle(list.dragToReorder);
      expect(handles).toHaveLength(3);

      fireEvent.dragStart(handles[2]);
      const target = titleField('a').closest('li') as HTMLLIElement;
      fireEvent.dragOver(target);
      fireEvent.drop(target);

      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(list.reorderSaved));
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.reorderMedia).toHaveBeenCalledWith('t1', ['c', 'a', 'b']);
      expect(readyOrder()).toEqual(['c', 'a', 'b']);
    });

    it('a 400 reloads the list and says why, losing no row', async () => {
      mockAdminMedia.reorderMedia.mockRejectedValue(new AdminMediaApiError(400, 'MediaOrderStale'));
      mockAdminMedia.list.mockResolvedValue([media('a'), media('b'), media('c'), media('n')]);
      renderList();
      fireEvent.click(downButton('a'));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.reorderStale));
      expect(mockAdminMedia.list).toHaveBeenCalledWith('t1');
      expect(readyOrder()).toEqual(['a', 'b', 'c', 'n']);
    });

    it('any other failure restores the previous order and reports it', async () => {
      mockAdminMedia.reorderMedia.mockRejectedValue(new AdminMediaApiError(500, 'HTTP_500'));
      renderList();
      fireEvent.click(downButton('a'));

      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(list.reorderFailed));
      expect(mockAdminMedia.list).not.toHaveBeenCalled();
      expect(readyOrder()).toEqual(['a', 'b', 'c']);
    });
  });

  describe('open and delete', () => {
    it('parity #20 (desktop row) — Baixar / Visualizar opens the file in a new tab', () => {
      renderList([media('a', { url: 'https://media.test/a' }), media('b')]);

      const link = screen.getByTitle(list.downloadView) as HTMLAnchorElement;
      expect(link.getAttribute('href')).toBe('https://media.test/a');
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      // A row with no address offers no link.
      expect(screen.getAllByTitle(list.downloadView)).toHaveLength(1);
    });

    it('parity #22 (desktop row) — Excluir asks for confirmation before deleting', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      mockAdminMedia.delete.mockResolvedValue(undefined);
      const props = renderList();
      const row = titleField('b').closest('li') as HTMLLIElement;
      const deleteButton = within(row).getByTitle(list.delete);

      fireEvent.click(deleteButton);
      expect(confirm).toHaveBeenCalledWith(list.deleteConfirm);
      expect(mockAdminMedia.delete).not.toHaveBeenCalled();

      confirm.mockReturnValue(true);
      fireEvent.click(deleteButton);
      await waitFor(() => expect(props.onMediaDeleted).toHaveBeenCalledTimes(1));
      expect(mockAdminMedia.delete).toHaveBeenCalledTimes(1);
      expect(mockAdminMedia.delete).toHaveBeenCalledWith('t1', 'b');
      confirm.mockRestore();
    });
  });
});
