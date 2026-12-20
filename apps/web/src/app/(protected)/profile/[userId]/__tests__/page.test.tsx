import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import { ProfileApiError, type Profile, type UserProfileView } from '@web/lib/profile-api';

const OWN_ID = 'a1b2c3d4-0000-4000-8000-000000000001';
const OTHER_ID = 'a1b2c3d4-0000-4000-8000-000000000002';

let routeUserId = OTHER_ID;
const getUserProfile = vi.fn<(id: string) => Promise<UserProfileView>>();

const own: Profile = {
  id: OWN_ID,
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

vi.mock('next/navigation', () => ({
  useParams: () => ({ userId: routeUserId }),
}));

vi.mock('@web/hooks/use-auth', () => ({
  useCurrentUser: () => ({ id: OWN_ID, name: 'Marina Tavares' }),
}));

vi.mock('@web/context/profile-context', () => ({
  useProfile: () => ({ profile: own, status: 'ready', refresh: vi.fn(), setProfile: vi.fn() }),
}));

vi.mock('@web/context/auth-context', () => ({
  useApiClient: () => ({
    profile: { getUserProfile, updateProfile: vi.fn() },
    account: { changePassword: vi.fn() },
  }),
}));

import UserProfilePage from '../page';

const copy = dictEn.profile;

const ana: UserProfileView = { id: OTHER_ID, name: 'Ana Souza', bio: 'Teaches **kids**.', avatarUrl: null, contact: null };

function renderPage() {
  return render(
    <DictProvider value={dictEn}>
      <UserProfilePage />
    </DictProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  routeUserId = OTHER_ID;
});

describe('UserProfilePage', () => {
  it('renders the editor of /profile for the caller\'s own id, and asks the API for nothing', () => {
    routeUserId = OWN_ID;
    renderPage();

    expect(screen.getByRole('form', { name: copy.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(copy.title);
    expect(screen.getByRole('button', { name: dictEn.common.saveChanges })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: dictEn.settings.billingLink.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: copy.password.title })).toBeInTheDocument();
    expect(getUserProfile).not.toHaveBeenCalled();
  });

  it('shows a loading state until the other profile arrives', () => {
    getUserProfile.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent(copy.view.loading);
    expect(getUserProfile).toHaveBeenCalledWith(OTHER_ID);
  });

  it('renders the read-only view of someone else for a student: no contact, no control', async () => {
    getUserProfile.mockResolvedValue(ana);
    renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Souza' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.queryByText(copy.view.contact.title)).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(dictEn.settings.billingLink.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.password.title)).not.toBeInTheDocument();
    // One request: contact is never asked for separately.
    expect(getUserProfile).toHaveBeenCalledTimes(1);
  });

  it('renders the Contact block when the response carries one', async () => {
    getUserProfile.mockResolvedValue({
      ...ana,
      contact: { email: 'ana@example.com', phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: true },
    });
    renderPage();

    const block = await screen.findByRole('region', { name: copy.view.contact.title });
    expect(block).toHaveTextContent(copy.view.contact.staffOnly);
    expect(block).toHaveTextContent('ana@example.com');
    expect(block).toHaveTextContent('+55 (11) 98765-4321');
    expect(screen.getAllByTestId('profile-view-mark')).toHaveLength(2);
  });

  it('shows the not-found state for a 404, without the requested id', async () => {
    getUserProfile.mockRejectedValue(new ProfileApiError('NotFound', 404, 'Profile not found.'));
    const { container } = renderPage();

    expect(await screen.findByRole('heading', { level: 1, name: copy.view.notFound.title })).toBeInTheDocument();
    expect(screen.getByText(copy.view.notFound.body)).toBeInTheDocument();
    expect(container).not.toHaveTextContent(OTHER_ID);
    expect(document.title).not.toContain(OTHER_ID);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers a retry when the profile could not be loaded, and loads it then', async () => {
    const user = userEvent.setup();
    getUserProfile.mockRejectedValueOnce(new ProfileApiError('NetworkError', 0, 'Network failure.'));
    getUserProfile.mockResolvedValueOnce(ana);
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(copy.view.loadError);
    await user.click(screen.getByRole('button', { name: dictEn.common.retry }));

    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Ana Souza'));
    expect(getUserProfile).toHaveBeenCalledTimes(2);
  });
});
