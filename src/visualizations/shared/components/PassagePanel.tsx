import { Fragment, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { GENRES, getBookGenre } from '../../../core/bible/genres.ts';
import {
  chapterPassageOf,
  formatPassage,
  passageRange,
  toPassageOsisId,
  versePassage,
  type Passage,
} from '../../../core/bible/passage.ts';
import { formatVerseIndexRange, formatVerseRef } from '../../../core/bible/reference-format.ts';
import type { VerseIndex } from '../../../core/bible/verse-ref.ts';
import type { Versification } from '../../../core/bible/versification.ts';
import { elementAt } from '../../../core/lib/array.ts';
import {
  CloseIcon,
  CopiedIcon,
  CopyIcon,
  ExpandIcon,
  ExternalLinkIcon,
  GenresIcon,
  IncomingIcon,
  NextIcon,
  OutgoingIcon,
  ReadingIcon,
  PreviousIcon,
  ShareVerseIcon,
  type IconComponent,
} from '../../../shared/ui/icons.tsx';
import {
  EXTERNAL_SITE,
  externalPassageUrl,
  externalTranslationsFor,
  type ExternalTranslation,
} from '../../../translations/external-translations.ts';
import type { Translation } from '../../../translations/translation.ts';
import { verseTextOrNote } from '../../../translations/verse-text.ts';
import {
  collectConnections,
  groupByBook,
  landingNote,
  type Connection,
  type LandingNote,
} from '../connections.ts';
import type { LinkFilter } from '../link-filter.ts';
import { canCopy, copyQuote, quotePassage, type PassageQuote } from '../passage-quote.ts';
import { GENRE_COLORS, GENRE_HEX } from '../palette.ts';
import { OriginalWordsSection } from './OriginalWordsSection.tsx';
import { PanelSection } from './PanelSection.tsx';
import type { VizData } from '../viz-data.ts';
import { buildVerseShareRequest } from '../verse-share.ts';
import { openVerseShare } from './VerseShareDialog.tsx';
import { useLocalization, type Localization } from '../../../i18n/use-locale.tsx';
import { StudyThread } from '../../../features/companion/StudyThread.tsx';
import { requestExplainConnection } from '../../../features/explain/explainBus.ts';
import { NtbtVerseNoteSection } from '../../../features/notes/NtbtVerseNoteSection.tsx';
import { requestOpenOriginal } from '../../../features/shell/navigationBus.ts';
import {
  extractVerseContextWindow,
  formatContextWindowForPrompt,
} from '../../../services/ai/contextWindow.ts';
import { saveBookmark } from '../../../services/storage/db.ts';
import type { StudyMessage } from '../../../services/storage/types.ts';
import styles from './PassagePanel.module.css';

interface PassagePanelProps {
  readonly data: VizData;
  readonly passage: Passage;
  readonly filter: LinkFilter;
  /** Links that open the passage elsewhere, e.g. in another visualization. */
  readonly actions?: ReactNode;
  readonly onSelect: (passage: Passage) => void;
  readonly onClose: () => void;
  /**
   * A connection is pointed at (mouse) or focused (keyboard), or no longer is: the visualization
   * can show that one link, and the whole passage it points to.
   */
  readonly onPreview?: (connection: Connection | null) => void;
  /** A passage's address on the published site, for copied quotes. */
  readonly shareUrl: (passage: Passage) => string;
}

const INITIAL_ITEMS = 40;
/** How long the copy button shows that it copied. */
const COPIED_FEEDBACK_MS = 1600;

/**
 * Copies a verse or passage, in full, with its reference and link, e.g. to quote it in a
 * discussion. It shows on hover (on touch screens, always, dimmed), and not at all where the page
 * can't use the clipboard.
 */
function CopyQuoteButton({
  reference,
  quote,
}: {
  readonly reference: string;
  readonly quote: () => PassageQuote;
}) {
  const { t } = useLocalization();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setCopied(false);
    }, COPIED_FEEDBACK_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);
  if (!canCopy()) {
    return null;
  }
  return (
    <>
      <button
        type="button"
        className={styles.copy}
        data-copied={copied}
        aria-label={t('panel.copy')(reference)}
        title={t('panel.copy.title')}
        onClick={() => {
          void copyQuote(quote()).then(
            () => {
              setCopied(true);
            },
            () => undefined,
          );
        }}
      >
        {copied ? <CopiedIcon /> : <CopyIcon />}
      </button>
      <span className={styles.visuallyHidden} role="status">
        {copied ? t('panel.copied')(reference) : ''}
      </span>
    </>
  );
}

