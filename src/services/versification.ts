import type { BookId } from '../core/bible/books.ts';
import type { VerseRef } from '../core/bible/verse-ref.ts';

export type ExternalVersificationScheme = 'kjv' | 'rv1909' | 'masoretic';

export interface VersificationMappingRule {
  readonly id: string;
  readonly book: BookId;
  readonly description: string;
  /** Canonical KJV range (inclusive). */
  readonly kjv: {
    readonly chapter: number;
    readonly startVerse: number;
    readonly endVerse: number;
  };
  /** Corresponding Masoretic Hebrew range (inclusive). */
  readonly masoretic: {
    readonly chapter: number;
    readonly startVerse: number;
    readonly endVerse: number;
  };
  /** Optional explicit verse delta (`masoreticVerse = kjvVerse + verseDelta`) when chapters match. */
  readonly verseDelta?: number;
}

/**
 * Psalms whose Hebrew Masoretic text counts the superscription (or a 2-verse superscription)
 * as verse 1 (or verses 1–2), shifting the rest of the psalm by +1 (or +2) compared to KJV/RV1909.
 */
export const PSALM_SUPERSCRIPTION_SHIFTS: Readonly<Record<number, number>> = {
  3: 1,
  4: 1,
  5: 1,
  6: 1,
  7: 1,
  8: 1,
  9: 1,
  12: 1,
  13: 1,
  18: 1,
  19: 1,
  20: 1,
  21: 1,
  22: 1,
  30: 1,
  31: 1,
  34: 1,
  36: 1,
  38: 1,
  39: 1,
  40: 1,
  41: 1,
  42: 1,
  44: 1,
  45: 1,
  46: 1,
  47: 1,
  48: 1,
  49: 1,
  51: 2,
  52: 2,
  53: 1,
  54: 2,
  55: 1,
  56: 1,
  57: 1,
  58: 1,
  59: 1,
  60: 2,
  61: 1,
  62: 1,
  63: 1,
  64: 1,
  65: 1,
  67: 1,
  68: 1,
  69: 1,
  70: 1,
  75: 1,
  76: 1,
  77: 1,
  80: 1,
  81: 1,
  83: 1,
  84: 1,
  85: 1,
  88: 1,
  89: 1,
  92: 1,
  102: 1,
  108: 1,
  140: 1,
  142: 1,
};

/**
 * Explicit, extensible chapter/verse mapping rules between canonical KJV (used by OpenBible.info,
 * STEPBible re-indexed data, and our normalized RV1909 dataset) and the Masoretic Hebrew text.
 */
export const KJV_TO_MASORETIC_RULES: readonly VersificationMappingRule[] = [
  {
    id: 'gen-31-55',
    book: 'Gen',
    description: 'Génesis 31:55 en KJV/RV1909 corresponde a Génesis 32:1 en el texto masorético.',
    kjv: { chapter: 31, startVerse: 55, endVerse: 55 },
    masoretic: { chapter: 32, startVerse: 1, endVerse: 1 },
  },
  {
    id: 'gen-32-1-32',
    book: 'Gen',
    description: 'Génesis 32:1–32 en KJV/RV1909 corresponde a 32:2–33 en el texto masorético.',
    kjv: { chapter: 32, startVerse: 1, endVerse: 32 },
    masoretic: { chapter: 32, startVerse: 2, endVerse: 33 },
    verseDelta: 1,
  },
  {
    id: 'exod-8-1-4',
    book: 'Exod',
    description: 'Éxodo 8:1–4 en KJV/RV1909 corresponde a Éxodo 7:26–29 en el texto masorético.',
    kjv: { chapter: 8, startVerse: 1, endVerse: 4 },
    masoretic: { chapter: 7, startVerse: 26, endVerse: 29 },
  },
  {
    id: 'exod-8-5-32',
    book: 'Exod',
    description: 'Éxodo 8:5–32 en KJV/RV1909 corresponde a Éxodo 8:1–28 en el texto masorético.',
    kjv: { chapter: 8, startVerse: 5, endVerse: 32 },
    masoretic: { chapter: 8, startVerse: 1, endVerse: 28 },
    verseDelta: -4,
  },
  {
    id: 'joel-2-28-32',
    book: 'Joel',
    description: 'Joel 2:28–32 en KJV/RV1909 constituye el capítulo 3 (3:1–5) en el texto masorético.',
    kjv: { chapter: 2, startVerse: 28, endVerse: 32 },
    masoretic: { chapter: 3, startVerse: 1, endVerse: 5 },
  },
  {
    id: 'joel-3-1-21',
    book: 'Joel',
    description: 'Joel 3:1–21 en KJV/RV1909 corresponde a Joel 4:1–21 en el texto masorético.',
    kjv: { chapter: 3, startVerse: 1, endVerse: 21 },
    masoretic: { chapter: 4, startVerse: 1, endVerse: 21 },
  },
  {
    id: 'jonah-1-17',
    book: 'Jonah',
    description: 'Jonás 1:17 en KJV/RV1909 corresponde a Jonás 2:1 en el texto masorético.',
    kjv: { chapter: 1, startVerse: 17, endVerse: 17 },
    masoretic: { chapter: 2, startVerse: 1, endVerse: 1 },
  },
  {
    id: 'jonah-2-1-10',
    book: 'Jonah',
    description: 'Jonás 2:1–10 en KJV/RV1909 corresponde a Jonás 2:2–11 en el texto masorético.',
    kjv: { chapter: 2, startVerse: 1, endVerse: 10 },
    masoretic: { chapter: 2, startVerse: 2, endVerse: 11 },
    verseDelta: 1,
  },
  {
    id: 'mal-4-1-6',
    book: 'Mal',
    description: 'Malaquías 4:1–6 en KJV/RV1909 continúa como 3:19–24 en el texto masorético.',
    kjv: { chapter: 4, startVerse: 1, endVerse: 6 },
    masoretic: { chapter: 3, startVerse: 19, endVerse: 24 },
  },
];

