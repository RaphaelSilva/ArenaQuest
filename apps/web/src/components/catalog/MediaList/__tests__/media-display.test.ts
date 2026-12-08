import { describe, expect, it } from 'vitest';
import { isVideoMedia, mediaDisplayTitle } from '@web/lib/media-display';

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

describe('isVideoMedia', () => {
  it('recognises video types only', () => {
    expect(isVideoMedia({ type: 'video/mp4' })).toBe(true);
    expect(isVideoMedia({ type: 'VIDEO/quicktime' })).toBe(true);
    expect(isVideoMedia({ type: 'application/pdf' })).toBe(false);
    expect(isVideoMedia({ type: 'audio/mpeg' })).toBe(false);
  });
});
