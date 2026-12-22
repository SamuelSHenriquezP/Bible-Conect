import { useMemo, useState } from 'react';
import { BOOKS, type BookId } from '../../core/bible/books.ts';
import type { Passage } from '../../core/bible/passage.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import { BottomSheet } from './BottomSheet.tsx';
import styles from './PassagePicker.module.css';

interface PassagePickerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly current: Passage | null;
  readonly versification: Versification;
  readonly onSelect: (passage: Passage) => void;
}

type Step = 'book' | 'chapter' | 'verse';

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function PassagePicker({
  open,
  onClose,
  current,
  versification,
  onSelect,
}: PassagePickerProps) {
  const initialBook: BookId =
    current?.kind === 'verse'
      ? versification.refAt(current.verse).book
      : current?.kind === 'chapter'
        ? current.book
        : 'John';

  const [step, setStep] = useState<Step>('book');
  const [testament, setTestament] = useState<'OT' | 'NT'>('NT');
  const [query, setQuery] = useState('');
  const [pickedBook, setPickedBook] = useState<BookId>(initialBook);
  const [pickedChapter, setPickedChapter] = useState<number>(1);

  const filteredBooks = useMemo(() => {
    const q = normalizeSearch(query);
    if (q === '') {
      return BOOKS.filter((b) => b.testament === testament);
    }
    return BOOKS.filter((b) => {
      const es = esBooks[b.id];
      const hay = normalizeSearch(`${es.name} ${es.abbreviation} ${es.aliases.join(' ')}`);
      return hay.includes(q);
    });
  }, [query, testament]);

  const chapterCount = versification.chapterCountOf(pickedBook);
  const verseCount = versification.verseCountOf(pickedBook, pickedChapter) ?? 0;
  const bookLabel = esBooks[pickedBook].name;

  const handleClose = () => {
    setStep('book');
    setQuery('');
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title={
        step === 'book'
          ? 'Ir al pasaje'
          : step === 'chapter'
            ? bookLabel
            : `${bookLabel} ${String(pickedChapter)}`
      }
      subtitle={
        step === 'book'
          ? 'Selecciona libro, capítulo y versículo'
          : step === 'chapter'
            ? 'Elige un capítulo'
            : 'Elige un versículo o abre el capítulo completo'
      }
      expanded={step === 'book'}
    >
      {step === 'book' && (
        <>
          <div className={styles.searchRow}>
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Buscar libro (ej. Juan, Salmos, Isaías…)"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
              aria-label="Buscar libro bíblico"
            />
          </div>

          {query.trim() === '' && (
            <div className={styles.tabs} role="tablist" aria-label="Testamento">
              <button
                type="button"
                role="tab"
                aria-selected={testament === 'OT'}
                data-active={testament === 'OT'}
                className={styles.tab}
                onClick={() => {
                  setTestament('OT');
                }}
              >
                Antiguo Testamento
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={testament === 'NT'}
                data-active={testament === 'NT'}
                className={styles.tab}
                onClick={() => {
                  setTestament('NT');
                }}
              >
                Nuevo Testamento
              </button>
            </div>
          )}

          <div className={styles.bookList}>
            {filteredBooks.map((book) => {
              const es = esBooks[book.id];
              return (
                <button
                  key={book.id}
                  type="button"
                  className={styles.bookBtn}
                  data-selected={pickedBook === book.id}
                  onClick={() => {
                    setPickedBook(book.id);
                    const totalChapters = versification.chapterCountOf(book.id);
                    if (totalChapters === 1) {
                      setPickedChapter(1);
                      setStep('verse');
                    } else {
                      setStep('chapter');
                    }
                  }}
                >
                  <span>{es.name}</span>
                  <span className={styles.bookAbbr}>{es.abbreviation}</span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {step === 'chapter' && (
        <>
          <div className={styles.stepHeader}>
            <button
              type="button"
              className={styles.backBtn}
              onClick={() => {
                setStep('book');
              }}
            >
              ← Libros
            </button>
          </div>
          <div className={styles.numberGrid}>
            {Array.from({ length: chapterCount }, (_, index) => index + 1).map((chapter) => (
              <button
                key={chapter}
                type="button"
                className={styles.numberBtn}
                onClick={() => {
                  setPickedChapter(chapter);
                  setStep('verse');
                }}
              >
                {chapter}
              </button>
            ))}
          </div>
        </>
      )}

      {step === 'verse' && (
        <>
          <div className={styles.stepHeader}>
            <button
              type="button"
              className={styles.backBtn}
              onClick={() => {
                setStep(chapterCount === 1 ? 'book' : 'chapter');
              }}
            >
              ← {chapterCount === 1 ? 'Libros' : 'Capítulos'}
            </button>
            <button
              type="button"
              className={styles.wholeChapterBtn}
              onClick={() => {
                onSelect({ kind: 'chapter', book: pickedBook, chapter: pickedChapter });
                handleClose();
              }}
            >
              Capítulo {pickedChapter} completo
            </button>
          </div>
          <div className={styles.numberGrid}>
            {Array.from({ length: verseCount }, (_, index) => index + 1).map((verse) => (
              <button
                key={verse}
                type="button"
                className={styles.numberBtn}
                onClick={() => {
                  const idx = versification.indexOf({
                    book: pickedBook,
                    chapter: pickedChapter,
                    verse,
                  });
                  if (idx !== undefined) {
                    onSelect({ kind: 'verse', verse: idx });
                    handleClose();
                  }
                }}
              >
                {verse}
              </button>
            ))}
          </div>
        </>
      )}
    </BottomSheet>
  );
}