function neighbor(passage: Passage, step: -1 | 1, versification: Versification): Passage | null {
  const range = passageRange(passage, versification);
  const verse = step < 0 ? range.start - 1 : range.end + 1;
  if (!versification.isValidIndex(verse)) {
    return null;
  }
  return passage.kind === 'verse' ? versePassage(verse) : chapterPassageOf(verse, versification);
}

/** A linked passage longer than this shows its first verses, and how many more there are. */
const MAX_PASSAGE_VERSES = 12;

/**
 * The text a connection leads to, in full: a verse, or a passage's verses with their numbers (up
 * to `MAX_PASSAGE_VERSES`; a very long passage says how much more there is).
 */
function ConnectionText({
  translation,
  versification,
  start,
  end,
}: {
  readonly translation: Translation;
  readonly versification: Versification;
  readonly start: VerseIndex;
  readonly end: VerseIndex;
}) {
  const { t, books, n } = useLocalization();
  // The text is in the translation's language, which is not always the interface's: a reader
  // on a Portuguese interface may be reading the KJV. Saying so is what lets a screen reader
  // pronounce it, and a right-to-left text lay itself out.
  const lang = translation.manifest.language;
  const dir = translation.manifest.direction;
  if (start === end) {
    return (
      <span className={styles.snippet} lang={lang} dir={dir}>
        {verseTextOrNote(translation, start)}
      </span>
    );
  }
  const first = versification.refAt(start);
  const last = Math.min(end, start + MAX_PASSAGE_VERSES - 1);
  const verses = Array.from({ length: last - start + 1 }, (_, offset) => start + offset);
  const more = end - last;
  return (
    <span className={styles.snippet} lang={lang} dir={dir}>
      {verses.map((verse) => {
        const ref = versification.refAt(verse);
        const mark =
          ref.book !== first.book
            ? formatVerseRef(ref, books)
            : ref.chapter !== first.chapter
              ? `${String(ref.chapter)}:${String(ref.verse)}`
              : String(ref.verse);
        return (
          <Fragment key={verse}>
            <sup className={styles.verseMark}>{mark}</sup>
            {verseTextOrNote(translation, verse)}{' '}
          </Fragment>
        );
      })}
      {more > 0 && (
        <span className={styles.moreVerses}>{t('panel.moreVerses')(n(more), more)}</span>
      )}
    </span>
  );
}

/**
 * Sends the verse on as a picture. It shares the reveal of `CopyQuoteButton` — hover on a
 * pointer, always but quiet on a touch screen — because it is the same kind of thing in the
 * same place, and a second way of appearing would be a second thing to learn.
 */
function ShareVerseButton({
  reference,
  onShare,
}: {
  readonly reference: string;
  readonly onShare: () => void;
}) {
  const { t } = useLocalization();
  return (
    <button
      type="button"
      className={styles.share}
      aria-label={t('share.verse')(reference)}
      title={t('share.verse')(reference)}
      onClick={onShare}
    >
      <ShareVerseIcon />
    </button>
  );
}

/**
 * The passage in translations the app cannot include, one click away on bible.com.
 *
 * A block of its own under the app's own actions, kept apart from them because these leave the
 * app, and headed with the site they lead to, so that nobody takes them for texts the app
 * provides. Plain links in a new tab: nothing is fetched from the site, or sent to it, until one
 * is followed, and then `noreferrer` stops even this page's address from going along.
 */
