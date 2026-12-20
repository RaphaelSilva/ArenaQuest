import { describe, expect, it } from 'vitest';
import { normalizePhone } from './phone';
import { normalizeWhatsapp } from './whatsapp';

describe('normalizePhone', () => {
  it('stores a readable number as its digits', () => {
    expect(normalizePhone('+55 (11) 98765-4321')).toBe('5511987654321');
    expect(normalizePhone('5511987654321')).toBe('5511987654321');
  });

  it('accepts exactly 10 and exactly 15 digits', () => {
    expect(normalizePhone('1234567890')).toBe('1234567890');
    expect(normalizePhone('123456789012345')).toBe('123456789012345');
  });

  it('refuses 9 and 16 digits', () => {
    expect(normalizePhone('123456789')).toBe('');
    expect(normalizePhone('1234567890123456')).toBe('');
  });

  it('treats null, undefined, empty and digitless input as no number', () => {
    expect(normalizePhone(null)).toBe('');
    expect(normalizePhone(undefined)).toBe('');
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('   ')).toBe('');
    expect(normalizePhone('call me')).toBe('');
  });

  it('applies the rule normalizeWhatsapp applies', () => {
    for (const sample of ['+55 19 99999-1155', '123456789', '1234567890123456', '', 'abc', '(11) 98765-4321']) {
      expect(normalizePhone(sample)).toBe(normalizeWhatsapp(sample));
    }
  });
});
