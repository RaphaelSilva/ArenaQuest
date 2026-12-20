import { describe, expect, it } from 'vitest';
import { IMAGE_MEDIA_TYPES, MEDIA_SIZE_LIMIT_BYTES } from '../media/limits';
import { AVATAR_MAX_BYTES, PROFILE_BIO_MAX, PROFILE_NAME_MAX, PROFILE_NAME_MIN } from './limits';

describe('profile limits', () => {
  it('carries the RFC 0031 numbers', () => {
    expect(PROFILE_NAME_MIN).toBe(2);
    expect(PROFILE_NAME_MAX).toBe(80);
    expect(PROFILE_BIO_MAX).toBe(500);
  });

  it('reads the avatar ceiling from the media table, for every image type', () => {
    for (const type of IMAGE_MEDIA_TYPES) {
      expect(AVATAR_MAX_BYTES).toBe(MEDIA_SIZE_LIMIT_BYTES[type]);
    }
  });
});