function ReadElsewhere({
  passage,
  versification,
  translations,
}: {
  readonly passage: Passage;
  readonly versification: Versification;
  readonly translations: readonly ExternalTranslation[];
}) {
  const { t, books } = useLocalization();
  const labelId = useId();
  const reference = formatPassage(passage, versification, books);
  return (
    <div className={styles.elsewhere} role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.elsewhereLabel}>
        {t('panel.readElsewhere')(EXTERNAL_SITE)}
      </span>
      <span className={styles.elsewhereLinks}>
        {translations.map((translation) => {
          const name = t('panel.readElsewhere.link')(
            reference,
            translation.name,
            translation.abbreviation,
            EXTERNAL_SITE,
          );
          return (
            <a
              key={translation.id}
              className={styles.elsewhereLink}
              href={externalPassageUrl(translation, passage, versification)}
              target="_blank"
              rel="noreferrer"
              aria-label={name}
              // The full name on hover, for a reader who does not know the abbreviation. Not the
              // whole sentence, which a screen reader would then read twice.
              title={translation.name}
            >
              {translation.abbreviation}
              <ExternalLinkIcon />
            </a>
          );
        })}
      </span>
    </div>
  );
}

/**
 * Details of the focused passage: its text, where it connects (by genre) and every connection,
 * grouped by book. Every connection is a button that travels there, so nothing depends on hover.
 */
