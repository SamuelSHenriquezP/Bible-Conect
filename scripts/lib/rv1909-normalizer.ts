/**
 * Conservative orthography normalizer for Reina-Valera 1909 (public domain).
 *
 * Updates strictly the obsolete 1909 tildes on standalone words without altering classical
 * vocabulary, grammar, or modern Spanish diacritics (`él`, `tú`, `mí`, `sí`, `sé`, `dé`, `té`,
 * `más`, `aún`).
 */

export interface NormalizationReplacement {
  readonly from: string;
  readonly to: string;
}

const WORD_REPLACEMENTS: readonly NormalizationReplacement[] = [
  { from: 'á', to: 'a' },
  { from: 'é', to: 'e' },
  { from: 'ó', to: 'o' },
  { from: 'fué', to: 'fue' },
  { from: 'fuí', to: 'fui' },
  { from: 'dió', to: 'dio' },
  { from: 'vió', to: 'vio' },
  { from: 'ví', to: 'vi' },
  { from: 'fé', to: 'fe' },
  { from: 'tí', to: 'ti' },
];

const REPLACEMENT_MAP = new Map<string, string>();
for (const { from, to } of WORD_REPLACEMENTS) {
  REPLACEMENT_MAP.set(from, to);
  // Capitalized initial variant (e.g., `Fué` -> `Fue`, `Á` -> `A`).
  const capFrom = (from[0] ?? '').toUpperCase() + from.slice(1);
  const capTo = (to[0] ?? '').toUpperCase() + to.slice(1);
  REPLACEMENT_MAP.set(capFrom, capTo);
  // All-caps variant (e.g., `FUÉ` -> `FUE`).
  REPLACEMENT_MAP.set(from.toUpperCase(), to.toUpperCase());
}

// Unicode-aware word boundaries: matches only standalone tokens surrounded by non-letter/mark/digit characters.
const TARGET_TOKENS = [...REPLACEMENT_MAP.keys()].sort((a, b) => b.length - a.length);
const NORMALIZE_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}\\p{N}_])(${TARGET_TOKENS.join('|')})(?![\\p{L}\\p{M}\\p{N}_])`,
  'gu',
);

export interface NormalizationExample {
  readonly ref: string;
  readonly before: string;
  readonly after: string;
}

export interface NormalizationAudit {
  readonly totalReplacements: number;
  readonly touchedVerses: number;
  readonly countsByWord: Record<string, number>;
  readonly examples: readonly NormalizationExample[];
}

export function normalizeRv1909Text(text: string): {
  readonly text: string;
  readonly replacements: readonly { readonly from: string; readonly to: string }[];
} {
  const replacements: { from: string; to: string }[] = [];
  const normalized = text.replace(NORMALIZE_PATTERN, (match) => {
    const replacement = REPLACEMENT_MAP.get(match);
    if (replacement === undefined) {
      return match;
    }
    replacements.push({ from: match, to: replacement });
    return replacement;
  });
  return { text: normalized, replacements };
}

export function normalizeRv1909Verses(
  verses: readonly { readonly ref: string; readonly text: string }[],
  maxExamples = 12,
): { readonly texts: readonly string[]; readonly audit: NormalizationAudit } {
  const countsByWord: Record<string, number> = {};
  const examples: NormalizationExample[] = [];
  const texts: string[] = [];
  let totalReplacements = 0;
  let touchedVerses = 0;

  for (const entry of verses) {
    const { text, replacements } = normalizeRv1909Text(entry.text);
    texts.push(text);
    if (replacements.length > 0) {
      touchedVerses += 1;
      totalReplacements += replacements.length;
      for (const { from } of replacements) {
        const key = from.toLowerCase();
        countsByWord[key] = (countsByWord[key] ?? 0) + 1;
      }
      if (examples.length < maxExamples) {
        examples.push({ ref: entry.ref, before: entry.text, after: text });
      }
    }
  }

  return {
    texts,
    audit: {
      totalReplacements,
      touchedVerses,
      countsByWord,
      examples,
    },
  };
}
