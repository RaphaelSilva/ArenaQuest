/**
 * A stored phone number, formatted for display (RFC 0031 §4).
 *
 * The profile stores digits only (`normalizePhone`). A Brazilian number —
 * `55`, a two-digit area code and eight or nine digits — reads
 * `+55 (11) 98765-4321`; any other number reads `+<digits>`, since no other
 * national grouping can be told from the digits alone. Nothing to show is `''`.
 *
 * Pure, and its output normalises back to the digits it was given, so a
 * formatted value left untouched in an input is not a change.
 */
export function formatPhone(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits === '') return '';

  const brazilian = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digits);
  if (brazilian) return `+55 (${brazilian[1]}) ${brazilian[2]}-${brazilian[3]}`;

  return `+${digits}`;
}