export function PassagePanel({
  data,
  passage,
  filter,
  actions,
  onSelect,
  onClose,
  onPreview,
  shareUrl,
}: PassagePanelProps) {
  const localization = useLocalization();
  const { t, books, genreName } = localization;
  const { versification, translation, crossReferences, verseGenres } = data;
  const connections = useMemo(
    () =>
      collectConnections(
        crossReferences.index,
        passageRange(passage, versification),
        filter,
        verseGenres,
      ),
    [crossReferences.index, passage, versification, filter, verseGenres],
  );
  const range = passageRange(passage, versification);
  const book = versification.bookAt(range.start);
  const genre = getBookGenre(book.id);
  const previous = neighbor(passage, -1, versification);
  const next = neighbor(passage, 1, versification);
  const isVerse = passage.kind === 'verse';
  const [scrolledDown, setScrolledDown] = useState(false);
  const [pinnedExpanded, setPinnedExpanded] = useState(false);
  const [pinnedDismissed, setPinnedDismissed] = useState(false);
  const [lastPreviewVerse, setLastPreviewVerse] = useState<VerseIndex | null>(null);
  const passageKey = toPassageOsisId(passage, versification);
  const [lastPassageKey, setLastPassageKey] = useState(passageKey);

  // Reset scroll/pinned state cleanly when switching to a different passage (React 19 pattern).
  if (passageKey !== lastPassageKey) {
    setLastPassageKey(passageKey);
    setScrolledDown(false);
    setPinnedExpanded(false);
    setPinnedDismissed(false);
    setLastPreviewVerse(null);
  }

  const handlePreview = (connection: Connection | null) => {
    if (connection !== null) {
      setLastPreviewVerse(connection.here);
    }
    onPreview?.(connection);
  };

  // Which verse to pin for side-by-side comparison while scrolling:
  // - Single verse: pin that verse once the reader scrolls past it.
  // - Chapter: pin the source verse of the hovered/focused connection (e.g. Salmo 119:19),
  //   keeping the last hovered verse sticky without flicker while moving across rows.
  const defaultChapterVerse =
    connections.outgoing[0]?.here ?? connections.incoming[0]?.here ?? null;
  const pinnedVerseIndex: VerseIndex | null =
    pinnedDismissed || !scrolledDown
      ? null
      : passage.kind === 'verse'
        ? passage.verse
        : (lastPreviewVerse ?? defaultChapterVerse);

  const elsewhere = externalTranslationsFor(translation.manifest.language);
  const originalLanguageLabel = book.testament === 'OT' ? 'Hebreo' : 'Griego';
  // Where the passage can be opened: elsewhere in the app, then on other sites.
  const actionRow = (
    <div className={styles.actions}>
      <button
        type="button"
        className={styles.originalJumpBtn}
        onClick={() => {
          requestOpenOriginal(passage);
        }}
      >
        Leer en {originalLanguageLabel} →
      </button>
      {actions}
      {elsewhere.length > 0 && (
        <ReadElsewhere passage={passage} versification={versification} translations={elsewhere} />
      )}
    </div>
  );

  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <p className={styles.eyebrow}>
            <span className={styles.key} style={{ background: GENRE_COLORS[genre.id] }} />
            {genreName(genre.id)} ·{' '}
            {book.testament === 'OT' ? t('testament.OT') : t('testament.NT')}
          </p>
          <h2 className={styles.title}>{formatPassage(passage, versification, books)}</h2>
        </div>
        <button
          type="button"
          className={styles.iconButton}
          disabled={!previous}
          aria-label={t(isVerse ? 'panel.previousVerse' : 'panel.previousChapter')}
          onClick={() => {
            if (previous) onSelect(previous);
          }}
        >
          <PreviousIcon />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          disabled={!next}
          aria-label={t(isVerse ? 'panel.nextVerse' : 'panel.nextChapter')}
          onClick={() => {
            if (next) onSelect(next);
          }}
        >
          <NextIcon />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={t('panel.close')}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>

      {/* Pinned primary verse for direct side-by-side comparison while scrolling connections */}
      {pinnedVerseIndex !== null && (
        <div
          className={styles.pinnedCompare}
          data-expanded={pinnedExpanded}
          role="region"
          aria-label="Versículo principal para comparar"
        >
          <div className={styles.pinnedCompareHeader}>
            <button
              type="button"
              className={styles.pinnedCompareRef}
              onClick={() => {
                if (passage.kind === 'chapter') {
                  onSelect(versePassage(pinnedVerseIndex));
                } else {
                  setPinnedExpanded((prev) => !prev);
                }
              }}
              title={
                passage.kind === 'chapter'
                  ? 'Abrir este versículo'
                  : pinnedExpanded
                    ? 'Contraer versículo'
                    : 'Ver versículo completo'
              }
            >
              <span
                className={styles.key}
                style={{ background: GENRE_COLORS[genre.id] }}
              />
              {formatVerseRef(versification.refAt(pinnedVerseIndex), books)}
            </button>
            <div className={styles.pinnedCompareActions}>
              <button
                type="button"
                className={styles.pinnedCompareBtn}
                onClick={() => {
                  setPinnedExpanded((prev) => !prev);
                }}
              >
                {pinnedExpanded ? 'Menos' : 'Más'}
              </button>
              <button
                type="button"
                className={styles.pinnedCompareBtn}
                aria-label="Ocultar versículo fijado"
                onClick={() => {
                  setPinnedDismissed(true);
                }}
              >
                ×
              </button>
            </div>
          </div>
          <p
            className={styles.pinnedCompareText}
            lang={translation.manifest.language}
            dir={translation.manifest.direction}
            onClick={() => {
              setPinnedExpanded((prev) => !prev);
            }}
          >
            {verseTextOrNote(translation, pinnedVerseIndex)}
          </p>
        </div>
      )}

      {/* Keyed by passage: following a link starts the new passage's details at the top. */}
      <div
        key={passageKey}
        className={styles.scroll}
        onScroll={(event) => {
          const threshold =
            typeof window !== 'undefined' && window.innerWidth <= 640 ? 110 : 56;
          const nextScrolled = event.currentTarget.scrollTop > threshold;
          if (nextScrolled !== scrolledDown) {
            setScrolledDown(nextScrolled);
          }
        }}
      >
        {/* A verse's links follow its text; a chapter's come before its (long) list of verses. */}
        {passage.kind === 'verse' ? (
          <>
            <div className={styles.quotable}>
              <p
                className={styles.verseText}
                lang={translation.manifest.language}
                dir={translation.manifest.direction}
              >
                {verseTextOrNote(translation, passage.verse)}
              </p>
              {/* A verse this translation leaves out has nothing to put on a card. */}
              {translation.verseText(passage.verse) !== '' && (
                <ShareVerseButton
                  reference={formatPassage(passage, versification, books)}
                  onShare={() => {
                    openVerseShare(
                      buildVerseShareRequest({
                        data,
                        filter,
                        verse: passage.verse,
                        url: shareUrl(passage),
                        localization,
                      }),
                    );
                  }}
                />
              )}
            </div>
            {actionRow}
            {translation.manifest.id === 'ntbt' && (
              <NtbtVerseNoteSection verseRef={versification.refAt(passage.verse)} />
            )}
          </>
        ) : (
          <>
            {actionRow}
            <ChapterVerses
              start={range.start}
              end={range.end}
              translation={translation}
              connections={[...connections.outgoing, ...connections.incoming]}
              onSelect={onSelect}
            />
          </>
        )}
        <GenreBreakdown
          connections={[...connections.outgoing, ...connections.incoming]}
          verseGenres={verseGenres}
        />
        <ConnectionSection
          id="references"
          icon={OutgoingIcon}
          title={t('panel.references')}
          description={t('panel.references.note')}
          countLabel={t('panel.passages')}
          connections={connections.outgoing}
          showSourceVerse={passage.kind === 'chapter'}
          data={data}
          onSelect={onSelect}
          onPreview={handlePreview}
          shareUrl={shareUrl}
        />
        <ConnectionSection
          id="referenced-by"
          icon={IncomingIcon}
          title={t('panel.referencedBy')}
          description={t('panel.referencedBy.note')}
          countLabel={t('panel.passages')}
          connections={connections.incoming}
          showSourceVerse={passage.kind === 'chapter'}
          data={data}
          onSelect={onSelect}
          onPreview={handlePreview}
          shareUrl={shareUrl}
        />
        {/* A verse at a time: a chapter's words would be most of its vocabulary. */}
        {passage.kind === 'verse' && (
          <OriginalWordsSection verse={passage.verse} data={data} onSelect={onSelect} />
        )}
        <AskPassageSection
          passage={passage}
          data={data}
          connections={connections}
        />
      </div>
    </div>
  );
}

