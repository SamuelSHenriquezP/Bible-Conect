import { CANONICAL_VERSIFICATION } from '../../core/bible/versification.ts';
import type { BookId } from '../../core/bible/books.ts';
import type { VerseIndex } from '../../core/bible/verse-ref.ts';
import { getBookGenre } from '../../core/bible/genres.ts';

export const CONNECTION_LENS_IDS = [
  'all',
  'messianic',
  'christ',
  'revelation',
  'stories',
  'ot-nt',
  'law-epistles',
  'timeline-forward',
] as const;

export type ConnectionLensId = (typeof CONNECTION_LENS_IDS)[number];

export interface ConnectionLensInfo {
  readonly id: ConnectionLensId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
}

export const CONNECTION_LENSES: readonly ConnectionLensInfo[] = [
  {
    id: 'all',
    label: 'Todas las conexiones',
    shortLabel: 'Todas',
    description: 'Muestra toda la red de referencias según el umbral de votos.',
  },
  {
    id: 'messianic',
    label: 'Mesiánicas (Profecía y Cristo)',
    shortLabel: 'Mesiánicas',
    description: 'Puentes entre el Antiguo Testamento y los Evangelios o Hebreos.',
  },
  {
    id: 'christ',
    label: 'Conexiones de Cristo (Evangelios)',
    shortLabel: 'Cristo',
    description: 'Todos los vínculos conectados con Mateo, Marcos, Lucas y Juan.',
  },
  {
    id: 'revelation',
    label: 'Revelaciones y Apocalíptica',
    shortLabel: 'Revelaciones',
    description: 'Apocalipsis y cruces con Daniel, Ezequiel, Zacarías, Isaías y Joel.',
  },
  {
    id: 'stories',
    label: 'Conexiones entre historias',
    shortLabel: 'Historias',
    description: 'Relatos paralelos entre libros históricos, Evangelios y Hechos.',
  },
  {
    id: 'ot-nt',
    label: 'Puentes AT ↔ NT',
    shortLabel: 'AT ↔ NT',
    description: 'Únicamente conexiones que cruzan entre Antiguo y Nuevo Testamento.',
  },
  {
    id: 'law-epistles',
    label: 'Ley y Epístolas',
    shortLabel: 'Ley ↔ Cartas',
    description: 'Cómo las cartas del Nuevo Testamento citan e interpretan la Torá.',
  },
  {
    id: 'timeline-forward',
    label: 'Flujo de línea de tiempo',
    shortLabel: 'Línea temporal',
    description: 'Conexiones entre distintas épocas históricas de la Biblia (progresión temporal).',
  },
];

export const TIMELINE_ERA_IDS = [
  'all',
  'creation-patriarchs',
  'exodus-law',
  'conquest-judges',
  'united-kingdom',
  'divided-prophets',
  'exile-return',
  'life-of-christ',
  'early-church',
  'epistles',
  'consummation',
] as const;

export type TimelineEraId = (typeof TIMELINE_ERA_IDS)[number];

export interface TimelineEraInfo {
  readonly id: TimelineEraId;
  readonly ordinal: number;
  readonly label: string;
  readonly span: string;
  /** Signature opening OSIS reference for quick jump. */
  readonly startRef: string;
}

