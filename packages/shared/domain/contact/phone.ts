/**
 * Profile phone normalisation (RFC 0031 section 4).
 *
 * Pure: no I/O, no environment read, no framework import. Shared so the web
 * validates a phone with the function the API enforces.
 */

import { normalizeWhatsapp } from './whatsapp';

/**
 * Normalise a phone number to its digits, or `''` when it is not a plausible
 * number.
 *
 * It **is** `normalizeWhatsapp`'s rule — strip everything that is not a digit,
 * accept 10 to 15 digits — applied by calling it rather than restating it, so
 * the two can never accept different numbers. A profile may carry the number in
 * any readable form (`+55 (11) 98765-4321`); what is stored is `5511987654321`.
 */
export function normalizePhone(value: string | null | undefined): string {
  return normalizeWhatsapp(value ?? undefined);
}
