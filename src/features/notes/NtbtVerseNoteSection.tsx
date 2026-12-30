import { useEffect, useMemo, useState } from 'react';
import type { VerseRef } from '../../core/bible/verse-ref.ts';
import { ReadingIcon } from '../../shared/ui/icons.tsx';
import { PanelSection } from '../../visualizations/shared/components/PanelSection.tsx';
import {
  loadNtbtBookNotes,
  sanitizeNtbtHtml,
  type NtbtBookNotesFile,
} from './ntbtNotes.ts';
import styles from './NtbtVerseNoteSection.module.css';

interface NtbtVerseNoteSectionProps {
  readonly verseRef: VerseRef;
  /** 'panel' renders inside PassagePanel's collapsible PanelSection; 'inline' renders a compact <details>. */
  readonly variant?: 'panel' | 'inline';
}

function NtbtNoteBody({
  bookNotes,
  loading,
  failed,
  verseRef,
}: {
  readonly bookNotes: NtbtBookNotesFile | null;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly verseRef: VerseRef;
}) {
  const [showBookIntro, setShowBookIntro] = useState(false);

  const key = `${String(verseRef.chapter)}.${String(verseRef.verse)}`;
  const entry = bookNotes?.verses[key];

  const safeNoteHtml = useMemo(
    () => (entry?.nota ? sanitizeNtbtHtml(entry.nota) : ''),
    [entry?.nota],
  );
  const safeIntroHtml = useMemo(
    () => (showBookIntro && bookNotes?.intro ? sanitizeNtbtHtml(bookNotes.intro) : ''),
    [showBookIntro, bookNotes?.intro],
  );

  if (loading) {
    return <p className={styles.status}>Cargando nota de estudio NTBT…</p>;
  }
  if (failed || !bookNotes) {
    return (
      <p className={styles.status}>
        No se pudo cargar la nota de estudio para este libro. Comprueba tu conexión para descargarla y dejarla disponible offline.
      </p>
    );
  }
  if (!entry) {
    return <p className={styles.status}>Este versículo no tiene nota de estudio en NTBT.</p>;
  }

  return (
    <div className={styles.wrap}>
      {(entry.titulo || entry.subtitulo) && (
        <div className={styles.headings}>
          {entry.titulo && <p className={styles.titulo}>{entry.titulo}</p>}
          {entry.subtitulo && <p className={styles.subtitulo}>{entry.subtitulo}</p>}
        </div>
      )}

      <div
        className={styles.prose}
        lang="es"
        dangerouslySetInnerHTML={{ __html: safeNoteHtml }}
      />

      {bookNotes.intro && (
        <>
          <button
            type="button"
            className={styles.introToggle}
            onClick={() => {
              setShowBookIntro((prev) => !prev);
            }}
          >
            {showBookIntro
              ? `Ocultar introducción de ${bookNotes.name}`
              : `Ver introducción de ${bookNotes.name}`}
          </button>
          {showBookIntro && (
            <div
              className={`${styles.prose} ${styles.introBox}`}
              lang="es"
              dangerouslySetInnerHTML={{ __html: safeIntroHtml }}
            />
          )}
        </>
      )}

      <p className={styles.credit}>Notas de estudio · NTBT (BibliaTodo Bible Society)</p>
    </div>
  );
}

/**
 * Displays the NTBT study note for a tapped verse. Must ONLY be mounted when the active
 * translation is `ntbt` — other translations never fetch or show these notes.
 */
export function NtbtVerseNoteSection({
  verseRef,
  variant = 'panel',
}: NtbtVerseNoteSectionProps) {
  const [loaded, setLoaded] = useState<{
    readonly bookId: VerseRef['book'] | null;
    readonly data: NtbtBookNotesFile | null;
    readonly failed: boolean;
  }>({ bookId: null, data: null, failed: false });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    void loadNtbtBookNotes(verseRef.book, controller.signal).then((result) => {
      if (cancelled) {
        return;
      }
      setLoaded({
        bookId: verseRef.book,
        data: result,
        failed: result === null,
      });
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [verseRef.book]);

  const loading = loaded.bookId !== verseRef.book;
  const bookNotes = loading ? null : loaded.data;
  const failed = loading ? false : loaded.failed;

  if (variant === 'inline') {
    return (
      <details className={styles.inlineCard}>
        <summary className={styles.inlineSummary}>
          <span>Nota de estudio (NTBT)</span>
          <span>▾</span>
        </summary>
        <NtbtNoteBody
          bookNotes={bookNotes}
          loading={loading}
          failed={failed}
          verseRef={verseRef}
        />
      </details>
    );
  }

  return (
    <PanelSection
      id="ntbt-study-note"
      icon={ReadingIcon}
      title="Nota de estudio (NTBT)"
      description="Comentario exegético y contexto de la edición de estudio NTBT."
      defaultOpen={false}
    >
      <NtbtNoteBody
        bookNotes={bookNotes}
        loading={loading}
        failed={failed}
        verseRef={verseRef}
      />
    </PanelSection>
  );
}
