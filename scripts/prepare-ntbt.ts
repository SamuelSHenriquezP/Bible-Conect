import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { BOOKS } from '../src/core/bible/books.ts';
import { CANONICAL_VERSIFICATION } from '../src/core/bible/versification.ts';
import { DATASET_SCHEMA_VERSION, type TranslationTextFile } from '../src/core/datasets/formats.ts';
import { translationDatasetPath } from '../src/core/datasets/paths.ts';

interface NtbtRawVerse {
  readonly numero: number;
  readonly texto: string;
  readonly titulo?: string;
  readonly subtitulo?: string;
  readonly nota?: string;
}

interface NtbtRawChapter {
  readonly numero: number;
  readonly versiculos: readonly NtbtRawVerse[];
}

interface NtbtRawBook {
  readonly codigo: string;
  readonly nombre: string;
  readonly intro?: string;
  readonly capitulos: readonly NtbtRawChapter[];
}

interface NtbtRawFile {
  readonly schema?: number;
  readonly version?: string;
  readonly edicion?: string;
  readonly idioma?: string;
  readonly atribucion?: string;
  readonly identificacion?: string;
  readonly fecha_corte?: string;
  readonly libros: readonly NtbtRawBook[];
}

export interface NtbtVerseNoteEntry {
  readonly titulo?: string;
  readonly subtitulo?: string;
  readonly nota: string;
}

export interface NtbtBookNotesFile {
  readonly bookId: string;
  readonly name: string;
  readonly edition: string;
  readonly attribution: string;
  readonly intro?: string;
  readonly verses: Readonly<Record<string, NtbtVerseNoteEntry>>;
}

const ROOT = process.cwd();
const DEFAULT_OUTPUT = resolve(ROOT, 'public', translationDatasetPath('ntbt'));
const DEFAULT_NOTES_DIR = resolve(ROOT, 'public', 'data', 'notes', 'ntbt');

export function resolveNtbtInputPath(cliArg?: string): string {
  const candidates = [
    cliArg ? resolve(ROOT, cliArg) : null,
    resolve(ROOT, 'data/raw/ntbt.json.gz'),
    resolve(ROOT, 'data-local/NTBT.json'),
    resolve(ROOT, 'NTBT.json'),
    resolve(ROOT, 'data/raw/NTBT.json'),
  ].filter((candidate): candidate is string => candidate !== null);

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'No se encontró NTBT.json ni data/raw/ntbt.json.gz. Coloca NTBT.json en la raíz o en data/raw/ntbt.json.gz.',
  );
}

