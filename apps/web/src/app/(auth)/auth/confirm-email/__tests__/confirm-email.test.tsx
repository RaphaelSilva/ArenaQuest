import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { ProfileApiError } from '@web/lib/profile-api';

const TOKEN = 'secret-email-change-token';

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), push: vi.fn(), replace: vi.fn() }));
const auth = vi.hoisted(() => ({ isLoading: false, logout: vi.fn<() => Promise<void>>() }));
const confirmEmailChange = vi.hoisted(() => vi.fn<(token: string) => Promise<void>>());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => nav.params,
}));

vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ isLoading: auth.isLoading, logout: auth.logout }),
}));

vi.mock('@web/lib/profile-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@web/lib/profile-api')>();
  return { ...actual, confirmEmailChange };
});

import ConfirmEmailPage from '../page';

const d = dictEn.auth.confirmEmail;

function renderPage(token: string | null = TOKEN) {
  nav.params = new URLSearchParams(token === null ? '' : { token });
  return render(
    <StrictMode>
      <DictProvider value={dictEn}>
        <ConfirmEmailPage />
      </DictProvider>
    </StrictMode>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.isLoading = false;
  auth.logout.mockResolvedValue(undefined);
  confirmEmailChange.mockResolvedValue(undefined);
});

describe('/auth/confirm-email', () => {
  it('confirms the token once, signs out and leads to sign-in', async () => {
    const { container } = renderPage();
    expect(await screen.findByRole('heading', { name: d.successTitle })).toBeInTheDocument();
    // Once, even under StrictMode's double effect: a token is spent by its first use.
    expect(confirmEmailChange).toHaveBeenCalledTimes(1);
    expect(confirmEmailChange).toHaveBeenCalledWith(TOKEN);
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(screen.getByText(d.successMessage)).toBeInTheDocument();
    // The token is never echoed.
    expect(container.innerHTML).not.toContain(TOKEN);

    await userEvent.click(screen.getByRole('button', { name: d.successButton }));
    expect(nav.replace).toHaveBeenCalledWith('/login');
  });

  it('still shows success when the local sign-out fails', async () => {
    auth.logout.mockRejectedValue(new Error('offline'));
    renderPage();
    expect(await screen.findByRole('heading', { name: d.successTitle })).toBeInTheDocument();
  });

  it('waits for the session restore before confirming', async () => {
    auth.isLoading = true;
    const { rerender } = renderPage();
    expect(confirmEmailChange).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: d.pendingTitle })).toBeInTheDocument();

    auth.isLoading = false;
    rerender(
      <StrictMode>
        <DictProvider value={dictEn}>
          <ConfirmEmailPage />
        </DictProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(confirmEmailChange).toHaveBeenCalledTimes(1));
  });

  it('says an invalid or expired link is invalid, offers the way back and keeps the session', async () => {
    confirmEmailChange.mockRejectedValue(new ProfileApiError('InvalidToken', 400, 'Invalid.'));
    renderPage();
    expect(await screen.findByRole('heading', { name: d.errorInvalidTitle })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(d.errorInvalidMessage);
    expect(auth.logout).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: d.retryButton })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: d.backToLogin }));
    expect(nav.push).toHaveBeenCalledWith('/login');
  });

  it('treats a missing token as an invalid link without calling the API', () => {
    renderPage(null);
    expect(screen.getByRole('heading', { name: d.errorInvalidTitle })).toBeInTheDocument();
    expect(confirmEmailChange).not.toHaveBeenCalled();
  });

  it('says the address was taken in the meantime', async () => {
    confirmEmailChange.mockRejectedValue(new ProfileApiError('EmailTaken', 409, 'Taken.'));
    renderPage();
    expect(await screen.findByRole('heading', { name: d.errorTakenTitle })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(d.errorTakenMessage);
  });

  it('says to wait when rate limited', async () => {
    confirmEmailChange.mockRejectedValue(new ProfileApiError('TooManyRequests', 429, 'Slow down.'));
    renderPage();
    expect(await screen.findByRole('heading', { name: d.errorRateLimitedTitle })).toBeInTheDocument();
  });

  it('offers a retry after a network failure, and the retry can succeed', async () => {
    confirmEmailChange.mockRejectedValueOnce(new ProfileApiError('NetworkError', 0, 'Offline.'));
    renderPage();
    expect(await screen.findByRole('heading', { name: d.errorNetworkTitle })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: d.retryButton }));
    expect(await screen.findByRole('heading', { name: d.successTitle })).toBeInTheDocument();
    expect(confirmEmailChange).toHaveBeenCalledTimes(2);
  });
});
