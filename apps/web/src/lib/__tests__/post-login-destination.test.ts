import { beforeEach, describe, expect, it } from 'vitest';
import {
  POST_LOGIN_DESTINATION_KEY,
  rememberDestination,
  safeDestination,
  takeDestination,
} from '@web/lib/post-login-destination';

describe('safeDestination', () => {
  it.each([
    '/settings/billing?checkout=abc&outcome=success',
    '/catalog/topic-1#notes',
    '/admin/billing',
  ])('keeps the application path %s', (path) => {
    expect(safeDestination(path)).toBe(path);
  });

  it.each([
    ['another origin', 'https://evil.example/settings'],
    ['a protocol-relative URL', '//evil.example/settings'],
    ['a backslash host', '/\\evil.example'],
    ['a relative path', 'settings/billing'],
    ['the login page', '/login?x=1'],
    ['the OAuth callback', '/auth/callback?token=x'],
    ['the root', '/'],
    ['a control character', '/settings\n/billing'],
    ['an empty string', ''],
    ['a non-string', null],
    ['an oversized value', `/${'a'.repeat(600)}`],
  ])('refuses %s', (_label, value) => {
    expect(safeDestination(value)).toBeNull();
  });
});

describe('rememberDestination / takeDestination', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('returns the remembered checkout return once, then the dashboard', () => {
    rememberDestination('/settings/billing?checkout=abc&outcome=success');
    expect(takeDestination()).toBe('/settings/billing?checkout=abc&outcome=success');
    expect(takeDestination()).toBe('/dashboard');
  });

  it('falls back to the dashboard when nothing was remembered', () => {
    expect(takeDestination()).toBe('/dashboard');
  });

  it('does not keep an unsafe destination, and drops a previous one', () => {
    rememberDestination('/settings/billing');
    rememberDestination('//evil.example');
    expect(window.sessionStorage.getItem(POST_LOGIN_DESTINATION_KEY)).toBeNull();
    expect(takeDestination()).toBe('/dashboard');
  });

  it('ignores a value another script planted in storage', () => {
    window.sessionStorage.setItem(POST_LOGIN_DESTINATION_KEY, 'https://evil.example');
    expect(takeDestination()).toBe('/dashboard');
  });
});
