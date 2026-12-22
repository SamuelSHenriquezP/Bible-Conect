import type { VerseIndex } from '../../core/bible/verse-ref.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import type { Translation } from '../../translations/translation.ts';

export interface ContextVerse {
  readonly verseNumber: number;
  readonly text: string;
  readonly isTarget: boolean;
}

export interface PassageContextWindow {
  readonly heading: string;
  readonly verses: readonly ContextVerse[];
}

/**
 * Extracts `±radius` (default 2) surrounding verses within the same chapter from the local
 * RV1909 dataset, clamping safely at chapter start/end and 1-chapter books (Obadiah, Philemon,
 * 2 John, 3 John, Jude).
 */
export function extractVerseContextWindow(
  verseIndex: VerseIndex,
  versification: Versification,
  translation: Translation,
  radius = 2,
): PassageContextWindow {
  const ref = versification.refAt(verseIndex);
  const chapterRange = versification.chapterRange(ref.book, ref.chapter);
  const safeRadius = Math.max(1, Math.min(3, Math.floor(radius)));

  const start = chapterRange ? Math.max(chapterRange.start, verseIndex - safeRadius) : verseIndex;
  const end = chapterRange ? Math.min(chapterRange.end, verseIndex + safeRadius) : verseIndex;

  const verses: ContextVerse[] = [];
  for (let idx = start; idx <= end; idx += 1) {
    const currentRef = versification.refAt(idx);
    verses.push({
      verseNumber: currentRef.verse,
      text: translation.verseText(idx),
      isTarget: idx === verseIndex,
    });
  }

  const bookName = esBooks[ref.book].referenceName ?? esBooks[ref.book].name;
  const firstNum = verses[0]?.verseNumber ?? ref.verse;
  const lastNum = verses[verses.length - 1]?.verseNumber ?? ref.verse;
  const heading =
    firstNum === lastNum
      ? `${bookName} ${String(ref.chapter)}:${String(firstNum)}`
      : `${bookName} ${String(ref.chapter)}:${String(firstNum)}–${String(lastNum)}`;

  return { heading, verses };
}

export function formatContextWindowForPrompt(window: PassageContextWindow): string {
  const lines = window.verses.map(
    (v) => `${v.isTarget ? '→ ' : '  '}${String(v.verseNumber)}. ${v.text}`,
  );
  return `${window.heading} (RV1909):\n${lines.join('\n')}`;
}
