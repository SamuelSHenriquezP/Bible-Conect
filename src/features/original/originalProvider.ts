import { getBook } from '../../core/bible/books.ts';
import { formatVerseRef } from '../../core/bible/reference-format.ts';
import type { VerseIndex } from '../../core/bible/verse-ref.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import { generateRawJson } from '../../services/ai/geminiClient.ts';
import {
  getLexicon,
  lemmaLexiconKey,
  passageLexiconKey,
  saveLexicon,
} from '../../services/storage/db.ts';
import type {
  LexiconRecord,
  OriginalWordToken,
  WordDetailCard,
} from '../../services/storage/types.ts';
import type { Translation } from '../../translations/translation.ts';
import type { OriginalWordsDataset } from '../../words/load-original-words.ts';

export type OriginalLanguage = 'hebrew' | 'greek';

export interface OriginalVerseAnalysis {
  readonly refOsis: string;
  readonly refLabel: string;
  readonly language: OriginalLanguage;
  readonly tokens: readonly OriginalWordToken[];
  readonly source: 'cache' | 'stepbible' | 'gemini';
}

/**
 * Decoupled provider interface for original-language text & lexical cards.
 * Today backed by STEPBible lemmas + on-demand Gemini cached in IndexedDB;
 * tomorrow replaceable by a full offline per-book morphological corpus without touching UI.
 */
export interface OriginalTextProvider {
  getCachedVerse(verse: VerseIndex, versification: Versification): Promise<OriginalVerseAnalysis | null>;
  getStepBiblePreview(
    verse: VerseIndex,
    versification: Versification,
    stepDataset: OriginalWordsDataset | null,
  ): OriginalVerseAnalysis;
  analyzeVerse(params: {
    readonly verse: VerseIndex;
    readonly versification: Versification;
    readonly translation: Translation;
    readonly stepDataset: OriginalWordsDataset | null;
    readonly signal?: AbortSignal | undefined;
  }): Promise<OriginalVerseAnalysis>;
  getWordDetail(params: {
    readonly token: OriginalWordToken;
    readonly refOsis: string;
    readonly refLabel: string;
    readonly rv1909Text: string;
    readonly language: OriginalLanguage;
    readonly signal?: AbortSignal | undefined;
  }): Promise<LexiconRecord>;
}

export function osisOfVerse(verse: VerseIndex, versification: Versification): string {
  const ref = versification.refAt(verse);
  return `${ref.book}.${String(ref.chapter)}.${String(ref.verse)}`;
}

export function languageOfVerse(verse: VerseIndex, versification: Versification): OriginalLanguage {
  const ref = versification.refAt(verse);
  return getBook(ref.book).testament === 'OT' ? 'hebrew' : 'greek';
}

