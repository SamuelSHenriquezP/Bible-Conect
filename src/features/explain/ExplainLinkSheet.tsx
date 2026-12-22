import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatVerseRef } from '../../core/bible/reference-format.ts';
import type { VerseIndex } from '../../core/bible/verse-ref.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import { extractVerseContextWindow, formatContextWindowForPrompt } from '../../services/ai/contextWindow.ts';
import { generateLinkExplanation } from '../../services/ai/geminiClient.ts';
import {
  explanationKey,
  getExplanation,
  saveBookmark,
  saveExplanation,
  updateExplanationThread,
} from '../../services/storage/db.ts';
import type { ExplanationRecord, LinkType, StudyMessage } from '../../services/storage/types.ts';
import type { Translation } from '../../translations/translation.ts';
import { originalWordsIfLoaded } from '../../visualizations/shared/viz-data.ts';
import { StudyThread } from '../companion/StudyThread.tsx';
import { BottomSheet } from '../shell/BottomSheet.tsx';
import styles from './ExplainLinkSheet.module.css';

export interface ExplainLinkRequest {
  readonly sourceVerse: VerseIndex;
  readonly targetVerse: VerseIndex;
}

interface ExplainLinkSheetProps {
  readonly request: ExplainLinkRequest | null;
  readonly onClose: () => void;
  readonly versification: Versification;
  readonly translation: Translation;
}

const LINK_TYPE_LABELS: Readonly<Record<LinkType, string>> = {
  cita_literal: 'Cita literal',
  alusion: 'Alusión',
  eco_tematico: 'Eco temático',
  paralelo: 'Paralelo',
  contraste: 'Contraste',
};