export interface AdaptedReference {
  readonly ref: VerseRef;
  readonly scheme: ExternalVersificationScheme;
  readonly shifted: boolean;
  readonly note: string | null;
}

/**
 * Converts a canonical KJV reference to its Masoretic Hebrew equivalent, accounting for
 * Psalm superscriptions and known chapter/verse shifts (Genesis 31–32, Exodus 8, Joel, Jonah, Malachi).
 */
export function kjvToMasoretic(ref: VerseRef): AdaptedReference {
  if (ref.book === 'Ps') {
    const shift = PSALM_SUPERSCRIPTION_SHIFTS[ref.chapter];
    if (shift !== undefined) {
      return {
        ref: { book: 'Ps', chapter: ref.chapter, verse: ref.verse + shift },
        scheme: 'masoretic',
        shifted: true,
        note: `En el texto masorético el título del Salmo ${String(ref.chapter)} cuenta como ${shift === 1 ? 'v. 1' : 'vv. 1–2'} (+${String(shift)}).`,
      };
    }
  }

  for (const rule of KJV_TO_MASORETIC_RULES) {
    if (
      rule.book === ref.book &&
      rule.kjv.chapter === ref.chapter &&
      ref.verse >= rule.kjv.startVerse &&
      ref.verse <= rule.kjv.endVerse
    ) {
      const offset = ref.verse - rule.kjv.startVerse;
      return {
        ref: {
          book: rule.book,
          chapter: rule.masoretic.chapter,
          verse: rule.masoretic.startVerse + offset,
        },
        scheme: 'masoretic',
        shifted: true,
        note: rule.description,
      };
    }
  }

  return { ref, scheme: 'masoretic', shifted: false, note: null };
}

/**
 * Converts a Masoretic Hebrew reference back to canonical KJV coordinates.
 */
export function masoreticToKjv(ref: VerseRef): AdaptedReference {
  if (ref.book === 'Ps') {
    const shift = PSALM_SUPERSCRIPTION_SHIFTS[ref.chapter];
    if (shift !== undefined) {
      const kjvVerse = Math.max(1, ref.verse - shift);
      return {
        ref: { book: 'Ps', chapter: ref.chapter, verse: kjvVerse },
        scheme: 'kjv',
        shifted: true,
        note:
          ref.verse <= shift
            ? `El v. ${String(ref.verse)} hebreo corresponde al encabezamiento del Salmo ${String(ref.chapter)} en KJV/RV1909.`
            : `Ajustado desde numeración masorética (−${String(shift)} por encabezamiento del Salmo).`,
      };
    }
  }

  for (const rule of KJV_TO_MASORETIC_RULES) {
    if (
      rule.book === ref.book &&
      rule.masoretic.chapter === ref.chapter &&
      ref.verse >= rule.masoretic.startVerse &&
      ref.verse <= rule.masoretic.endVerse
    ) {
      const offset = ref.verse - rule.masoretic.startVerse;
      return {
        ref: {
          book: rule.book,
          chapter: rule.kjv.chapter,
          verse: rule.kjv.startVerse + offset,
        },
        scheme: 'kjv',
        shifted: true,
        note: rule.description,
      };
    }
  }

  return { ref, scheme: 'kjv', shifted: false, note: null };
}

/**
 * Maps between KJV and RV1909 coordinates. Our prepared `SpaRV.json` (RV1909) aligns 1:1 with
 * the 31,102 KJV verse slots; this function remains the single choke point if an alternate
 * Hebrew-numbered RV1909 source is ever plugged in.
 */
export function adaptReference(
  ref: VerseRef,
  from: ExternalVersificationScheme,
  to: ExternalVersificationScheme,
): AdaptedReference {
  if (from === to) {
    return { ref, scheme: to, shifted: false, note: null };
  }
  if (from === 'masoretic' && (to === 'kjv' || to === 'rv1909')) {
    const mapped = masoreticToKjv(ref);
    return { ...mapped, scheme: to };
  }
  if ((from === 'kjv' || from === 'rv1909') && to === 'masoretic') {
    return kjvToMasoretic(ref);
  }
  // kjv <-> rv1909 are 1:1 aligned in our normalized dataset.
  return { ref, scheme: to, shifted: false, note: null };
}
