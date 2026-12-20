import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { UserProfileView } from '@web/lib/profile-api';
import { ProfileReadView } from '../ProfileReadView';
import { renderWithDict } from './fixtures';

const copy = dictEn.profile;

/** What a student or a tutor receives: no contact at all. */
const ana: UserProfileView = {
  id: 'u2',
  name: 'Ana Souza',
  bio: 'Black belt, **2nd dan**.',
  avatarUrl: null,
  contact: null,
};

/** What an admin or a content creator receives. */
const anaForStaff: UserProfileView = {
  ...ana,
  contact: { email: 'ana@example.com', phone: '5511987654321', phoneWhatsapp: true, phoneTelegram: false },
};

describe('ProfileReadView', () => {
  it('shows the name as the single h1 under the eyebrow, with initials for the photo', () => {
    renderWithDict(<ProfileReadView profile={ana} />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Ana Souza');
    expect(screen.getByText(copy.view.eyebrow)).toBeInTheDocument();
    expect(screen.getByTestId('profile-view-photo')).toHaveTextContent('AS');
  });

  it('shows the photo when the profile has one, and the initials if its address fails', () => {
    const photo = 'https://storage.example.com/avatars/u2/a.jpg?sig=1';
    renderWithDict(<ProfileReadView profile={{ ...ana, avatarUrl: photo }} />);

    const circle = screen.getByTestId('profile-view-photo');
    expect(circle.querySelector('img')).toHaveAttribute('src', photo);
    expect(circle).toHaveTextContent('');

    fireEvent.error(circle.querySelector('img')!);
    expect(circle.querySelector('img')).toBeNull();
    expect(circle).toHaveTextContent('AS');
  });

  it('renders About me from its Markdown', () => {
    renderWithDict(<ProfileReadView profile={ana} />);

    expect(screen.getByRole('heading', { level: 2, name: copy.about.title })).toBeInTheDocument();
    const bio = screen.getByTestId('profile-view-bio');
    expect(bio.querySelector('strong')).toHaveTextContent('2nd dan');
    expect(bio).not.toHaveTextContent('**');
  });

  it('holds no input, no save, no photo action, no Billing and no Password', () => {
    renderWithDict(<ProfileReadView profile={anaForStaff} />);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(document.querySelector('input, textarea, select')).toBeNull();
    expect(screen.queryByText(dictEn.common.saveChanges)).not.toBeInTheDocument();
    expect(screen.queryByText(dictEn.settings.billingLink.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.password.title)).not.toBeInTheDocument();
  });

  it('renders no Contact block, and no placeholder for it, when contact is null', () => {
    renderWithDict(<ProfileReadView profile={ana} />);

    expect(screen.queryByText(copy.view.contact.title)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.view.contact.staffOnly)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.view.contact.noPhone)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.personal.emailLabel)).not.toBeInTheDocument();
    expect(screen.queryByText(copy.personal.phoneLabel)).not.toBeInTheDocument();
    expect(document.querySelector('dl')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
  });

  it('renders the Contact block with its tag, the e-mail, the formatted phone and its mark', () => {
    renderWithDict(<ProfileReadView profile={anaForStaff} />);

    const block = screen.getByRole('region', { name: copy.view.contact.title });
    expect(within(block).getByText(copy.view.contact.staffOnly)).toBeInTheDocument();

    const list = block.querySelector('dl');
    expect(list).not.toBeNull();
    expect(within(block).getByText(copy.personal.emailLabel).tagName).toBe('DT');
    expect(within(block).getByText('ana@example.com').tagName).toBe('DD');
    expect(within(block).getByText(copy.personal.phoneLabel).tagName).toBe('DT');
    expect(within(block).getByText('+55 (11) 98765-4321')).toBeInTheDocument();
    expect(within(block).queryByText('5511987654321')).not.toBeInTheDocument();

    const marks = within(block).getAllByTestId('profile-view-mark');
    expect(marks.map((m) => m.textContent)).toEqual([copy.personal.whatsapp]);
  });

  it('shows one pill per true mark', () => {
    renderWithDict(
      <ProfileReadView profile={{ ...anaForStaff, contact: { ...anaForStaff.contact!, phoneTelegram: true } }} />,
    );
    expect(screen.getAllByTestId('profile-view-mark').map((m) => m.textContent)).toEqual([
      copy.personal.whatsapp,
      copy.personal.telegram,
    ]);
  });

  it('says the phone was not provided, with no pill, when there is none', () => {
    renderWithDict(
      <ProfileReadView
        profile={{ ...ana, contact: { email: 'ana@example.com', phone: null, phoneWhatsapp: false, phoneTelegram: false } }}
      />,
    );
    expect(screen.getByText(copy.view.contact.noPhone).tagName).toBe('DD');
    expect(screen.queryByTestId('profile-view-mark')).not.toBeInTheDocument();
  });

  it('shows the empty text for an empty bio', () => {
    renderWithDict(<ProfileReadView profile={{ ...ana, bio: '' }} />);
    expect(screen.getByText(copy.view.emptyBio)).toBeInTheDocument();
    expect(screen.queryByTestId('profile-view-bio')).not.toBeInTheDocument();
  });

  it('opens a bio link in a new tab, without opener, referrer or follow', () => {
    renderWithDict(<ProfileReadView profile={{ ...ana, bio: 'My [dojo](https://example.com/dojo).' }} />);

    const link = screen.getByRole('link', { name: 'dojo' });
    expect(link).toHaveAttribute('href', 'https://example.com/dojo');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('turns a bio heading into bold body text, so it never outranks the page title', () => {
    renderWithDict(<ProfileReadView profile={{ ...ana, bio: '# Sensei\n\n## Since *2010*\n\nTeaches kids.' }} />);

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Ana Souza');

    const bio = screen.getByTestId('profile-view-bio');
    expect(bio.querySelector('h1, h2, h3, h4, h5, h6')).toBeNull();
    expect(within(bio).getByText('Sensei').tagName).toBe('STRONG');
    expect(within(bio).getByText('Sensei').parentElement?.tagName).toBe('P');
    // Inline formatting inside the heading is kept.
    expect(bio.querySelector('strong em')).toHaveTextContent('2010');
  });

  it('keeps the link and heading rules when the view renders again with the same text', () => {
    const view = () => (
      <DictProvider value={dictEn}>
        <ProfileReadView profile={{ ...ana, bio: '# Title\n\n[site](https://example.com)' }} />
      </DictProvider>
    );
    const { rerender } = render(view());
    // A render with nothing changed: React writes the Markdown's HTML again.
    rerender(view());
    rerender(view());

    const bio = screen.getByTestId('profile-view-bio');
    expect(bio.querySelector('h1')).toBeNull();
    const link = within(bio).getByRole('link', { name: 'site' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });

  it('applies the link and heading rules again when the text changes', () => {
    const view = (bio: string) => (
      <DictProvider value={dictEn}>
        <ProfileReadView profile={{ ...ana, bio }} />
      </DictProvider>
    );
    const { rerender } = render(view('Plain.'));
    rerender(view('# Title\n\n[site](https://example.com)'));
    const bio = screen.getByTestId('profile-view-bio');
    expect(bio.querySelector('h1')).toBeNull();
    expect(within(bio).getByRole('link', { name: 'site' })).toHaveAttribute('target', '_blank');
  });
});