function buildRvr1960Url(refLabel: string): string {
  return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(refLabel)}&version=RVR1960`;
}

export function ExplainLinkSheet({
  request,
  onClose,
  versification,
  translation,
}: ExplainLinkSheetProps) {
  const [record, setRecord] = useState<ExplanationRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [cardCollapsed, setCardCollapsed] = useState(false);
  const [savedInNotes, setSavedInNotes] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const info = useMemo(() => {
    if (!request) {
      return null;
    }
    const sourceRefObj = versification.refAt(request.sourceVerse);
    const targetRefObj = versification.refAt(request.targetVerse);
    const sourceOsis = `${sourceRefObj.book}.${String(sourceRefObj.chapter)}.${String(sourceRefObj.verse)}`;
    const targetOsis = `${targetRefObj.book}.${String(targetRefObj.chapter)}.${String(targetRefObj.verse)}`;
    const sourceLabel = formatVerseRef(sourceRefObj, esBooks);
    const targetLabel = formatVerseRef(targetRefObj, esBooks);
    const sourceText = translation.verseText(request.sourceVerse);
    const targetText = translation.verseText(request.targetVerse);

    // Detect any shared STEPBible lemma if loaded.
    const wordsDataset = originalWordsIfLoaded();
    let sharedLemma: string | null = null;
    if (wordsDataset) {
      const sourceWords = wordsDataset.index.wordsOf(request.sourceVerse);
      const targetStrongs = new Set(
        wordsDataset.index.wordsOf(request.targetVerse).map((w) => w.strongs),
      );
      const match = sourceWords.find((w) => targetStrongs.has(w.strongs));
      if (match) {
        sharedLemma = `${match.lemma} (${match.transliteration}, ${match.strongs} — ${match.gloss})`;
      }
    }

    return {
      key: explanationKey(sourceOsis, targetOsis),
      sourceOsis,
      targetOsis,
      sourceLabel,
      targetLabel,
      sourceText,
      targetText,
      sharedLemma,
    };
  }, [request, versification, translation]);

  // Check IndexedDB cache immediately when a connection is opened.
  useEffect(() => {
    if (!info) {
      return;
    }
    let cancelled = false;
    void getExplanation(info.key)
      .then((cached) => {
        if (!cancelled) {
          setRecord(cached ?? null);
          setError(null);
          setCardCollapsed(false);
          setSavedInNotes(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRecord(null);
        }
      });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [info]);

  const handleExplain = useCallback(async () => {
    if (!info || loading) {
      return;
    }
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const explanation = await generateLinkExplanation({
        sourceRef: info.sourceLabel,
        sourceText: info.sourceText,
        targetRef: info.targetLabel,
        targetText: info.targetText,
        sharedLemma: info.sharedLemma,
        signal: controller.signal,
      });
      const now = new Date().toISOString();
      const nextRecord: ExplanationRecord = {
        key: info.key,
        sourceRef: info.sourceLabel,
        targetRef: info.targetLabel,
        translation: 'rv1909',
        explanation,
        thread: record?.thread ?? [],
        contextIncluded: record?.contextIncluded ?? false,
        createdAt: record?.createdAt ?? now,
        updatedAt: now,
      };
      await saveExplanation(nextRecord);
      setRecord(nextRecord);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la explicación.');
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }, [info, loading, record]);

  const handleMessagesChange = useCallback(
    (nextThread: readonly StudyMessage[], contextIncluded?: boolean) => {
      if (!info) {
        return;
      }
      setRecord((prev) => {
        if (!prev) {
          return prev;
        }
        return {
          ...prev,
          thread: nextThread,
          contextIncluded: contextIncluded ?? prev.contextIncluded ?? false,
          updatedAt: new Date().toISOString(),
        };
      });
      void updateExplanationThread(info.key, nextThread, contextIncluded).catch(() => undefined);
    },
    [info],
  );

  const handleSaveToNotes = useCallback(async () => {
    if (!info) {
      return;
    }
    const now = new Date().toISOString();
    await saveBookmark({
      id: `conn:${info.key}`,
      kind: 'connection',
      title: `${info.sourceLabel} ↔ ${info.targetLabel}`,
      ref: info.sourceOsis,
      targetRef: info.targetOsis,
      summary: record?.explanation.resumen ?? `${info.sourceText} / ${info.targetText}`,
      note: '',
      thread: record?.thread ?? [],
      createdAt: now,
      updatedAt: now,
    });
    setSavedInNotes(true);
  }, [info, record]);

  const anchorContext = useMemo(() => {
    if (!info) {
      return '';
    }
    return [
      `Origen — ${info.sourceLabel} (RV1909): "${info.sourceText}"`,
      `Destino — ${info.targetLabel} (RV1909): "${info.targetText}"`,
      info.sharedLemma ? `Lema STEPBible compartido: ${info.sharedLemma}` : '',
      record
        ? `Ficha inicial (${record.explanation.tipo}, confianza ${record.explanation.confianza}): ${record.explanation.resumen}`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [info, record]);

  const buildNeighborContext = useCallback(() => {
    if (!request) {
      return '';
    }
    const srcWin = extractVerseContextWindow(request.sourceVerse, versification, translation, 2);
    const dstWin = extractVerseContextWindow(request.targetVerse, versification, translation, 2);
    return `${formatContextWindowForPrompt(srcWin)}\n\n${formatContextWindowForPrompt(dstWin)}`;
  }, [request, versification, translation]);

  return (
    <BottomSheet
      open={request !== null && info !== null}
      onClose={onClose}
      title={info ? `${info.sourceLabel} ↔ ${info.targetLabel}` : ''}
      subtitle="Reina-Valera 1909 (normalizada)"
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      {info && (
        <>
          <button
            type="button"
            className={styles.versesToggle}
            onClick={() => {
              setCardCollapsed((c) => !c);
            }}
          >
            <span>Pasajes comparados</span>
            <span>{cardCollapsed ? 'Mostrar ↓' : 'Compactar ↑'}</span>
          </button>

          {!cardCollapsed && (
            <div className={styles.versesPair}>
              <div className={styles.verseItem}>
                <span className={styles.verseRef}>{info.sourceLabel}</span>
                <p className={styles.verseText}>{info.sourceText}</p>
              </div>
              <div className={styles.verseItem}>
                <span className={styles.verseRef}>{info.targetLabel}</span>
                <p className={styles.verseText}>{info.targetText}</p>
              </div>
              <div className={styles.metaRow}>
                {info.sharedLemma ? (
                  <span className={styles.lemmaPill}>Lema: {info.sharedLemma}</span>
                ) : (
                  <span>Referencia cruzada OpenBible</span>
                )}
                <a
                  href={buildRvr1960Url(info.sourceLabel)}
                  target="_blank"
                  rel="noreferrer"
                  className={styles.externalLink}
                >
                  Consultar en RVR1960 ↗
                </a>
              </div>
            </div>
          )}

          {!record && (
            <div className={styles.explainCtaWrap}>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={loading}
                onClick={() => {
                  void handleExplain();
                }}
              >
                {loading ? 'Analizando vínculo…' : 'Explicar vínculo'}
              </button>
              {loading && (
                <button
                  type="button"
                  className={styles.regenBtn}
                  onClick={() => {
                    abortRef.current?.abort();
                    setLoading(false);
                  }}
                >
                  Detener
                </button>
              )}
              {error && (
                <p className={styles.errorText} role="alert">
                  {error}
                </p>
              )}
            </div>
          )}

          {record && (
            <>
              <div className={styles.card}>
                <div className={styles.badgeRow}>
                  <div className={styles.badges}>
                    <span className={styles.typeBadge}>
                      {LINK_TYPE_LABELS[record.explanation.tipo]}
                    </span>
                    <span
                      className={styles.confidenceBadge}
                      data-level={record.explanation.confianza}
                    >
                      Confianza {record.explanation.confianza}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.regenBtn}
                    disabled={loading}
                    onClick={() => {
                      void handleExplain();
                    }}
                  >
                    {loading ? 'Regenerando…' : 'Regenerar ficha'}
                  </button>
                </div>

                <p className={styles.summary}>{record.explanation.resumen}</p>

                <div className={styles.detailList}>
                  <div className={styles.detailRow}>
                    <span className={styles.detailLabel}>Enlace textual:</span>
                    {record.explanation.textoCompartido}
                  </div>
                  {record.explanation.matizOriginal && (
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Matiz original:</span>
                      {record.explanation.matizOriginal}
                    </div>
                  )}
                </div>

                {error && (
                  <p className={styles.errorText} role="alert">
                    {error}
                  </p>
                )}
              </div>

              <StudyThread
                anchorContext={anchorContext}
                buildNeighborContext={buildNeighborContext}
                messages={record.thread ?? []}
                onMessagesChange={handleMessagesChange}
                onSaveToNotes={() => {
                  void handleSaveToNotes();
                }}
                savedInNotes={savedInNotes}
                onStartConversation={() => {
                  setExpanded(true);
                  setCardCollapsed(true);
                }}
              />
            </>
          )}
        </>
      )}
    </BottomSheet>
  );
}
