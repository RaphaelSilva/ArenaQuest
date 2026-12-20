import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { Profile } from '@web/lib/profile-api';

/** A saved profile with every field filled, as `GET /v1/me/profile` returns it. */
export const marina: Profile = {
  id: 'u1',
  name: 'Marina Tavares',
  email: 'marina@example.com',
  phone: '5511987654321',
  phoneWhatsapp: true,
  phoneTelegram: false,
  bio: 'Black belt, **2nd dan**.',
  avatarUrl: null,
  hasPassword: true,
  pendingEmail: null,
};

export function renderWithDict(ui: ReactElement): RenderResult {
  return render(<DictProvider value={dictEn}>{ui}</DictProvider>);
}
