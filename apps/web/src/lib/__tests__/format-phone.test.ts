import { describe, expect, it } from 'vitest';
import { normalizePhone } from '@arenaquest/shared/domain/contact/phone';
import { formatPhone } from '../format-phone';

describe('formatPhone', () => {
  it('formats a Brazilian mobile number: 55, area code, nine digits', () => {
    expect(formatPhone('5511987654321')).toBe('+55 (11) 98765-4321');
  });

  it('formats a Brazilian landline: 55, area code, eight digits', () => {
    expect(formatPhone('551134567890')).toBe('+55 (11) 3456-7890');
  });

  it.each([
    ['another country', '14155552671', '+14155552671'],
    ['55 with too few digits', '55119876543', '+55119876543'],
    ['55 with too many digits', '55119876543210', '+55119876543210'],
  ])('shows %s as a plus and its digits', (_case, stored, shown) => {
    expect(formatPhone(stored)).toBe(shown);
  });

  it.each([null, undefined, '', '   '])('shows nothing for %j', (value) => {
    expect(formatPhone(value)).toBe('');
  });

  it('formats from the digits, whatever punctuation the value carries', () => {
    expect(formatPhone('+55 (11) 98765-4321')).toBe('+55 (11) 98765-4321');
  });

  it.each(['5511987654321', '551134567890', '14155552671', '351912345678'])(
    'normalises back to the stored digits: %s',
    (stored) => {
      expect(normalizePhone(formatPhone(stored))).toBe(stored);
    },
  );
});
