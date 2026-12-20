import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DictProvider } from '@web/context/dict-context';
import { dictEn } from '@web/i18n/dict-en';
import type { StorageReference } from '@web/lib/admin-storage-api';
import { StorageOwnerCell } from '../storage-owner-cell';

/**
 * A profile photo's key (RFC 0031 §6) is a fourth kind of storage reference.
 * The audit names its owner; there is no page to link it to.
 */
const d = dictEn.adminStorage;

const avatar: StorageReference = {
  kind: 'avatar',
  key: 'avatars/u1/a1.jpg',
  contentType: 'image/jpeg',
  userId: 'u1',
  user: { id: 'u1', name: 'Marina Tavares' },
};

function renderCell(reference: StorageReference) {
  return render(
    <DictProvider value={dictEn}>
      <StorageOwnerCell references={[reference]} />
    </DictProvider>,
  );
}

describe('StorageOwnerCell — a profile photo', () => {
  it.each(['avatar', 'avatar-pending'] as const)('names the owner of an %s object, without a link', (kind) => {
    renderCell({ ...avatar, kind });
    expect(screen.getByText(d.owner.avatar('Marina Tavares'))).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('degrades when the user no longer exists', () => {
    renderCell({ ...avatar, user: null });
    expect(screen.getByText(d.owner.avatar(d.reference.unknownUploader))).toBeInTheDocument();
  });
});