export const TIMELINE_ERAS: readonly TimelineEraInfo[] = [
  { id: 'all', ordinal: 0, label: 'Todas las épocas', span: 'Génesis – Apocalipsis', startRef: 'Gen.1' },
  { id: 'creation-patriarchs', ordinal: 1, label: '1. Creación y Patriarcas', span: 'Génesis, Job', startRef: 'Gen.1' },
  { id: 'exodus-law', ordinal: 2, label: '2. Éxodo y Ley', span: 'Éxodo – Deuteronomio', startRef: 'Exod.1' },
  { id: 'conquest-judges', ordinal: 3, label: '3. Conquista y Jueces', span: 'Josué – Rut', startRef: 'Josh.1' },
  { id: 'united-kingdom', ordinal: 4, label: '4. Reino Unido y Sabiduría', span: 'Samuel, Salmos, Proverbios…', startRef: 'Ps.1' },
  { id: 'divided-prophets', ordinal: 5, label: '5. Reino Dividido y Profetas', span: 'Reyes, Crónicas, Isaías – Sofonías', startRef: 'Isa.53' },
  { id: 'exile-return', ordinal: 6, label: '6. Exilio y Retorno', span: 'Ezequiel, Daniel, Esdras – Malaquías', startRef: 'Dan.7' },
  { id: 'life-of-christ', ordinal: 7, label: '7. Vida de Cristo', span: 'Mateo – Juan', startRef: 'John.1' },
  { id: 'early-church', ordinal: 8, label: '8. Iglesia Primitiva', span: 'Hechos', startRef: 'Acts.2' },
  { id: 'epistles', ordinal: 9, label: '9. Epístolas Apostólicas', span: 'Romanos – Judas', startRef: 'Rom.8' },
  { id: 'consummation', ordinal: 10, label: '10. Consumación', span: 'Apocalipsis', startRef: 'Rev.21' },
];

export function isConnectionLensId(value: string): value is ConnectionLensId {
  return (CONNECTION_LENS_IDS as readonly string[]).includes(value);
}

export function isTimelineEraId(value: string): value is TimelineEraId {
  return (TIMELINE_ERA_IDS as readonly string[]).includes(value);
}

// Bitmask flags per verse for O(1) filtering across all 344,799 cross-reference links.
const FLAG_OT = 1 << 0;
const FLAG_GOSPELS = 1 << 1;
const FLAG_HEBREWS = 1 << 2;
const FLAG_REVELATION = 1 << 3;
const FLAG_APOCALYPTIC = 1 << 4;
const FLAG_STORY = 1 << 5;
const FLAG_LAW = 1 << 6;
const FLAG_EPISTLES = 1 << 7;

const APOCALYPTIC_BOOKS: ReadonlySet<BookId> = new Set([
  'Dan',
  'Ezek',
  'Zech',
  'Isa',
  'Joel',
  'Rev',
]);

const STORY_BOOKS: ReadonlySet<BookId> = new Set([
  'Gen',
  'Exod',
  'Num',
  'Josh',
  'Judg',
  'Ruth',
  '1Sam',
  '2Sam',
  '1Kgs',
  '2Kgs',
  '1Chr',
  '2Chr',
  'Ezra',
  'Neh',
  'Esth',
  'Matt',
  'Mark',
  'Luke',
  'John',
  'Acts',
]);

function eraOrdinalOf(book: BookId, chapter: number): number {
  switch (book) {
    case 'Gen':
    case 'Job':
      return 1;
    case 'Exod':
    case 'Lev':
    case 'Num':
    case 'Deut':
      return 2;
    case 'Josh':
    case 'Judg':
    case 'Ruth':
      return 3;
    case '1Sam':
    case '2Sam':
    case '1Chr':
    case 'Ps':
    case 'Prov':
    case 'Eccl':
    case 'Song':
      return 4;
    case '1Kgs':
      return chapter <= 11 ? 4 : 5;
    case '2Chr':
      return chapter <= 9 ? 4 : 5;
    case '2Kgs':
    case 'Isa':
    case 'Jer':
    case 'Lam':
    case 'Hos':
    case 'Joel':
    case 'Amos':
    case 'Obad':
    case 'Jonah':
    case 'Mic':
    case 'Nah':
    case 'Hab':
    case 'Zeph':
      return 5;
    case 'Ezek':
    case 'Dan':
    case 'Ezra':
    case 'Neh':
    case 'Esth':
    case 'Hag':
    case 'Zech':
    case 'Mal':
      return 6;
    case 'Matt':
    case 'Mark':
    case 'Luke':
    case 'John':
      return 7;
    case 'Acts':
      return 8;
    case 'Rev':
      return 10;
    default:
      return 9;
  }
}

let cachedFlags: Uint8Array | null = null;
let cachedEras: Uint8Array | null = null;