/** Normalizes root/lemma string for matching words of the same shoresh or Greek lemma. */
export function normalizeRootKey(token: Pick<OriginalWordToken, 'root' | 'lemma' | 'strongs'>): string {
  if (token.strongs && token.strongs !== '—') {
    return token.strongs.toUpperCase();
  }
  const base = (token.root || token.lemma)
    .normalize('NFD')
    .replaceAll(/[\u0591-\u05C7\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return base;
}

class HybridStepGeminiProvider implements OriginalTextProvider {
  async getCachedVerse(
    verse: VerseIndex,
    versification: Versification,
  ): Promise<OriginalVerseAnalysis | null> {
    const refOsis = osisOfVerse(verse, versification);
    const refLabel = formatVerseRef(versification.refAt(verse), esBooks);
    const language = languageOfVerse(verse, versification);
    const cached = await getLexicon(passageLexiconKey(refOsis));
    if (cached?.tokens && cached.tokens.length > 0) {
      return {
        refOsis,
        refLabel,
        language,
        tokens: cached.tokens,
        source: 'cache',
      };
    }
    return null;
  }

  getStepBiblePreview(
    verse: VerseIndex,
    versification: Versification,
    stepDataset: OriginalWordsDataset | null,
  ): OriginalVerseAnalysis {
    const refOsis = osisOfVerse(verse, versification);
    const refLabel = formatVerseRef(versification.refAt(verse), esBooks);
    const language = languageOfVerse(verse, versification);
    const words = stepDataset?.index.wordsOf(verse) ?? [];
    const tokens: OriginalWordToken[] = words.map((w) => ({
      surface: w.lemma,
      lemma: w.lemma,
      root: w.lemma,
      strongs: w.strongs,
      transliteration: w.transliteration,
      pronunciationEs: w.transliteration,
      glossEs: w.gloss,
    }));
    return {
      refOsis,
      refLabel,
      language,
      tokens,
      source: 'stepbible',
    };
  }

  async analyzeVerse(params: {
    readonly verse: VerseIndex;
    readonly versification: Versification;
    readonly translation: Translation;
    readonly stepDataset: OriginalWordsDataset | null;
    readonly signal?: AbortSignal | undefined;
  }): Promise<OriginalVerseAnalysis> {
    const cached = await this.getCachedVerse(params.verse, params.versification);
    if (cached) {
      return cached;
    }

    const refOsis = osisOfVerse(params.verse, params.versification);
    const refLabel = formatVerseRef(params.versification.refAt(params.verse), esBooks);
    const language = languageOfVerse(params.verse, params.versification);
    const rvText = params.translation.verseText(params.verse);
    const stepWords = params.stepDataset?.index.wordsOf(params.verse) ?? [];
    const stepHints =
      stepWords.length > 0
        ? `\nLemas STEPBible verificados en este versículo: ${stepWords
            .map((w) => `${w.lemma} (${w.strongs}, ${w.transliteration}, "${w.gloss}")`)
            .join('; ')}`
        : '';

    const langLabel = language === 'hebrew' ? 'hebreo bíblico con niqqud completo' : 'griego koiné politónico';
    const prompt = `Analiza palabra por palabra el texto original en ${langLabel} de ${refLabel}.
Texto Reina-Valera 1909 normalizada: "${rvText}"${stepHints}

Devuelve EXCLUSIVAMENTE un objeto JSON válido con la clave "tokens" (array en orden original de lectura del versículo):
{
  "tokens": [
    {
      "surface": "palabra exacta en el texto original (${language === 'hebrew' ? 'con niqqud' : 'con acentos'})",
      "lemma": "forma de diccionario (lema)",
      "root": "${language === 'hebrew' ? 'raíz consonántica shoresh (ej. ברא)' : 'lema griego base'}",
      "strongs": "código Strong (ej. ${language === 'hebrew' ? 'H1254' : 'G3056'})",
      "transliteration": "transliteración académica breve",
      "pronunciationEs": "pronunciación aproximada para hispanohablante",
      "glossEs": "glosa concisa en español (1-3 palabras)",
      "morphology": "categoría gramatical breve en español"
    }
  ]
}`;

    const result = await generateRawJson<{ readonly tokens?: readonly OriginalWordToken[] }>({
      prompt,
      signal: params.signal,
    });

    const tokens = Array.isArray(result.tokens)
      ? result.tokens.filter((t) => typeof t.surface === 'string' && t.surface.trim() !== '')
      : [];

    const now = new Date().toISOString();
    await saveLexicon({
      key: passageLexiconKey(refOsis),
      kind: 'passage',
      ref: refOsis,
      language,
      tokens,
      createdAt: now,
      updatedAt: now,
    });

    return {
      refOsis,
      refLabel,
      language,
      tokens,
      source: 'gemini',
    };
  }

  async getWordDetail(params: {
    readonly token: OriginalWordToken;
    readonly refOsis: string;
    readonly refLabel: string;
    readonly rv1909Text: string;
    readonly language: OriginalLanguage;
    readonly signal?: AbortSignal | undefined;
  }): Promise<LexiconRecord> {
    const key = lemmaLexiconKey(params.token.strongs || params.token.lemma, params.refOsis);
    const cached = await getLexicon(key);
    if (cached?.detail) {
      return cached;
    }

    const langLabel = params.language === 'hebrew' ? 'hebreo bíblico' : 'griego koiné';
    const prompt = `Elabora una ficha léxica serena, rigurosa y breve en español sobre esta palabra en ${langLabel} dentro de ${params.refLabel}:
- Forma en el texto: ${params.token.surface}
- Lema: ${params.token.lemma}
- Raíz / Strong: ${params.token.root} (${params.token.strongs})
- Versículo en RV1909 normalizada: "${params.rv1909Text}"

No inventes etimologías ni mitos populares. Devuelve EXCLUSIVAMENTE JSON válido:
{
  "surface": "${params.token.surface}",
  "lemma": "${params.token.lemma}",
  "root": "${params.token.root}",
  "strongs": "${params.token.strongs}",
  "transliteration": "${params.token.transliteration}",
  "pronunciationEs": "pronunciación aproximada en español",
  "rootFamily": "raíz (shoresh) o familia verbal/léxica y su campo de sentido básico (1-2 frases)",
  "contextNuance": "matiz concreto que aporta en este versículo y escena (2-3 frases)",
  "rv1909Bridge": "por qué la RV1909 la tradujo así y qué matiz queda implícito o se pierde (1-2 frases)"
}`;

    const detail = await generateRawJson<WordDetailCard>({
      prompt,
      signal: params.signal,
    });

    const now = new Date().toISOString();
    const record: LexiconRecord = {
      key,
      kind: 'lemma',
      ref: params.refOsis,
      language: params.language,
      detail: {
        surface: detail.surface || params.token.surface,
        lemma: detail.lemma || params.token.lemma,
        root: detail.root || params.token.root,
        strongs: detail.strongs || params.token.strongs,
        transliteration: detail.transliteration || params.token.transliteration,
        pronunciationEs: detail.pronunciationEs || params.token.pronunciationEs,
        rootFamily: detail.rootFamily || 'Sin datos de familia léxica.',
        contextNuance: detail.contextNuance || params.token.glossEs,
        rv1909Bridge: detail.rv1909Bridge || 'Traducida de forma directa en la RV1909.',
      },
      thread: cached?.thread ?? [],
      createdAt: cached?.createdAt ?? now,
      updatedAt: now,
    };

    await saveLexicon(record);
    return record;
  }
}

export const defaultOriginalProvider: OriginalTextProvider = new HybridStepGeminiProvider();
