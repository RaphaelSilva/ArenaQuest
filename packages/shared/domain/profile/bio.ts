/**
 * Profile bio sanitiser (RFC 0031 section 4).
 *
 * Pure: no I/O, no environment read, no framework import. A bio is Markdown
 * that **other people read**, so two things the shared `sanitizeMarkdown` lets
 * through are removed on top of it:
 *
 * - **image syntax** — `![alt](url)` becomes its alt text. An image would make
 *   every viewer's browser call a host the author chose;
 * - **raw HTML tags** — the text between them is kept.
 *
 * The API stores the result and counts `PROFILE_BIO_MAX` on it; the web runs
 * the same function so its counter agrees with the server.
 */

import { sanitizeMarkdown } from '../../utils/sanitize-markdown';

// `<!-- … -->`, closed or not.
const HTML_COMMENT_RE = /<!--[\s\S]*?(?:-->|$)/g;
// `<b>`, `</b>`, `<img src=…>`, `<br/>`. The tag name must be followed by
// whitespace, `/` or `>`, so a Markdown autolink (`<https://…>`, `<a@b.c>`)
// is not a tag and survives.
const HTML_TAG_RE = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?\/?>/g;

// Alt text may hold one level of balanced brackets, as Markdown allows.
const ALT = String.raw`((?:[^\[\]]|\[[^\[\]]*\])*)`;
// `![alt](url "title")`, the destination holding one level of balanced parens.
const INLINE_IMAGE_RE = new RegExp(String.raw`!\[${ALT}\]\((?:[^()]|\([^()]*\))*\)`, 'g');
// `![alt][ref]` and `![alt][]`.
const REFERENCE_IMAGE_RE = new RegExp(String.raw`!\[${ALT}\]\[[^\]]*\]`, 'g');
// Whatever image opener is left (`![alt]` with a definition elsewhere, or a
// shape the two patterns above do not cover): without its `!` it is at most a
// link, which loads nothing until a reader clicks it.
const IMAGE_OPENER_RE = /!(?=\[)/g;

function pass(input: string): string {
  return sanitizeMarkdown(input)
    .replace(HTML_COMMENT_RE, '')
    .replace(HTML_TAG_RE, '')
    .replace(INLINE_IMAGE_RE, '$1')
    .replace(REFERENCE_IMAGE_RE, '$1')
    .replace(IMAGE_OPENER_RE, '');
}

/**
 * Sanitise a bio for storage: `sanitizeMarkdown`, image syntax to its alt text,
 * raw HTML tags removed, then trimmed.
 *
 * Runs to a fixed point: removing one construct can assemble another
 * (`<<b>script>`, `!<i></i>[x](url)`), and every pass that changes the text
 * shortens it, so the loop ends. The result is idempotent —
 * `sanitizeProfileBio(sanitizeProfileBio(x)) === sanitizeProfileBio(x)`.
 */
export function sanitizeProfileBio(input: string): string {
  let current = input;
  for (;;) {
    const next = pass(current);
    if (next === current) break;
    current = next;
  }
  return current.trim();
}
