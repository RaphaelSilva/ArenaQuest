'use client';

import { useState, type CSSProperties } from 'react';
import { profileInitials } from '@web/lib/profile-api';

const FONT_TITLE = 'var(--font-space-grotesk), Space Grotesk, sans-serif';

type AvatarProps = {
  /** The person's name: the initials come from it. */
  name: string;
  /** The signed address of the photo, or `null` when there is none. */
  url: string | null;
  /** Diameter, in px. */
  size: number;
  /** Size of the initials, in px. */
  fontSize: number;
  testId?: string;
};

/**
 * The circle a profile is drawn with (RFC 0031 §6): the photo when there is one
 * and it loads, the initials otherwise.
 *
 * A photo address is signed for one hour. When it no longer answers — expired,
 * or the object is gone — the image error puts the initials back, so a broken
 * image is never shown. The failure is remembered for that address only: a new
 * one gets its own attempt.
 *
 * Decorative on purpose (`aria-hidden`, empty `alt`): every surface that uses
 * it writes the person's name beside it.
 */
export function Avatar({ name, url, size, fontSize, testId }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = url !== null && url !== failedUrl;

  const circle: CSSProperties = {
    flexShrink: 0,
    width: size,
    height: size,
    borderRadius: '50%',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: showPhoto ? 'var(--aq-bg3)' : 'var(--aq-accent)',
    color: '#0B0E17',
    fontFamily: FONT_TITLE,
    fontSize,
    fontWeight: 700,
    letterSpacing: '0.5px',
    lineHeight: 1,
  };

  return (
    <span aria-hidden="true" data-testid={testId} data-photo={showPhoto ? 'true' : 'false'} style={circle}>
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element -- presigned, short-lived URL; next/image would proxy it
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
          style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        profileInitials(name)
      )}
    </span>
  );
}