/**
 * Collapsible AI study companion anchored to the current passage AND its visible list of
 * connections, so the reader can ask questions directly about the list without leaving the panel.
 */
function AskPassageSection({
  passage,
  data,
  connections,
}: {
  readonly passage: Passage;
  readonly data: VizData;
  readonly connections: {
    readonly outgoing: readonly Connection[];
    readonly incoming: readonly Connection[];
  };
}) {
  const { books } = useLocalization();
  const { versification, translation } = data;
  const [messages, setMessages] = useState<readonly StudyMessage[]>([]);
  const [savedInNotes, setSavedInNotes] = useState(false);

  const range = passageRange(passage, versification);
  const reference = formatPassage(passage, versification, books);

  const anchorContext = useMemo(() => {
    const primaryText =
      passage.kind === 'verse'
        ? `${reference} (${translation.manifest.abbreviation}): "${translation.verseText(passage.verse)}"`
        : `${reference} (${translation.manifest.abbreviation}, capítulo completo; primer versículo: "${translation.verseText(range.start)}")`;

    const sampleLinks = [...connections.outgoing.slice(0, 8), ...connections.incoming.slice(0, 4)]
      .map((conn) => {
        const targetRef = formatVerseIndexRange(
          versification,
          books,
          conn.otherStart,
          conn.otherEnd,
        );
        const dirLabel = conn.direction === 'outgoing' ? 'Remite a' : 'Citado en';
        const srcRef =
          passage.kind === 'chapter'
            ? ` (desde v. ${String(versification.refAt(conn.here).verse)})`
            : '';
        return `- ${dirLabel} ${targetRef}${srcRef}: "${translation.verseText(conn.otherStart)}"`;
      })
      .join('\n');

    return [
      `Pasaje principal: ${primaryText}`,
      `Total de conexiones visibles: ${String(connections.outgoing.length)} salientes, ${String(connections.incoming.length)} entrantes.`,
      sampleLinks ? `Principales conexiones en la lista:\n${sampleLinks}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [passage, reference, translation, range.start, connections, versification, books]);

  const handleSave = () => {
    const now = new Date().toISOString();
    const refOsis = toPassageOsisId(passage, versification);
    void saveBookmark({
      id: `passage:${refOsis}`,
      kind: 'connection',
      title: `Estudio de ${reference}`,
      ref: refOsis,
      summary:
        passage.kind === 'verse'
          ? translation.verseText(passage.verse)
          : `${reference} (${String(connections.outgoing.length + connections.incoming.length)} conexiones)`,
      note: '',
      thread: messages,
      createdAt: now,
      updatedAt: now,
    }).then(() => {
      setSavedInNotes(true);
    });
  };

  return (
    <PanelSection
      id="ask-passage"
      icon={ReadingIcon}
      title="Preguntar a esta lista"
      description="Consulta con IA sobre el pasaje y sus conexiones"
      defaultOpen={false}
    >
      <StudyThread
        anchorContext={anchorContext}
        buildNeighborContext={() =>
          formatContextWindowForPrompt(
            extractVerseContextWindow(range.start, versification, translation, 2),
          )
        }
        messages={messages}
        onMessagesChange={setMessages}
        onSaveToNotes={handleSave}
        savedInNotes={savedInNotes}
      />
    </PanelSection>
  );
}

function ChapterVerses({
  start,
  end,
  translation,
  connections,
  onSelect,
}: {
  readonly start: VerseIndex;
  readonly end: VerseIndex;
  readonly translation: Translation;
  readonly connections: readonly Connection[];
  readonly onSelect: (passage: Passage) => void;
}) {
  const { t, n } = useLocalization();
  const counts = new Map<VerseIndex, number>();
  for (const connection of connections) {
    counts.set(connection.here, (counts.get(connection.here) ?? 0) + 1);
  }
  const verses = Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
  return (
    <PanelSection
      id="verses"
      icon={ReadingIcon}
      title={t('panel.verses')}
      description={t('panel.verses.note')}
      count={verses.length}
      countLabel={t('panel.versesCounted')}
      defaultOpen={false}
    >
      {verses.map((verse, offset) => (
        <button
          key={verse}
          type="button"
          className={styles.verseRow}
          onClick={() => {
            onSelect(versePassage(verse));
          }}
        >
          <span className={styles.verseNumber}>{offset + 1}</span>
          <span className={styles.snippet}>{verseTextOrNote(translation, verse)}</span>
          <span className={styles.count}>{n(counts.get(verse) ?? 0)}</span>
        </button>
      ))}
    </PanelSection>
  );
}

/**
 * Puts a connection's landing note into words: where in the passage this link meets it. The
 * note itself is data (see `landingNote`), so that the sentence can be built in the reader's
 * own language here rather than in the code that works out the connections.
 */
function describeLandingNote(
  note: LandingNote,
  versification: Versification,
  { t, books, n }: Localization,
): string {
  switch (note.kind) {
    case 'range':
      return t('note.toRange')(formatVerseIndexRange(versification, books, note.start, note.end));
    case 'from-verse':
      return t('note.fromVerse')(n(note.verse));
    case 'to-verse':
      return t('note.toVerse')(n(note.verse));
  }
}

/**
 * Where the passage's links go, by genre. It starts as a quiet summary (a strip in the genres'
 * colors and the number of links), so the connections themselves stay the focus; the reader can
 * open the details, and the choice is remembered.
 */
function GenreBreakdown({
  connections,
  verseGenres,
}: {
  readonly connections: readonly Connection[];
  readonly verseGenres: Uint8Array;
}) {
  const { t, n, genreName } = useLocalization();
  if (connections.length === 0) {
    return null;
  }
  const counts = new Array<number>(GENRES.length).fill(0);
  for (const connection of connections) {
    const genre = elementAt(verseGenres, connection.otherStart);
    counts[genre] = (counts[genre] ?? 0) + 1;
  }
  const max = Math.max(...counts);
  const present = GENRES.filter((genre) => (counts[genre.ordinal] ?? 0) > 0);
  return (
    <PanelSection
      id="connects-to"
      icon={GenresIcon}
      title={t('panel.connectsTo')}
      description={t('panel.connectsTo.note')(present.length)}
      count={connections.length}
      countLabel={t('panel.linksCounted')}
      defaultOpen={false}
      trailing={
        <span className={styles.strip} aria-hidden="true">
          {present.map((genre) => (
            <span
              key={genre.id}
              style={{
                flexGrow: counts[genre.ordinal] ?? 0,
                background: elementAt(GENRE_HEX, genre.ordinal),
              }}
            />
          ))}
        </span>
      }
    >
      <div className={styles.breakdown}>
        {present.map((genre) => {
          const count = counts[genre.ordinal] ?? 0;
          return (
            <div key={genre.id} style={{ display: 'contents' }}>
              <span>{genreName(genre.id)}</span>
              <span
                className={styles.bar}
                style={{
                  inlineSize: `${Math.max((count / max) * 100, 2)}%`,
                  background: elementAt(GENRE_HEX, genre.ordinal),
                }}
              />
              <span className={styles.count}>{n(count)}</span>
            </div>
          );
        })}
      </div>
    </PanelSection>
  );
}

function ConnectionSection({
  id,
  icon: Icon,
  title,
  description,
  countLabel,
  connections,
  showSourceVerse,
  data,
  onSelect,
  onPreview,
  shareUrl,
}: {
  /** Identifies the section in storage, so a reader's choice to close it lasts. */
  readonly id: string;
  /** The link direction, drawn as in the reading-threads direction switch. */
  readonly icon: IconComponent;
  readonly title: string;
  readonly description: string;
  /** What the count counts, inflected for it — passed straight to `PanelSection`. */
  readonly countLabel: (plural: number) => string;
  readonly connections: readonly Connection[];
  readonly showSourceVerse: boolean;
  readonly data: VizData;
  readonly onSelect: (passage: Passage) => void;
  readonly onPreview: ((connection: Connection | null) => void) | undefined;
  readonly shareUrl: (passage: Passage) => string;
}) {
  const localization = useLocalization();
  const { t, books, n } = localization;
  const [limit, setLimit] = useState(INITIAL_ITEMS);
  const { versification, translation } = data;
  const visible = connections.slice(0, limit);
  return (
    <PanelSection
      id={id}
      icon={Icon}
      title={title}
      description={description}
      count={connections.length}
      countLabel={countLabel}
      defaultOpen={false}
    >
      {connections.length === 0 && <p className={styles.muted}>{t('panel.none')}</p>}
      {groupByBook(visible, versification).map((group) => (
        <div
          key={`${group.book}-${String(group.connections[0]?.otherStart)}`}
          className={styles.group}
        >
          <p className={styles.groupHeader}>
            <span
              className={styles.key}
              style={{ background: GENRE_COLORS[getBookGenre(group.book).id] }}
            />
            {books[group.book].name}
            <span className={styles.count}>{n(group.connections.length)}</span>
          </p>
          {group.connections.map((connection) => {
            const note = landingNote(connection, versification, showSourceVerse);
            const reference = formatVerseIndexRange(
              versification,
              books,
              connection.otherStart,
              connection.otherEnd,
            );
            return (
              <div
                key={`${String(connection.link.id)}-${connection.direction}`}
                className={styles.quotable}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') onPreview?.(connection);
                }}
                onPointerLeave={() => {
                  onPreview?.(null);
                }}
              >
                <button
                  type="button"
                  className={styles.item}
                  onClick={() => {
                    onSelect(versePassage(connection.otherStart));
                  }}
                  onFocus={() => {
                    onPreview?.(connection);
                  }}
                  onBlur={() => {
                    onPreview?.(null);
                  }}
                >
                  <span className={styles.itemRef}>
                    <strong>{reference}</strong>
                    {note !== null && (
                      <span className={styles.muted}>
                        {describeLandingNote(note, versification, localization)}
                      </span>
                    )}
                  </span>
                  <ConnectionText
                    translation={translation}
                    versification={versification}
                    start={connection.otherStart}
                    end={connection.otherEnd}
                  />
                </button>
                <button
                  type="button"
                  className={styles.copy}
                  aria-label={`Explicar vínculo con ${reference}`}
                  title="Explicar vínculo"
                  onClick={(event) => {
                    event.stopPropagation();
                    requestExplainConnection({
                      sourceVerse: connection.here,
                      targetVerse: connection.otherStart,
                    });
                  }}
                >
                  ✦
                </button>
                <CopyQuoteButton
                  reference={reference}
                  quote={() =>
                    quotePassage({
                      translation,
                      versification,
                      names: books,
                      start: connection.otherStart,
                      end: connection.otherEnd,
                      url: shareUrl(versePassage(connection.otherStart)),
                    })
                  }
                />
              </div>
            );
          })}
        </div>
      ))}
      {connections.length > limit && (
        <button
          type="button"
          className={styles.more}
          onClick={() => {
            setLimit(connections.length);
          }}
        >
          {t('panel.showAll')(n(connections.length))}
          <ExpandIcon />
        </button>
      )}
    </PanelSection>
  );
}