export function prepareNtbt(
  inputPath = resolveNtbtInputPath(process.argv[2]),
  outputPath = DEFAULT_OUTPUT,
  notesDir = DEFAULT_NOTES_DIR,
): TranslationTextFile {
  const rawBuffer = readFileSync(inputPath);
  const sha256 = createHash('sha256').update(rawBuffer).digest('hex');
  const jsonText = inputPath.endsWith('.gz')
    ? gunzipSync(rawBuffer).toString('utf8')
    : rawBuffer.toString('utf8');
  const parsed = JSON.parse(jsonText) as NtbtRawFile;

  if (!Array.isArray(parsed.libros) || parsed.libros.length !== BOOKS.length) {
    throw new Error(
      `NTBT.json: se esperaban ${String(BOOKS.length)} libros y se encontraron ${String(parsed.libros?.length ?? 0)}.`,
    );
  }

  mkdirSync(notesDir, { recursive: true });

  const texts: string[] = [];
  const mergedExtras: string[] = [];
  let totalNotes = 0;

  for (let bookIdx = 0; bookIdx < BOOKS.length; bookIdx += 1) {
    const book = BOOKS[bookIdx];
    const ntbtBook = parsed.libros[bookIdx];
    if (!book || !ntbtBook) {
      throw new Error(`Libro faltante en índice ${String(bookIdx)}.`);
    }

    const expectedChapters = CANONICAL_VERSIFICATION.chapterCountOf(book.id);
    if (ntbtBook.capitulos.length !== expectedChapters) {
      throw new Error(
        `Desfase de capítulos en ${book.id}: NTBT tiene ${String(ntbtBook.capitulos.length)}, KJV espera ${String(expectedChapters)}.`,
      );
    }

    const bookNotes: Record<string, NtbtVerseNoteEntry> = {};

    for (let chIdx = 0; chIdx < expectedChapters; chIdx += 1) {
      const chapterNumber = chIdx + 1;
      const expectedVerses = CANONICAL_VERSIFICATION.verseCountOf(book.id, chapterNumber) ?? 0;
      const ntbtChapter = ntbtBook.capitulos[chIdx];
      if (!ntbtChapter) {
        throw new Error(`Capítulo faltante: ${book.id} ${String(chapterNumber)}.`);
      }

      const byVerse = new Map<number, NtbtRawVerse>();
      const extraVerses: NtbtRawVerse[] = [];
      for (const v of ntbtChapter.versiculos) {
        if (v.numero >= 1 && v.numero <= expectedVerses) {
          byVerse.set(v.numero, v);
        } else if (v.numero > expectedVerses) {
          extraVerses.push(v);
        }
      }

      for (let verseNumber = 1; verseNumber <= expectedVerses; verseNumber += 1) {
        const current = byVerse.get(verseNumber);
        let verseText = current?.texto.trim() ?? '';
        let noteHtml = current?.nota?.trim() ?? '';

        // Fold any trailing split verses (e.g. Ps 47:10 -> Ps 47:9, 3John 1:15 -> 3John 1:14)
        // into the chapter's final KJV slot so every verse aligns 1:1 with the 31,102 index.
        if (verseNumber === expectedVerses && extraVerses.length > 0) {
          extraVerses.sort((a, b) => a.numero - b.numero);
          for (const extra of extraVerses) {
            const extraText = extra.texto.trim();
            if (extraText) {
              verseText = verseText ? `${verseText} ${extraText}` : extraText;
            }
            const extraNote = extra.nota?.trim();
            if (extraNote) {
              const heading = `<h3>Versículo ${String(extra.numero)} (numeración NTBT)</h3>`;
              noteHtml = noteHtml ? `${noteHtml}\n${heading}${extraNote}` : `${heading}${extraNote}`;
            }
            mergedExtras.push(`${book.id}.${String(chapterNumber)}.${String(extra.numero)}`);
          }
        }

        texts.push(verseText);

        if (noteHtml) {
          const entry: NtbtVerseNoteEntry = {
            ...(current?.titulo?.trim() ? { titulo: current.titulo.trim() } : {}),
            ...(current?.subtitulo?.trim() ? { subtitulo: current.subtitulo.trim() } : {}),
            nota: noteHtml,
          };
          bookNotes[`${String(chapterNumber)}.${String(verseNumber)}`] = entry;
          totalNotes += 1;
        }
      }
    }

    const bookNotesFile: NtbtBookNotesFile = {
      bookId: book.id,
      name: ntbtBook.nombre,
      edition: parsed.edicion ?? 'estudio',
      attribution:
        parsed.atribucion?.replace(/\s+/g, ' ').trim() ??
        'BibliaTodo Bible Society (https://www.bibliatodo.org/es/ntbt/)',
      ...(ntbtBook.intro?.trim() ? { intro: ntbtBook.intro.trim() } : {}),
      verses: bookNotes,
    };

    writeFileSync(resolve(notesDir, `${book.id}.json`), JSON.stringify(bookNotesFile));
  }

  if (texts.length !== CANONICAL_VERSIFICATION.verseCount) {
    throw new Error(
      `Total de versículos inesperado en NTBT: ${String(texts.length)} (se esperaban ${String(CANONICAL_VERSIFICATION.verseCount)}).`,
    );
  }

  const snapshotDate = parsed.fecha_corte ?? '2026-12-29';
  const dataset: TranslationTextFile = {
    format: 'translation-text',
    schemaVersion: DATASET_SCHEMA_VERSION,
    versification: 'kjv',
    translationId: 'ntbt',
    license: {
      name: 'BibliaTodo Bible Society',
      url: 'https://www.bibliatodo.org/es/ntbt/',
    },
    attribution:
      'Scripture text and study notes: Nueva Traducción BibliaTodo (Estudio) (NTBT), BibliaTodo Bible Society, https://www.bibliatodo.org/es/ntbt/.',
    provenance: {
      url: 'https://www.bibliatodo.org/es/ntbt/',
      sha256,
      retrievedAt: snapshotDate,
      snapshotDate,
    },
    notices:
      mergedExtras.length > 0
        ? [
            {
              level: 'info',
              message: `Versificación alineada al esquema KJV: ${String(mergedExtras.length)} versículos finales divididos se unieron a su versículo anterior.`,
              count: mergedExtras.length,
              examples: mergedExtras,
            },
          ]
        : [],
    verses: texts,
  };

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(dataset));

  console.log('\n=== Preparación NTBT (Estudio) ===');
  console.log(`Entrada: ${inputPath}`);
  console.log(`Texto:   ${outputPath} (${String(texts.length)} versículos)`);
  console.log(`Notas:   ${notesDir} (${String(BOOKS.length)} libros, ${String(totalNotes)} notas)`);
  if (mergedExtras.length > 0) {
    console.log(`Versículos alineados a KJV: ${mergedExtras.join(', ')}`);
  }
  console.log('==================================\n');

  return dataset;
}

const isDirectRun = process.argv[1]?.endsWith('prepare-ntbt.ts');
if (isDirectRun) {
  prepareNtbt();
}
