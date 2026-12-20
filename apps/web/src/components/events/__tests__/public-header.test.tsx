/**
 * The public header for a signed-in visitor.
 *
 * Regression: `<Nav/>` reads `useProfile()`, which throws outside a
 * `ProfileProvider`. The `(public)` layout did not mount one, so `/events`
 * crashed with Next's "Application error" for every signed-in visitor once the
 * session resolved on the client. This renders the real profile context (no
 * mock) to pin that the header provides it.
 */

import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';

let user: { id: string } | null = null;

vi.mock('next/navigation', () => ({
  usePathname: () => '/events',
}));

vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ user, logout: vi.fn() }),
  useHasRole: () => false,
}));

const getProfile = vi.fn(async () => ({
  id: 'u1',
  name: 'Marina Tavares',
  email: 'marina@example.com',
  avatarUrl: null,
}));

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ profile: { getProfile } }),
}));

vi.mock('@web/components/layout/theme-toggle', () => ({
  ThemeToggle: () => null,
}));

import { PublicHeader } from '../PublicHeader';

function renderHeader() {
  return render(
    <DictProvider value={dictEn}>
      <PublicHeader />
    </DictProvider>,
  );
}

describe('PublicHeader', () => {
  it('renders the minimal bar for an anonymous visitor', () => {
    user = null;
    renderHeader();
    expect(screen.getByRole('link', { name: dictEn.events.header.signIn })).toBeTruthy();
  });

  it('renders the product nav for a signed-in visitor without throwing', async () => {
    user = { id: 'u1' };
    renderHeader();
    await waitFor(() => expect(getProfile).toHaveBeenCalled());
    expect(await screen.findByText('Marina')).toBeTruthy();
  });
});
