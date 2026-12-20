'use client';

import { useLayoutEffect, useRef } from 'react';
import { MarkdownViewer } from '@web/components/catalog/MarkdownViewer';

/**
 * The rendered bio takes its colours from the `--aq-*` tokens, like the rest of
 * the card, instead of the typography plugin's own light / inverted palettes.
 */
const BIO_PROSE = [
  '[&_.prose]:[--tw-prose-body:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-headings:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-bold:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-links:var(--aq-accent2)]',
  '[&_.prose]:[--tw-prose-bullets:var(--aq-text2)]',
  '[&_.prose]:[--tw-prose-counters:var(--aq-text2)]',
  '[&_.prose]:[--tw-prose-quotes:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-quote-borders:var(--aq-border3)]',
  '[&_.prose]:[--tw-prose-code:var(--aq-text)]',
  '[&_.prose]:[--tw-prose-hr:var(--aq-border2)]',
  '[&_.prose>:first-child]:mt-0',
  '[&_.prose>:last-child]:mb-0',
].join(' ');

const HEADINGS = 'h1, h2, h3, h4, h5, h6';

type ProfileBioProps = {
  /** The bio's Markdown. */
  content: string;
  testId?: string;
};

/**
 * *About me*, rendered from its Markdown — the one rendering of a bio, used by
 * the read-only view and by the preview in the owner's form, so what the owner
 * previews is what others read.
 *
 * `MarkdownViewer` renders the shared sanitiser's HTML as it is; two things a
 * profile needs are applied to that output here:
 *
 * - a heading becomes a bold paragraph, so a `#` in a bio never outranks — or
 *   duplicates — the page's own `<h1>`, for the eye and for the outline alike;
 * - every link opens in a new tab with `rel="noopener noreferrer nofollow"`:
 *   the address was chosen by the profile's owner, not by the product.
 *
 * React writes `dangerouslySetInnerHTML` again whenever `MarkdownViewer`
 * renders, not only when the text changes, and that discards what was applied.
 * `MarkdownViewer` has no state of its own, so it renders exactly when this
 * component does: the effect has no dependency list on purpose, and runs after
 * every render, before the browser paints. Both rules are idempotent.
 */
export function ProfileBio({ content, testId }: ProfileBioProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;

    root.querySelectorAll(HEADINGS).forEach((heading) => {
      const paragraph = document.createElement('p');
      const strong = document.createElement('strong');
      strong.append(...Array.from(heading.childNodes));
      paragraph.append(strong);
      heading.replaceWith(paragraph);
    });

    root.querySelectorAll('a').forEach((link) => {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer nofollow');
    });
  });

  return (
    <div ref={ref} data-testid={testId} className={BIO_PROSE} style={{ overflowWrap: 'anywhere' }}>
      <MarkdownViewer content={content} className="prose-sm" />
    </div>
  );
}