function ensureTables(): { readonly flags: Uint8Array; readonly eras: Uint8Array } {
  if (cachedFlags !== null && cachedEras !== null) {
    return { flags: cachedFlags, eras: cachedEras };
  }
  const count = CANONICAL_VERSIFICATION.verseCount;
  const flags = new Uint8Array(count);
  const eras = new Uint8Array(count);

  for (let v = 0; v < count; v += 1) {
    const ref = CANONICAL_VERSIFICATION.refAt(v);
    const book = ref.book;
    const genre = getBookGenre(book);
    let mask = 0;
    if (genre.testament === 'OT') mask |= FLAG_OT;
    if (genre.id === 'gospels') mask |= FLAG_GOSPELS;
    if (book === 'Heb') mask |= FLAG_HEBREWS;
    if (book === 'Rev') mask |= FLAG_REVELATION;
    if (APOCALYPTIC_BOOKS.has(book)) mask |= FLAG_APOCALYPTIC;
    if (STORY_BOOKS.has(book)) mask |= FLAG_STORY;
    if (genre.id === 'law') mask |= FLAG_LAW;
    if (genre.id === 'pauline-epistles' || genre.id === 'general-epistles') mask |= FLAG_EPISTLES;
    flags[v] = mask;
    eras[v] = eraOrdinalOf(book, ref.chapter);
  }

  cachedFlags = flags;
  cachedEras = eras;
  return { flags, eras };
}

const ERA_ORDINAL_BY_ID: Readonly<Record<TimelineEraId, number>> = Object.fromEntries(
  TIMELINE_ERAS.map((e) => [e.id, e.ordinal]),
) as Record<TimelineEraId, number>;

/**
 * Compiles a fast O(1) predicate for a thematic lens and/or biblical timeline era.
 * Returns `null` when both are `'all'` so callers pay zero overhead in the default case.
 */
export function compileLensPredicate(
  lens: ConnectionLensId = 'all',
  era: TimelineEraId = 'all',
): ((from: VerseIndex, to: VerseIndex) => boolean) | null {
  if (lens === 'all' && era === 'all') {
    return null;
  }
  const { flags, eras } = ensureTables();
  const targetEra = ERA_ORDINAL_BY_ID[era];

  return (from: VerseIndex, to: VerseIndex): boolean => {
    const ea = eras[from] ?? 0;
    const eb = eras[to] ?? 0;
    if (targetEra !== 0 && ea !== targetEra && eb !== targetEra) {
      return false;
    }
    if (lens === 'all') {
      return true;
    }
    const fa = flags[from] ?? 0;
    const fb = flags[to] ?? 0;
    switch (lens) {
      case 'messianic':
        return (
          ((fa & FLAG_OT) !== 0 && (fb & (FLAG_GOSPELS | FLAG_HEBREWS)) !== 0) ||
          ((fb & FLAG_OT) !== 0 && (fa & (FLAG_GOSPELS | FLAG_HEBREWS)) !== 0)
        );
      case 'christ':
        return (fa & FLAG_GOSPELS) !== 0 || (fb & FLAG_GOSPELS) !== 0;
      case 'revelation':
        return (
          (fa & FLAG_REVELATION) !== 0 ||
          (fb & FLAG_REVELATION) !== 0 ||
          ((fa & FLAG_APOCALYPTIC) !== 0 && (fb & FLAG_APOCALYPTIC) !== 0 && ea !== eb)
        );
      case 'stories':
        return (fa & FLAG_STORY) !== 0 && (fb & FLAG_STORY) !== 0;
      case 'ot-nt':
        return ((fa & FLAG_OT) !== 0) !== ((fb & FLAG_OT) !== 0);
      case 'law-epistles':
        return (
          ((fa & FLAG_LAW) !== 0 && (fb & FLAG_EPISTLES) !== 0) ||
          ((fb & FLAG_LAW) !== 0 && (fa & FLAG_EPISTLES) !== 0)
        );
      case 'timeline-forward':
        return ea !== eb;
    }
  };
}
