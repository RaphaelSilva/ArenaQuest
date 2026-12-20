/**
 * The pieces both backoffice menus share, each on its own — none of them
 * needs a topic, a topic context or a topic route to render.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictPt } from '@web/i18n/dict-pt';
import { ConfirmDialog } from '../ConfirmDialog';
import { IdCopySection } from '../IdCopySection';
import { MarkdownField } from '../MarkdownField';
import { NotFoundState } from '../NotFoundState';
import { SaveBar } from '../SaveBar';
import { SettingsSection } from '../SettingsSection';
import { ShowArchivedToggle } from '../ShowArchivedToggle';
import { Toast, useToast } from '../Toast';
import { SHOW_ARCHIVED_KEY, useShowArchived } from '../use-show-archived';

const withDict = (ui: React.ReactNode) => <DictProvider value={dictPt}>{ui}</DictProvider>;

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('ConfirmDialog', () => {
  it('shows the message and reports the choice', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(withDict(<ConfirmDialog message="Arquivar esta tarefa?" onConfirm={onConfirm} onCancel={onCancel} />));

    expect(screen.getByRole('dialog')).toHaveTextContent('Arquivar esta tarefa?');
    await user.click(screen.getByRole('button', { name: dictPt.admin.topics.confirm.cancelButton }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: dictPt.admin.topics.confirm.confirmButton }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('is named by its question, in the build language, not by a fixed English label', () => {
    render(withDict(<ConfirmDialog message="Arquivar esta tarefa?" onConfirm={vi.fn()} onCancel={vi.fn()} />));

    expect(screen.getByRole('dialog', { name: 'Arquivar esta tarefa?' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-label');
  });

  function Opener({ onCancel }: { onCancel?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>excluir</button>
        {open && (
          <ConfirmDialog
            message="Excluir a etapa?"
            onConfirm={() => setOpen(false)}
            onCancel={() => { onCancel?.(); setOpen(false); }}
          />
        )}
      </>
    );
  }

  it('takes the keyboard when it opens — on Cancelar, the safe answer — so Enter cannot reach the control behind it', async () => {
    const user = userEvent.setup();
    render(withDict(<Opener />));

    const opener = screen.getByRole('button', { name: 'excluir' });
    await user.click(opener);

    expect(screen.getByRole('button', { name: dictPt.admin.topics.confirm.cancelButton })).toHaveFocus();
    expect(opener).not.toHaveFocus();
  });

  it('cancels on Escape and hands the keyboard back to the control that opened it', async () => {
    const onCancel = vi.fn();
    const user = userEvent.setup();
    render(withDict(<Opener onCancel={onCancel} />));

    const opener = screen.getByRole('button', { name: 'excluir' });
    await user.click(opener);
    await user.keyboard('{Escape}');

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});

describe('Toast / useToast', () => {
  function Host() {
    const { toast, showToast } = useToast();
    return (
      <>
        <button type="button" onClick={() => showToast('Salvo', 'success')}>mostrar</button>
        <button type="button" onClick={() => showToast('Excluído', 'success')}>outro</button>
        {toast && <Toast toast={toast} />}
      </>
    );
  }

  it('shows the latest message and clears it after four seconds', () => {
    vi.useFakeTimers();
    render(<Host />);

    fireEvent.click(screen.getByRole('button', { name: 'mostrar' }));
    expect(screen.getByRole('status')).toHaveTextContent('Salvo');

    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('gives a second message its own four seconds: the first one\'s timer does not clear it early', () => {
    vi.useFakeTimers();
    render(<Host />);

    fireEvent.click(screen.getByRole('button', { name: 'mostrar' }));
    act(() => { vi.advanceTimersByTime(3000); });
    fireEvent.click(screen.getByRole('button', { name: 'outro' }));
    expect(screen.getByRole('status')).toHaveTextContent('Excluído');

    // Four seconds after the first message: the second is one second old and stays.
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole('status')).toHaveTextContent('Excluído');

    act(() => { vi.advanceTimersByTime(2999); });
    expect(screen.getByRole('status')).toHaveTextContent('Excluído');
    act(() => { vi.advanceTimersByTime(1); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('takes no pointer events, so a tap on what it covers reaches the control underneath', () => {
    render(<Toast toast={{ message: 'Ordem salva', kind: 'success' }} />);

    expect(screen.getByRole('status')).toHaveClass('pointer-events-none');
  });

  it('leaves no timer behind when the screen goes away', () => {
    vi.useFakeTimers();
    const { unmount } = render(<Host />);

    fireEvent.click(screen.getByRole('button', { name: 'mostrar' }));
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SettingsSection', () => {
  it('names the section by its heading and renders the help line and the controls', () => {
    render(
      <SettingsSection headingId="s-h" heading="Status" description="Quem vê a tarefa." descriptionId="s-d">
        <button type="button">Publicar</button>
      </SettingsSection>,
    );

    const section = screen.getByRole('region', { name: 'Status' });
    expect(section).toHaveTextContent('Quem vê a tarefa.');
    expect(document.getElementById('s-d')).toHaveTextContent('Quem vê a tarefa.');
    expect(screen.getByRole('button', { name: 'Publicar' })).toBeInTheDocument();
  });
});

describe('IdCopySection', () => {
  const props = {
    value: 'task-123',
    headingId: 'id-h',
    heading: 'ID da tarefa',
    description: 'Use em integrações.',
    copyLabel: 'Copiar ID',
    copiedLabel: 'ID copiado',
    copyFailedLabel: 'Não foi possível copiar',
    valueTestId: 'task-id-value',
  };

  it('shows the id and confirms the copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText);
    render(<IdCopySection {...props} />);

    expect(screen.getByRole('region', { name: 'ID da tarefa' })).toBeInTheDocument();
    expect(screen.getByTestId('task-id-value')).toHaveTextContent('task-123');
    await user.click(screen.getByRole('button', { name: 'Copiar ID' }));

    expect(writeText).toHaveBeenCalledWith('task-123');
    expect(await screen.findByText('ID copiado')).toBeInTheDocument();
  });

  it('says so when the clipboard refuses', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    render(<IdCopySection {...props} />);

    await user.click(screen.getByRole('button', { name: 'Copiar ID' }));

    expect(await screen.findByText('Não foi possível copiar')).toBeInTheDocument();
  });
});

describe('MarkdownField', () => {
  function Host({ initial = '' }: { initial?: string }) {
    const [value, setValue] = useState(initial);
    return (
      <MarkdownField
        id="md"
        label="Descrição"
        value={value}
        onChange={setValue}
        modeLabel="Modo"
        writeLabel="Escrever"
        previewLabel="Visualizar"
        previewEmpty="Nada para visualizar."
        previewTestId="md-preview"
      />
    );
  }

  it('starts in write mode, hands typed text to the caller and renders it in preview', async () => {
    const user = userEvent.setup();
    render(withDict(<Host />));

    expect(screen.getByRole('button', { name: 'Escrever' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(screen.getByLabelText('Descrição'), '# Kihon');
    await user.click(screen.getByRole('button', { name: 'Visualizar' }));

    expect(screen.getByRole('button', { name: 'Visualizar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Kihon' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Escrever' }));
    expect(screen.getByLabelText('Descrição')).toHaveValue('# Kihon');
  });

  it('says there is nothing to preview for blank text', async () => {
    const user = userEvent.setup();
    render(withDict(<Host initial="   " />));

    await user.click(screen.getByRole('button', { name: 'Visualizar' }));

    expect(screen.getByTestId('md-preview')).toHaveTextContent('Nada para visualizar.');
  });
});

describe('SaveBar', () => {
  const bar = (dirty: boolean, saving = false) => (
    <form>
      <SaveBar dirty={dirty} saving={saving} unsavedLabel="Alterações não salvas" saveLabel="Salvar" />
    </form>
  );

  it('is quiet and disabled while nothing changed', () => {
    render(bar(false));

    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
  });

  it('shows the unsaved indicator and enables the submit button once dirty', () => {
    render(bar(true));

    expect(screen.getByRole('status')).toHaveTextContent('Alterações não salvas');
    const save = screen.getByRole('button', { name: 'Salvar' });
    expect(save).toBeEnabled();
    expect(save).toHaveAttribute('type', 'submit');
  });

  it('is disabled while saving', () => {
    render(bar(true, true));

    expect(screen.getByRole('button', { name: /Salvar/ })).toBeDisabled();
  });
});

describe('NotFoundState', () => {
  const props = { title: 'Tarefa não encontrada', message: 'Ela pode ter sido removida.', backHref: '/admin/tasks', backLabel: 'Voltar' };

  it('shows the not-found copy and the way back', () => {
    render(<NotFoundState {...props} testId="nf" />);

    expect(screen.getByTestId('nf')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tarefa não encontrada' })).toBeInTheDocument();
    expect(screen.getByText('Ela pode ter sido removida.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar' })).toHaveAttribute('href', '/admin/tasks');
  });

  it('replaces the copy with the load failure, keeping the way back', () => {
    render(<NotFoundState {...props} error="Falha ao carregar" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Falha ao carregar');
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar' })).toBeInTheDocument();
  });
});

describe('ShowArchivedToggle', () => {
  function Probe() {
    const [show] = useShowArchived();
    return <output>{show ? 'shown' : 'hidden'}</output>;
  }

  it('is on by default and stores the choice every list reads', async () => {
    const user = userEvent.setup();
    render(withDict(<><ShowArchivedToggle /><Probe /></>));

    const toggle = screen.getByRole('checkbox', { name: dictPt.admin.topics.start.showArchived });
    expect(toggle).toBeChecked();
    expect(screen.getByText('shown')).toBeInTheDocument();

    await user.click(toggle);

    expect(toggle).not.toBeChecked();
    expect(screen.getByText('hidden')).toBeInTheDocument();
    expect(window.localStorage.getItem(SHOW_ARCHIVED_KEY)).toBe('false');
  });

  it('takes another menu\'s wording as a prop', () => {
    render(withDict(<ShowArchivedToggle label="Mostrar arquivadas" />));

    expect(screen.getByRole('checkbox', { name: 'Mostrar arquivadas' })).toBeInTheDocument();
  });
});
