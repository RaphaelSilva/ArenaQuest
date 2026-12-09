'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { renderMarkdown } from '@arenaquest/shared/utils/sanitize-markdown';
import { useDict } from '@web/context/dict-context';

type ContentSectionProps = {
  content: string | null | undefined;
};

/** The topic text shows about this many lines before *Read more* (RFC 0028 §4). */
const CLAMP_LINES = 6;
/** Line height of the text style in use, for when the browser reports none. */
const FALLBACK_LINE_HEIGHT_PX = 24;

// Measuring before paint avoids a flash of the control; on the server there is
// nothing to measure.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function ContentSection({ content }: ContentSectionProps) {
  const dict = useDict();
  const bodyId = useId();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [clampPx, setClampPx] = useState(CLAMP_LINES * FALLBACK_LINE_HEIGHT_PX);
  // Whether the full text is taller than the clamp — the control exists only then.
  const [overflowing, setOverflowing] = useState(false);

  const hasContent = Boolean(content?.trim());
  const html = hasContent ? renderMarkdown(content as string) : '';

  // Compare the text's full height with six lines of it. Re-measured when the
  // text changes and whenever its box changes size (a resize, a late image).
  useIsomorphicLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;

    const measure = () => {
      const lineHeight = Number.parseFloat(window.getComputedStyle(body).lineHeight);
      const limit =
        CLAMP_LINES * (Number.isFinite(lineHeight) && lineHeight > 0 ? lineHeight : FALLBACK_LINE_HEIGHT_PX);
      setClampPx(limit);
      // `scrollHeight` is the full height even while the box is clamped.
      setOverflowing(body.scrollHeight > limit + 1);
    };

    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (observer) {
      observer.observe(body);
      if (body.firstElementChild) observer.observe(body.firstElementChild);
    }
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [html]);

  if (!hasContent) {
    return null;
  }

  const clamped = overflowing && !expanded;

  return (
    <section className="mb-8 min-w-0 max-w-[760px]">
      <h2
        className="mb-4 text-[13px] font-semibold uppercase tracking-widest"
        style={{ color: 'var(--aq-text3)' }}
      >
        {dict.catalog.topicPage.contentTitle}
      </h2>
      <div
        className="rounded-[14px] border px-6 py-5"
        style={{
          background: 'var(--aq-bg2)',
          borderColor: 'var(--aq-border)',
          boxShadow: 'var(--aq-card-shadow, 0 2px 12px rgba(0,0,0,0.15))',
        }}
      >
        {/* Until measured, and while collapsed, the box is six lines tall at
            most; a short text is simply shorter than that. */}
        <div
          id={bodyId}
          ref={bodyRef}
          className={`prose prose-sm dark:prose-invert max-w-none break-words
            prose-h1:text-[22px] prose-h1:font-bold prose-h1:font-[family-name:var(--font-space-grotesk)] prose-h1:mt-6 prose-h1:mb-3
            prose-h2:text-[18px] prose-h2:font-bold prose-h2:font-[family-name:var(--font-space-grotesk)] prose-h2:mt-5 prose-h2:mb-2
            prose-h3:text-[15px] prose-h3:font-semibold prose-h3:font-[family-name:var(--font-space-grotesk)] prose-h3:mt-4 prose-h3:mb-2
            prose-em:text-[var(--aq-accent)]
            prose-blockquote:border-l-4 prose-blockquote:border-l-[var(--aq-accent)] prose-blockquote:bg-[var(--aq-bg3)] prose-blockquote:py-3 prose-blockquote:px-4 prose-blockquote:rounded-[6px] prose-blockquote:text-[var(--aq-text3)] prose-blockquote:not-italic
            ${expanded ? '' : 'overflow-hidden'}
            ${clamped ? '[mask-image:linear-gradient(to_bottom,black_60%,transparent)]' : ''}`}
          style={{
            color: 'var(--aq-text2)',
            maxHeight: expanded ? undefined : clampPx,
            '--tw-prose-body': 'var(--aq-text2)',
            '--tw-prose-headings': 'var(--aq-text1)',
            '--tw-prose-links': 'var(--aq-accent)',
            '--tw-prose-code': 'var(--aq-accent)',
            '--tw-prose-hr': 'var(--aq-border)',
          } as React.CSSProperties}
        >
          <div dangerouslySetInnerHTML={{ __html: html }} />
        </div>
        {overflowing && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => setExpanded((value) => !value)}
            className="mt-3 min-h-11 cursor-pointer rounded-[8px] text-[13px] font-semibold text-[var(--aq-accent)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aq-accent)]"
          >
            {expanded ? dict.catalog.topicPage.readLess : dict.catalog.topicPage.readMore}
          </button>
        )}
      </div>
    </section>
  );
}
