import { describe, expect, it } from 'vitest';
import { verseIndex } from '../../test-utils/fixtures.ts';
import { compileLensPredicate } from './connection-lenses.ts';

const GEN_1_1 = verseIndex('Gen', 1, 1);
const EXOD_12_46 = verseIndex('Exod', 12, 46);
const ISA_53_5 = verseIndex('Isa', 53, 5);
const DAN_7_13 = verseIndex('Dan', 7, 13);
const JOHN_19_36 = verseIndex('John', 19, 36);
const ROM_4_3 = verseIndex('Rom', 4, 3);
const HEB_9_12 = verseIndex('Heb', 9, 12);
const REV_1_7 = verseIndex('Rev', 1, 7);

describe('compileLensPredicate', () => {
  it('returns null when lens and era are both all', () => {
    expect(compileLensPredicate('all', 'all')).toBeNull();
  });

  it('matches messianic links between OT and Gospels/Hebrews', () => {
    const passes = compileLensPredicate('messianic', 'all');
    expect(passes).not.toBeNull();
    expect(passes?.(ISA_53_5, JOHN_19_36)).toBe(true);
    expect(passes?.(EXOD_12_46, HEB_9_12)).toBe(true);
    expect(passes?.(GEN_1_1, ROM_4_3)).toBe(false);
  });

  it('matches christ links touching the Gospels', () => {
    const passes = compileLensPredicate('christ', 'all');
    expect(passes?.(JOHN_19_36, EXOD_12_46)).toBe(true);
    expect(passes?.(DAN_7_13, REV_1_7)).toBe(false);
  });

  it('matches revelation/apocalyptic links', () => {
    const passes = compileLensPredicate('revelation', 'all');
    expect(passes?.(DAN_7_13, REV_1_7)).toBe(true);
    expect(passes?.(GEN_1_1, ROM_4_3)).toBe(false);
  });

  it('matches law-epistles links', () => {
    const passes = compileLensPredicate('law-epistles', 'all');
    expect(passes?.(GEN_1_1, ROM_4_3)).toBe(true);
    expect(passes?.(ISA_53_5, JOHN_19_36)).toBe(false);
  });

  it('filters by biblical timeline era', () => {
    const passes = compileLensPredicate('all', 'exile-return');
    expect(passes?.(DAN_7_13, REV_1_7)).toBe(true);
    expect(passes?.(GEN_1_1, JOHN_19_36)).toBe(false);
  });
});
