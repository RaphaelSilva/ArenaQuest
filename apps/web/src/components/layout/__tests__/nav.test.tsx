/**
 * The events board's navigation entry points.
 *
 * Milestone 20 shipped `/events` and `/admin/events` without a single link to
 * either, so the board was reachable only by typing the URL. These tests pin
 * the two in-product entries: the signed-in nav and the admin group of the
 * mobile drawer, including who is allowed to see the admin one.
 *
 * Lookups go by `href`, not by accessible name: `layout.nav.events` and
 * `layout.adminSidebar.events` read the same in both languages — as `tasks`
 * already does — and only the target tells the two entries apart.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ROLES, type RoleName } from '@arenaquest/shared/constants/roles';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';

let pathname = '/dashboard';
let roles: RoleName[] = [];
let drawerOpen = false;
let profile: Profile | null = null;

vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
}));

vi.mock('@web/hooks/use-auth', () => ({
  useAuth: () => ({ logout: vi.fn() }),
  useHasRole: (...required: RoleName[]) => required.some((role) => roles.includes(role)),
}));

vi.mock('@web/context/sidebar-context', () => ({
  useSidebar: () => ({ isOpen: drawerOpen, open: vi.fn(), close: vi.fn(), toggle: vi.fn() }),
}));

vi.mock('@web/context/profile-context', () => ({
  useProfile: () => ({ profile, status: profile ? 'ready' : 'loading', refresh: vi.fn(), setProfile: vi.fn() }),
}));

// The toggle reads the theme store through `matchMedia`, which jsdom does not
// implement, and it has its own suite. Nothing here is about the theme.
vi.mock('../theme-toggle', () => ({
  ThemeToggle: () => null,
}));

import { Nav } from '../nav';
import type { Profile } from '@web/lib/profile-api';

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

const navCopy = dictEn.layout.nav;
const adminCopy = dictEn.layout.adminSidebar;

function renderNav() {
  return render(
    <DictProvider value={dictEn}>
      <Nav />
    </DictProvider>,
  );
}

/** The mobile drawer — the only `<aside>` the nav renders. */
function drawer(): HTMLElement {
  const aside = document.querySelector('aside');
  if (!aside) throw new Error('the mobile drawer is not rendered');
  return aside as HTMLElement;
}

/** Every anchor pointing at `href`, within `scope`. */
function linksTo(scope: ParentNode, href: string): HTMLAnchorElement[] {
  return Array.from(scope.querySelectorAll<HTMLAnchorElement>(`a[href="${href}"]`));
}

function soleLinkTo(scope: ParentNode, href: string): HTMLAnchorElement {
  const found = linksTo(scope, href);
  expect(found).toHaveLength(1);
  return found[0];
}

beforeEach(() => {
  pathname = '/dashboard';
  roles = [];
  drawerOpen = false;
  profile = null;
});

describe('Nav — the signed-in events entry', () => {
  it('links to the public events board from the desktop bar', () => {
    renderNav();
    expect(soleLinkTo(document.body, '/events')).toHaveTextContent(navCopy.events);
  });

  it('links to the public events board from the mobile drawer', () => {
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/events')).toHaveTextContent(navCopy.events);
  });

  it('reads its label from the dictionary, not a hardcoded string', () => {
    renderNav();
    expect(screen.getByRole('link', { name: navCopy.events })).toBeInTheDocument();
  });

  it('highlights the entry on the board itself', () => {
    pathname = '/events';
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/events').className).toContain('bg-zinc-100');
  });

  /**
   * An event's detail page lives under the board's own path, exactly like a
   * topic under `/catalog`, so the section must stay highlighted there.
   */
  it('keeps the entry highlighted on an event detail page', () => {
    pathname = '/events/summer-open-2026';
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/events').className).toContain('bg-zinc-100');
  });

  it('does not highlight a sibling section from an event detail page', () => {
    pathname = '/events/summer-open-2026';
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/tasks').className).not.toContain('bg-zinc-100');
  });
});

