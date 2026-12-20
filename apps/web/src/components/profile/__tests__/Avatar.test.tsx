import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from '../Avatar';

const PHOTO = 'https://storage.example.com/avatars/u1/a.jpg?sig=1';

function renderAvatar(url: string | null) {
  return render(<Avatar name="Marina Tavares" url={url} size={96} fontSize={34} testId="avatar" />);
}

const circle = () => screen.getByTestId('avatar');
const image = () => circle().querySelector('img');

describe('Avatar', () => {
  it('shows the initials when there is no photo', () => {
    renderAvatar(null);
    expect(circle()).toHaveTextContent('MT');
    expect(image()).toBeNull();
  });

  it('shows the photo, and no initials, when there is one', () => {
    renderAvatar(PHOTO);
    expect(image()).toHaveAttribute('src', PHOTO);
    expect(circle()).toHaveTextContent('');
  });

  it('is decorative: the name is written beside it by whoever uses it', () => {
    renderAvatar(PHOTO);
    expect(circle()).toHaveAttribute('aria-hidden', 'true');
    expect(image()).toHaveAttribute('alt', '');
  });

  it('falls back to the initials when the address fails, never a broken image', () => {
    renderAvatar(PHOTO);
    fireEvent.error(image()!);
    expect(image()).toBeNull();
    expect(circle()).toHaveTextContent('MT');
  });

  it('tries again when a new address arrives after a failure', () => {
    const { rerender } = renderAvatar(PHOTO);
    fireEvent.error(image()!);
    expect(image()).toBeNull();

    const renewed = `${PHOTO}&renewed=1`;
    rerender(<Avatar name="Marina Tavares" url={renewed} size={96} fontSize={34} testId="avatar" />);
    expect(image()).toHaveAttribute('src', renewed);
  });
});
