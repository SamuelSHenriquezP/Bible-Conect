import { describe, expect, it } from 'vitest';
import { CANONICAL_VERSIFICATION } from '../core/bible/versification.ts';
import type { Translation } from '../translations/translation.ts';
import { extractVerseContextWindow } from './ai/contextWindow.ts';
import { adaptReference, kjvToMasoretic, masoreticToKjv } from './versification.ts';

function mockTranslation(): Translation {
  return {
    verseText: (index: number) => {
      const ref = CANONICAL_VERSIFICATION.refAt(index);
      return `Texto ${ref.book} ${String(ref.chapter)}:${String(ref.verse)}`;
    },
  } as unknown as Translation;
}

describe('versification adapter (KJV <-> RV1909 <-> Masoretic)', () => {
  it('shifts Psalm superscriptions (+1 and +2) and maps back accurately', () => {
    const ps51 = kjvToMasoretic({ book: 'Ps', chapter: 51, verse: 1 });
    expect(ps51.shifted).toBe(true);
    expect(ps51.ref).toEqual({ book: 'Ps', chapter: 51, verse: 3 });

    const back = masoreticToKjv({ book: 'Ps', chapter: 51, verse: 3 });
    expect(back.ref).toEqual({ book: 'Ps', chapter: 51, verse: 1 });
  });

  it('maps Joel 2:28-32, Malachi 4:1-6, Jonah 1:17 and Genesis 31:55 bidirectionally', () => {
    expect(kjvToMasoretic({ book: 'Joel', chapter: 2, verse: 28 }).ref).toEqual({
      book: 'Joel',
      chapter: 3,
      verse: 1,
    });
    expect(masoreticToKjv({ book: 'Joel', chapter: 3, verse: 5 }).ref).toEqual({
      book: 'Joel',
      chapter: 2,
      verse: 32,
    });

    expect(kjvToMasoretic({ book: 'Mal', chapter: 4, verse: 1 }).ref).toEqual({
      book: 'Mal',
      chapter: 3,
      verse: 19,
    });
    expect(masoreticToKjv({ book: 'Mal', chapter: 3, verse: 24 }).ref).toEqual({
      book: 'Mal',
      chapter: 4,
      verse: 6,
    });

    expect(kjvToMasoretic({ book: 'Jonah', chapter: 1, verse: 17 }).ref).toEqual({
      book: 'Jonah',
      chapter: 2,
      verse: 1,
    });
    expect(adaptReference({ book: 'Gen', chapter: 31, verse: 55 }, 'rv1909', 'masoretic').ref).toEqual({
      book: 'Gen',
      chapter: 32,
      verse: 1,
    });
  });

  it('leaves unshifted NT passages unchanged', () => {
    const res = adaptReference({ book: 'John', chapter: 19, verse: 30 }, 'kjv', 'masoretic');
    expect(res.shifted).toBe(false);
    expect(res.ref).toEqual({ book: 'John', chapter: 19, verse: 30 });
  });
});

describe('extractVerseContextWindow', () => {
  const translation = mockTranslation();

  it('clamps cleanly at chapter start (Gen 1:1)', () => {
    const idx = CANONICAL_VERSIFICATION.indexOf({ book: 'Gen', chapter: 1, verse: 1 })!;
    const win = extractVerseContextWindow(idx, CANONICAL_VERSIFICATION, translation, 2);
    expect(win.verses.map((v) => v.verseNumber)).toEqual([1, 2, 3]);
    expect(win.verses[0]?.isTarget).toBe(true);
  });

  it('clamps cleanly at chapter end (Ps 117:2)', () => {
    const idx = CANONICAL_VERSIFICATION.indexOf({ book: 'Ps', chapter: 117, verse: 2 })!;
    const win = extractVerseContextWindow(idx, CANONICAL_VERSIFICATION, translation, 3);
    expect(win.verses.map((v) => v.verseNumber)).toEqual([1, 2]);
    expect(win.verses[1]?.isTarget).toBe(true);
  });

  it('handles 1-chapter books safely (Jude 1:1 and Jude 1:25)', () => {
    const startIdx = CANONICAL_VERSIFICATION.indexOf({ book: 'Jude', chapter: 1, verse: 1 })!;
    const endIdx = CANONICAL_VERSIFICATION.indexOf({ book: 'Jude', chapter: 1, verse: 25 })!;
    expect(
      extractVerseContextWindow(startIdx, CANONICAL_VERSIFICATION, translation, 2).verses.map(
        (v) => v.verseNumber,
      ),
    ).toEqual([1, 2, 3]);
    expect(
      extractVerseContextWindow(endIdx, CANONICAL_VERSIFICATION, translation, 2).verses.map(
        (v) => v.verseNumber,
      ),
    ).toEqual([23, 24, 25]);
  });
});