describe('Nav — the admin events entry', () => {
  it('is offered to an admin', () => {
    roles = [ROLES.ADMIN];
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/admin/events')).toHaveTextContent(adminCopy.events);
  });

  /** A content creator authors and edits drafts; only publishing is admin-only. */
  it('is offered to a content creator', () => {
    roles = [ROLES.CONTENT_CREATOR];
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/admin/events')).toHaveTextContent(adminCopy.events);
  });

  it('sits with the other authoring entries, not among the admin-only ones', () => {
    roles = [ROLES.CONTENT_CREATOR];
    drawerOpen = true;
    renderNav();

    const aside = drawer();
    expect(linksTo(aside, '/admin/topics')).toHaveLength(1);
    expect(linksTo(aside, '/admin/tasks')).toHaveLength(1);
    expect(linksTo(aside, '/admin/users')).toHaveLength(0);
  });

  it('is absent for a student, along with the rest of the admin group', () => {
    roles = [ROLES.STUDENT];
    drawerOpen = true;
    renderNav();

    const aside = drawer();
    expect(linksTo(aside, '/admin/events')).toHaveLength(0);
    expect(aside).not.toHaveTextContent(adminCopy.title);
    // The public board stays available to them.
    expect(linksTo(aside, '/events')).toHaveLength(1);
  });
});

describe('Nav — the My notes entry', () => {
  it('links to /notes from the desktop bar', () => {
    renderNav();
    expect(soleLinkTo(document.body, '/notes')).toHaveTextContent(navCopy.myNotes);
    expect(screen.getByRole('link', { name: navCopy.myNotes })).toBeInTheDocument();
  });

  it('links to /notes from the mobile drawer and highlights it there', () => {
    pathname = '/notes';
    drawerOpen = true;
    renderNav();
    const link = soleLinkTo(drawer(), '/notes');
    expect(link).toHaveTextContent(navCopy.myNotes);
    expect(link.className).toContain('bg-zinc-100');
  });

  it('is offered to a student', () => {
    roles = [ROLES.STUDENT];
    drawerOpen = true;
    renderNav();
    expect(linksTo(drawer(), '/notes')).toHaveLength(1);
  });
});

describe('Nav — the My demonstrations entry', () => {
  const label = dictEn.submissions.myDemonstrations.navLabel;

  it('links a student to /submissions from the desktop bar', () => {
    roles = [ROLES.STUDENT];
    renderNav();
    expect(soleLinkTo(document.body, '/submissions')).toHaveTextContent(label);
    expect(screen.getByRole('link', { name: label })).toBeInTheDocument();
  });

  it('links a student to /submissions from the mobile drawer and highlights it there', () => {
    roles = [ROLES.STUDENT];
    pathname = '/submissions';
    drawerOpen = true;
    renderNav();
    const link = soleLinkTo(drawer(), '/submissions');
    expect(link).toHaveTextContent(label);
    expect(link.className).toContain('bg-zinc-100');
  });

  it.each([
    ['an admin', ROLES.ADMIN],
    ['a content creator', ROLES.CONTENT_CREATOR],
  ])('is offered to %s, who also upload demonstrations', (_label, role) => {
    roles = [role];
    drawerOpen = true;
    renderNav();
    expect(linksTo(document.body, '/submissions')).toHaveLength(2);
    expect(soleLinkTo(drawer(), '/submissions')).toHaveTextContent(label);
  });
});

