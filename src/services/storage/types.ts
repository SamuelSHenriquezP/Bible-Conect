export type StudyPreset = 'simple' | 'contexto' | 'reflexivo' | 'libre';

export interface StudyMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly preset?: StudyPreset;
  readonly createdAt: string;
}

export type LinkType = 'cita_literal' | 'alusion' | 'eco_tematico' | 'paralelo' | 'contraste';
export type LinkConfidence = 'alta' | 'media' | 'baja';

export interface LinkExplanation {
  readonly tipo: LinkType;
  readonly resumen: string;
  readonly textoCompartido: string;
  readonly matizOriginal: string | null;
  readonly confianza: LinkConfidence;
}

export interface ExplanationRecord {
  /** Deterministic key: `${sourceOsis}|${targetOsis}|rv1909` */
  readonly key: string;
  readonly sourceRef: string;
  readonly targetRef: string;
  readonly translation: 'rv1909';
  readonly explanation: LinkExplanation;
  readonly thread?: readonly StudyMessage[];
  readonly contextIncluded?: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OriginalWordToken {
  readonly surface: string;
  readonly lemma: string;
  readonly root: string;
  readonly strongs: string;
  readonly transliteration: string;
  readonly pronunciationEs: string;
  readonly glossEs: string;
  readonly morphology?: string;
}

export interface WordDetailCard {
  readonly surface: string;
  readonly lemma: string;
  readonly root: string;
  readonly strongs: string;
  readonly transliteration: string;
  readonly pronunciationEs: string;
  readonly rootFamily: string;
  readonly contextNuance: string;
  readonly rv1909Bridge: string;
}

export interface LexiconRecord {
  /** Key: `${ref}|rv1909` for passage analysis, or `word|${strongs}|${ref}|rv1909` for a lemma card. */
  readonly key: string;
  readonly kind: 'passage' | 'lemma';
  readonly ref: string;
  readonly language: 'hebrew' | 'greek';
  readonly tokens?: readonly OriginalWordToken[];
  readonly detail?: WordDetailCard;
  readonly thread?: readonly StudyMessage[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type BookmarkKind = 'connection' | 'hebrew' | 'greek';

export interface BookmarkRecord {
  readonly id: string;
  readonly kind: BookmarkKind;
  readonly title: string;
  readonly ref: string;
  readonly targetRef?: string;
  readonly strongs?: string;
  readonly lemma?: string;
  readonly summary: string;
  readonly note: string;
  readonly thread: readonly StudyMessage[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StorageStats {
  readonly explanationsCount: number;
  readonly lexiconCount: number;
  readonly bookmarksCount: number;
  readonly estimatedBytes: number;
}
