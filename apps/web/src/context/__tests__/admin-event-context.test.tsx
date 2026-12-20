import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { AdminEvent } from '@web/lib/admin-events-api';

const client = vi.hoisted(() => ({ adminEvents: { findById: vi.fn() } }));

vi.mock('@web/context/auth-context', async () => {
  const actual = await vi.importActual('@web/context/auth-context');
  return { ...actual, useApiClient: () => client };
});

import { AdminEventProvider, useAdminEvent } from '../admin-event-context';

const EVENT = { id: 'e1', title: 'Seminar' } as AdminEvent;

function Probe() {
  const latest = useAdminEvent();
  const state = latest.loading ? 'loading' : latest.error || (latest.event ? 'ready' : 'not-found');
  return (
    <div>
      <button type="button" onClick={() => void latest.refresh()}>refresh</button>
      <button type="button" onClick={() => latest.replace({ ...EVENT, title: 'Renamed' })}>replace</button>
      <span data-testid="state">{state}</span>
      <span data-testid="event">{latest.event?.title ?? 'none'}</span>
    </div>
  );
}

const tree = (eventId: string) => (
  <DictProvider value={dictEn}>
    <AdminEventProvider eventId={eventId}>
      <Probe />
    </AdminEventProvider>
  </DictProvider>
);

describe('AdminEventProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.adminEvents.findById.mockResolvedValue(EVENT);
  });

  it('looks the event up once per mount, however often it re-renders', async () => {
    const view = render(tree('e1'));
    expect(screen.getByTestId('state')).toHaveTextContent('loading');
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    view.rerender(tree('e1'));
    expect(client.adminEvents.findById).toHaveBeenCalledTimes(1);
    expect(client.adminEvents.findById).toHaveBeenCalledWith('e1');
  });

  it('replace() serves the written event without another lookup', async () => {
    render(tree('e1'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByRole('button', { name: 'replace' }));
    expect(screen.getByTestId('event')).toHaveTextContent('Renamed');
    expect(client.adminEvents.findById).toHaveBeenCalledTimes(1);
  });

  it('refresh() looks up again', async () => {
    render(tree('e1'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('ready'));
    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(client.adminEvents.findById).toHaveBeenCalledTimes(2));
  });

  it('reports an id that matches no event as not found, not as an error', async () => {
    client.adminEvents.findById.mockResolvedValue(null);
    render(tree('nope'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('not-found'));
  });

  it('reports a failed load with the dictionary message', async () => {
    client.adminEvents.findById.mockRejectedValue(new Error('boom'));
    render(tree('e1'));
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent(dictEn.admin.events.list.errorLoading),
    );
  });
});