describe('Nav — the Missions entry', () => {
  it('links to /missions from the desktop bar', () => {
    renderNav();
    expect(soleLinkTo(document.body, '/missions')).toHaveTextContent(navCopy.missions);
    expect(screen.getByRole('link', { name: navCopy.missions })).toBeInTheDocument();
  });

  it('links to /missions from the mobile drawer and highlights it there', () => {
    pathname = '/missions';
    drawerOpen = true;
    renderNav();
    const link = soleLinkTo(drawer(), '/missions');
    expect(link).toHaveTextContent(navCopy.missions);
    expect(link.className).toContain('bg-zinc-100');
  });

  /** A mission's page lives under `/missions/{id}`, so the section stays highlighted there. */
  it('keeps the entry highlighted on a mission page', () => {
    pathname = '/missions/m-1';
    drawerOpen = true;
    renderNav();
    expect(soleLinkTo(drawer(), '/missions').className).toContain('bg-zinc-100');
    expect(soleLinkTo(drawer(), '/notes').className).not.toContain('bg-zinc-100');
  });

  it('sits between My notes and My demonstrations', () => {
    drawerOpen = true;
    renderNav();
    const hrefs = Array.from(drawer().querySelectorAll('a')).map((a) => a.getAttribute('href'));
    const at = hrefs.indexOf('/missions');
    expect(hrefs[at - 1]).toBe('/notes');
    expect(hrefs[at + 1]).toBe('/submissions');
  });

  it.each([
    ['a student', ROLES.STUDENT],
    ['an admin', ROLES.ADMIN],
    ['a content creator', ROLES.CONTENT_CREATOR],
  ])('is offered to %s', (_label, role) => {
    roles = [role];
    drawerOpen = true;
    renderNav();
    expect(linksTo(document.body, '/missions')).toHaveLength(2);
    expect(soleLinkTo(drawer(), '/missions')).toHaveTextContent(navCopy.missions);
  });
});

describe('Nav — the profile chip', () => {
  /** The chip is the one `/profile` link outside the drawer (`<aside>`). */
  function chip(): HTMLAnchorElement {
    const found = linksTo(document.body, '/profile').filter((a) => !a.closest('aside'));
    expect(found).toHaveLength(1);
    return found[0];
  }

  it('shows the first name and the initials once the profile arrived', () => {
    profile = marina;
    renderNav();
    expect(chip()).toHaveTextContent(/^MTMarina$/);
    expect(chip()).toHaveAccessibleName(navCopy.profileOf('Marina'));
  });

  it('shows the photo in place of the initials when the profile has one', () => {
    const photo = 'https://storage.example.com/avatars/u1/a.jpg?sig=1';
    profile = { ...marina, avatarUrl: photo };
    renderNav();
    expect(chip().querySelector('img')).toHaveAttribute('src', photo);
    expect(chip()).toHaveTextContent(/^Marina$/);
    // The photo is decorative: the link is still named after the person.
    expect(chip()).toHaveAccessibleName(navCopy.profileOf('Marina'));

    fireEvent.error(chip().querySelector('img')!);
    expect(chip()).toHaveTextContent(/^MTMarina$/);
  });

  it('is a neutral circle with no name while the profile loads', () => {
    renderNav();
    expect(chip()).toHaveTextContent('');
    expect(chip()).toHaveAttribute('data-state', 'loading');
    // Still a named link for a screen reader.
    expect(chip()).toHaveAccessibleName(navCopy.profile);
  });

  it('never shows an e-mail address, loaded or not', () => {
    const { unmount } = renderNav();
    expect(document.body).not.toHaveTextContent('@');
    unmount();

    profile = marina;
    drawerOpen = true;
    renderNav();
    expect(document.body).not.toHaveTextContent('@');
    expect(document.body.innerHTML).not.toContain(marina.email);
  });

  it('uses a single initial for a one-word name', () => {
    profile = { ...marina, name: 'Marina' };
    renderNav();
    expect(chip()).toHaveTextContent(/^MMarina$/);
  });

  it('carries aria-current on the profile page and on a profile under it, and nowhere else', () => {
    profile = marina;
    const first = renderNav();
    expect(chip()).not.toHaveAttribute('aria-current');
    first.unmount();

    pathname = '/profile';
    const second = renderNav();
    expect(chip()).toHaveAttribute('aria-current', 'page');
    second.unmount();

    pathname = '/profile/u2';
    renderNav();
    expect(chip()).toHaveAttribute('aria-current', 'page');
  });

  it('replaces the Settings link: nothing in the bar or the drawer points at /settings', () => {
    profile = marina;
    drawerOpen = true;
    renderNav();
    expect(linksTo(document.body, '/settings')).toHaveLength(0);
  });

  it('is entered as Profile in the mobile drawer, highlighted on the page', () => {
    pathname = '/profile';
    drawerOpen = true;
    renderNav();
    const link = soleLinkTo(drawer(), '/profile');
    expect(link).toHaveTextContent(navCopy.profile);
    expect(link.className).toContain('bg-zinc-100');
  });
});
