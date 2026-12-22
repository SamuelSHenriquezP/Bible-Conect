import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { BOOKS } from '../src/core/bible/books.ts';
import { CANONICAL_VERSIFICATION } from '../src/core/bible/versification.ts';
import { DATASET_SCHEMA_VERSION, type TranslationTextFile } from '../src/core/datasets/formats.ts';
import { translationDatasetPath } from '../src/core/datasets/paths.ts';
import { normalizeRv1909Verses } from './lib/rv1909-normalizer.ts';

interface SpaRvVerse {
  readonly verse: number;
  readonly text: string;
}

interface SpaRvChapter {
  readonly chapter: number;
  readonly verses: readonly SpaRvVerse[];
}

interface SpaRvBook {
  readonly name: string;
  readonly chapters: readonly SpaRvChapter[];
}

interface SpaRvFile {
  readonly translation?: string;
  readonly books: readonly SpaRvBook[];
}

const ROOT = process.cwd();
const DEFAULT_INPUT = resolve(ROOT, 'data-local/SpaRV.json');
const FALLBACK_INPUT = resolve(ROOT, 'data/raw/SpaRV.json');
const OUTPUT_PATH = resolve(ROOT, 'public', translationDatasetPath('rv1909'));

function resolveInputPath(): string {
  const cliArg = process.argv[2];
  if (cliArg) {
    return resolve(ROOT, cliArg);
  }
  if (existsSync(DEFAULT_INPUT)) {
    return DEFAULT_INPUT;
  }
  if (existsSync(FALLBACK_INPUT)) {
    return FALLBACK_INPUT;
  }
  throw new Error(
    `No se encontró SpaRV.json. Coloca el archivo Reina-Valera 1909 en data-local/SpaRV.json.`,
  );
}

export function prepareRv1909(inputPath = resolveInputPath(), outputPath = OUTPUT_PATH): void {
  const rawBuffer = readFileSync(inputPath);
  const sha256 = createHash('sha256').update(rawBuffer).digest('hex');
  const parsed = JSON.parse(rawBuffer.toString('utf8')) as SpaRvFile;

  if (!Array.isArray(parsed.books) || parsed.books.length !== BOOKS.length) {
    throw new Error(
      `SpaRV.json: se esperaban ${String(BOOKS.length)} libros y se encontraron ${String(parsed.books.length)}.`,
    );
  }

  const orderedEntries: { ref: string; text: string }[] = [];
  for (let bookIdx = 0; bookIdx < BOOKS.length; bookIdx += 1) {
    const book = BOOKS[bookIdx];
    const rvBook = parsed.books[bookIdx];
    if (!book || !rvBook) {
      throw new Error(`Libro faltante en índice ${String(bookIdx)}.`);
    }
    const expectedChapters = CANONICAL_VERSIFICATION.chapterCountOf(book.id);
    if (rvBook.chapters.length !== expectedChapters) {
      throw new Error(
        `Desfase de capítulos en ${book.id}: RV1909 tiene ${String(rvBook.chapters.length)}, KJV espera ${String(expectedChapters)}.`,
      );
    }

    for (let chIdx = 0; chIdx < expectedChapters; chIdx += 1) {
      const chapterNumber = chIdx + 1;
      const expectedVerses = CANONICAL_VERSIFICATION.verseCountOf(book.id, chapterNumber) ?? 0;
      const rvChapter = rvBook.chapters[chIdx];
      if (!rvChapter) {
        throw new Error(`Capítulo faltante: ${book.id} ${String(chapterNumber)}.`);
      }
      const byVerse = new Map<number, string>();
      for (const v of rvChapter.verses) {
        byVerse.set(v.verse, v.text.trim());
      }
      for (let verseNumber = 1; verseNumber <= expectedVerses; verseNumber += 1) {
        const text = byVerse.get(verseNumber) ?? '';
        orderedEntries.push({
          ref: `${book.id}.${String(chapterNumber)}.${String(verseNumber)}`,
          text,
        });
      }
    }
  }

  if (orderedEntries.length !== CANONICAL_VERSIFICATION.verseCount) {
    throw new Error(
      `Total de versículos inesperado: ${String(orderedEntries.length)} (se esperaban ${String(CANONICAL_VERSIFICATION.verseCount)}).`,
    );
  }

  const { texts, audit } = normalizeRv1909Verses(orderedEntries, 10);

  const dataset: TranslationTextFile = {
    format: 'translation-text',
    schemaVersion: DATASET_SCHEMA_VERSION,
    versification: 'kjv',
    translationId: 'rv1909',
    license: {
      name: 'Dominio público',
      url: 'https://es.wikipedia.org/wiki/Reina-Valera#Reina-Valera_1909',
      publicDomain: true,
    },
    attribution:
      'Texto bíblico: Reina-Valera 1909 (dominio público). Normalización ortográfica conservadora de tildes arcaicas (á, é, ó, fué, fuí, dió, vió, ví, fé, tí) sin alterar vocabulario ni gramática.',
    provenance: {
      url: 'local://data-local/SpaRV.json',
      sha256,
      retrievedAt: new Date().toISOString().slice(0, 10),
      snapshotDate: '1909-01-01',
    },
    notices: [
      {
        level: 'info',
        message: `Normalización ortográfica conservadora aplicada: ${String(audit.totalReplacements)} reemplazos en ${String(audit.touchedVerses)} versículos.`,
        count: audit.totalReplacements,
        examples: audit.examples.slice(0, 5).map((ex) => ex.ref),
      },
    ],
    verses: texts,
  };

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(dataset));

  console.log('\n=== Auditoría de normalización RV1909 ===');
  console.log(`Entrada: ${inputPath}`);
  console.log(`Salida:  ${outputPath}`);
  console.log(`Versículos escritos: ${String(texts.length)}`);
  console.log(`Versículos modificados: ${String(audit.touchedVerses)}`);
  console.log(`Total de reemplazos: ${String(audit.totalReplacements)}`);
  console.log('\nConteo por palabra:');
  const sortedWords = Object.entries(audit.countsByWord).sort((a, b) => b[1] - a[1]);
  for (const [word, count] of sortedWords) {
    console.log(`  ${word.padEnd(6)} -> ${String(count)}`);
  }
  console.log('\nEjemplos (primeros 5):');
  for (const ex of audit.examples.slice(0, 5)) {
    console.log(`  [${ex.ref}]`);
    console.log(`    Antes:   ${ex.before}`);
    console.log(`    Después: ${ex.after}`);
  }
  console.log('=========================================\n');
}

const isDirectRun = process.argv[1]?.endsWith('prepare-rv1909.ts');
if (isDirectRun) {
  prepareRv1909();
}
