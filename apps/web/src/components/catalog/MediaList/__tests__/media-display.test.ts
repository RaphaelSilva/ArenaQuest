import { describe, expect, it } from 'vitest';
import { formatMediaDuration, isVideoMedia, mediaDisplayTitle } from '@web/lib/media-display';

const title = (originalName: string) => mediaDisplayTitle({ originalName });

describe('mediaDisplayTitle', () => {
  it('drops the extension', () => {
    expect(title('lesson.mp4')).toBe('lesson');
    expect(title('Handout.PDF')).toBe('Handout');
  });

  it('turns underscores and hyphens into spaces and collapses whitespace', () => {
    expect(title('01_kihon-basics__part--2.mp4')).toBe('01 kihon basics part 2');
    expect(title('  Ro Ryu  -  Taki .mov')).toBe('Ro Ryu Taki');
  });

  it('drops only the last extension', () => {
    expect(title('kata.v2.final.mp4')).toBe('kata.v2.final');
  });

  it('keeps a name that has no extension', () => {
    expect(title('Chūdan Jō')).toBe('Chūdan Jō');
  });

  it('falls back to the raw file name when nothing readable is left', () => {
    expect(title('---.mp4')).toBe('---.mp4');
    expect(title('.mp4')).toBe('.mp4');
  });
});

describe('mediaDisplayTitle — stored title precedence', () => {
  const originalName = 'kihon_basics.mp4';

  it('shows the stored title when there is one', () => {
    expect(mediaDisplayTitle({ originalName, title: 'Kihon — the basics' })).toBe('Kihon — the basics');
    expect(mediaDisplayTitle({ originalName, title: '  Padded  ' })).toBe('Padded');
  });

  it('falls back to the file-name title when the stored title is blank', () => {
    expect(mediaDisplayTitle({ originalName, title: '' })).toBe('kihon basics');
    expect(mediaDisplayTitle({ originalName, title: '   ' })).toBe('kihon basics');
  });

  it('falls back to the file-name title when there is no stored title', () => {
    expect(mediaDisplayTitle({ originalName, title: null })).toBe('kihon basics');
    expect(mediaDisplayTitle({ originalName })).toBe('kihon basics');
  });
});

describe('formatMediaDuration', () => {
  it('formats minutes and seconds', () => {
    expect(formatMediaDuration(1)).toBe('0:01');
    expect(formatMediaDuration(59)).toBe('0:59');
    expect(formatMediaDuration(60)).toBe('1:00');
    expect(formatMediaDuration(754)).toBe('12:34');
    expect(formatMediaDuration(3599)).toBe('59:59');
  });

  it('adds hours from one hour on', () => {
    expect(formatMediaDuration(3600)).toBe('1:00:00');
    expect(formatMediaDuration(3723)).toBe('1:02:03');
    expect(formatMediaDuration(36000)).toBe('10:00:00');
  });

  it('drops a fractional part', () => {
    expect(formatMediaDuration(59.9)).toBe('0:59');
  });

  it('returns null for an unknown duration — unknown is not zero', () => {
    expect(formatMediaDuration(null)).toBeNull();
    expect(formatMediaDuration(undefined)).toBeNull();
    expect(formatMediaDuration(0)).toBeNull();
    expect(formatMediaDuration(0.4)).toBeNull();
    expect(formatMediaDuration(-5)).toBeNull();
    expect(formatMediaDuration(Number.NaN)).toBeNull();
    expect(formatMediaDuration(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe('isVideoMedia', () => {
  it('recognises video types only', () => {
    expect(isVideoMedia({ type: 'video/mp4' })).toBe(true);
    expect(isVideoMedia({ type: 'VIDEO/quicktime' })).toBe(true);
    expect(isVideoMedia({ type: 'application/pdf' })).toBe(false);
    expect(isVideoMedia({ type: 'audio/mpeg' })).toBe(false);
  });
});
