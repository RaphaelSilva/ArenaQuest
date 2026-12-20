import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../utils/sanitize-markdown';
import { sanitizeProfileBio } from './bio';

describe('sanitizeProfileBio', () => {
  it('keeps ordinary Markdown and trims', () => {
    expect(sanitizeProfileBio('  **Faixa preta** de _karate_.\n\n- kata\n- kumite\n  ')).toBe(
      '**Faixa preta** de _karate_.\n\n- kata\n- kumite',
    );
    expect(sanitizeProfileBio('   ')).toBe('');
  });

  it('turns image syntax into its alt text', () => {
    expect(sanitizeProfileBio('![x](https://example.com/p.png)')).toBe('x');
    expect(sanitizeProfileBio('before ![me](https://example.com/a.png "title") after')).toBe('before me after');
    expect(sanitizeProfileBio('![](https://example.com/p.png)')).toBe('');
    expect(sanitizeProfileBio('![a [b] c](https://example.com/p_(1).png)')).toBe('a [b] c');
  });

  it('turns reference-style images into their alt text or a plain link', () => {
    const out = sanitizeProfileBio('![x][pic] and ![y]\n\n[pic]: https://example.com/p.png\n[y]: https://example.com/q.png');
    expect(out.startsWith('x and [y]')).toBe(true);
    expect(renderMarkdown(out)).not.toContain('<img');
  });

  it('keeps links: they load nothing until clicked', () => {
    expect(sanitizeProfileBio('[site](https://example.com)')).toBe('[site](https://example.com)');
    expect(sanitizeProfileBio('<https://example.com>')).toBe('<https://example.com>');
  });

  it('removes raw HTML tags and keeps their text', () => {
    expect(sanitizeProfileBio('<b>bold</b>')).toBe('bold');
    expect(sanitizeProfileBio('a <img src="https://example.com/p.png"> b<br/>c')).toBe('a  bc');
    expect(sanitizeProfileBio('x <!-- hidden --> y')).toBe('x  y');
  });

  it('removes what the shared sanitiser removes', () => {
    expect(sanitizeProfileBio('hi <script>alert(1)</script>there')).toBe('hi there');
    expect(sanitizeProfileBio('[x](javascript:alert(1))')).not.toContain('javascript:');
  });

  it('is not fooled by constructs assembled by a removal', () => {
    const samples = [
      '<<b>img src=x>',
      '!<i></i>[x](https://example.com/p.png)',
      '[x](java<b></b>script:alert(1))',
      '<scr<b></b>ipt>alert(1)</scr<b></b>ipt>',
      '!![x](https://example.com/p.png)',
    ];
    for (const sample of samples) {
      const out = sanitizeProfileBio(sample);
      const html = renderMarkdown(out);
      expect(html).not.toContain('<img');
      expect(html).not.toContain('<script');
      expect(out).not.toContain('javascript:');
    }
  });

  it('is idempotent', () => {
    for (const sample of ['![x](https://example.com/p.png)', '<b>bold</b> **md**', '  plain  ', '<<b>i>x']) {
      const once = sanitizeProfileBio(sample);
      expect(sanitizeProfileBio(once)).toBe(once);
    }
  });
});
