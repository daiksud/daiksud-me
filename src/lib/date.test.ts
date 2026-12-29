import { describe, expect, it } from 'vitest';
import { formatDate, formatIsoDate } from './date';

describe('date formatting', () => {
  it('uses the same Asia/Tokyo calendar date for visible and machine-readable dates', () => {
    const date = new Date('2026-10-01T00:00:00+09:00');

    expect(formatDate(date)).toBe('2026年10月1日');
    expect(formatIsoDate(date)).toBe('2026-10-01');
  });

  it('keeps date-only inputs on the same calendar day', () => {
    const date = new Date('2026-10-01');

    expect(formatDate(date)).toBe('2026年10月1日');
    expect(formatIsoDate(date)).toBe('2026-10-01');
  });
  it('keeps the day before Tokyo midnight in Japanese and ISO dates', () => {
    const date = new Date('2026-09-30T14:59:59Z');

    expect(formatDate(date)).toBe('2026年9月30日');
    expect(formatIsoDate(date)).toBe('2026-09-30');
  });

  it.each([
    ['2026-12-31T14:59:59.999Z', '2026年12月31日', '2026-12-31'],
    ['2026-12-31T15:00:00.000Z', '2027年1月1日', '2027-01-01'],
  ])('rolls over the year at Tokyo midnight (%s)', (instant, visible, iso) => {
    const date = new Date(instant);
    expect(formatDate(date)).toBe(visible);
    expect(formatIsoDate(date)).toBe(iso);
  });
});
