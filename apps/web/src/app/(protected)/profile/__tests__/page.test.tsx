import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { Profile } from '@web/lib/profile-api';
import type { ProfileStatus } from '@web/context/profile-context';

let profile: Profile | null = null;
let status: ProfileStatus = 'loading';
const refresh = vi.fn(async () => {});
const setProfile = vi.fn();

vi.mock('@web/context/profile-context', () => ({
  useProfile: () => ({ profile, status, refresh, setProfile }),
}));

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({ profile: { updateProfile: vi.fn() }, account: { changePassword: vi.fn() } }),
}));

import ProfilePage from '../page';

const copy = dictEn.profile;

const marina: Profile = {
  id: 'u1',
  name: 'Marina Tavares',
  email: 'marina@example.com',
  phone: null,
  phoneWhatsapp: false,
  phoneTelegram: false,
  bio: '',
  avatarUrl: null,
  hasPassword: true,
  pendingEmail: null,
};

function renderPage() {
  return render(
    <DictProvider value={dictEn}>
      <ProfilePage />
    </DictProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  profile = null;
  status = 'loading';
});

describe('ProfilePage', () => {
  it('has a single h1 and its subtitle in every state', () => {
    renderPage();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(copy.title);
    expect(screen.getByText(copy.subtitle)).toBeInTheDocument();
  });

  it('shows a loading state, and no form, until the profile arrives', () => {
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent(copy.loading);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('offers a retry when the profile could not be loaded', async () => {
    const user = userEvent.setup();
    status = 'error';
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent(copy.loadError);

    await user.click(screen.getByRole('button', { name: dictEn.common.retry }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('renders the form first, then Billing, then Password', () => {
    profile = marina;
    status = 'ready';
    renderPage();

    expect(screen.getByRole('form', { name: copy.title })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      copy.personal.title,
      copy.about.title,
      dictEn.settings.billingLink.title,
      copy.password.title,
    ]);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('shows the Google-only explanation for an account without a password', () => {
    profile = { ...marina, hasPassword: false };
    status = 'ready';
    renderPage();
    expect(screen.getByText(copy.password.googleOnly)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: copy.password.open })).not.toBeInTheDocument();
  });
});
