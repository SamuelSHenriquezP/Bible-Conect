import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatVerseRef } from '../../core/bible/reference-format.ts';
import type { VerseIndex } from '../../core/bible/verse-ref.ts';
import type { Versification } from '../../core/bible/versification.ts';
import { esBooks } from '../../i18n/books/es.ts';
import { extractVerseContextWindow, formatContextWindowForPrompt } from '../../services/ai/contextWindow.ts';
import { saveBookmark, updateLexiconThread } from '../../services/storage/db.ts';
import type { LexiconRecord, OriginalWordToken, StudyMessage } from '../../services/storage/types.ts';
import { adaptReference } from '../../services/versification.ts';
import type { Translation } from '../../translations/translation.ts';
import type { OriginalWordsDataset } from '../../words/load-original-words.ts';
import { StudyThread } from '../companion/StudyThread.tsx';
import { NtbtVerseNoteSection } from '../notes/NtbtVerseNoteSection.tsx';
import { BottomSheet } from '../shell/BottomSheet.tsx';
import {
  defaultOriginalProvider,
  languageOfVerse,
  normalizeRootKey,
  osisOfVerse,
  type OriginalVerseAnalysis,
} from './originalProvider.ts';
import styles from './OriginalView.module.css';

interface OriginalViewProps {
  readonly verseIndex: VerseIndex;
  readonly versification: Versification;
  readonly translation: Translation;
  readonly stepDataset: OriginalWordsDataset | null;
  readonly onSelectVerse: (nextVerse: VerseIndex) => void;
  readonly onOpenInConnections?: (verse: VerseIndex) => void;
}

interface SelectedTokenState {
  readonly verseIndex: VerseIndex;
  readonly tokenIndex: number;
  readonly token: OriginalWordToken;
}

export function OriginalView({
  verseIndex,
  versification,
  translation,
  stepDataset,
  onSelectVerse,
  onOpenInConnections,
}: OriginalViewProps) {
  const [blockSize, setBlockSize] = useState<1 | 3>(1);
  const [analyses, setAnalyses] = useState<Record<number, OriginalVerseAnalysis>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedTokenState | null>(null);
  const [detailRecord, setDetailRecord] = useState<LexiconRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [savedInNotes, setSavedInNotes] = useState(false);
  const [showAllConcordance, setShowAllConcordance] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const handleCopyVerse = (extraWord?: OriginalWordToken) => {
    const refLabel = formatVerseRef(versification.refAt(verseIndex), esBooks);
    const body = translation.verseText(verseIndex);
    const wordPart = extraWord
      ? `\n${extraWord.surface} (${extraWord.transliteration}, ${extraWord.strongs}): ${extraWord.glossEs}`
      : '';
    const payload = `${refLabel} (${translation.manifest.abbreviation})\n«${body}»${wordPart}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(payload).then(() => {
        setCopiedText(true);
        setTimeout(() => {
          setCopiedText(false);
        }, 1800);
      });
    }
  };

  const visibleVerses = useMemo(() => {
    const ref = versification.refAt(verseIndex);
    const chapterRange = versification.chapterRange(ref.book, ref.chapter);
    const maxEnd = chapterRange ? chapterRange.end : verseIndex;
    const count = blockSize === 3 ? 3 : 1;
    const list: VerseIndex[] = [];
    for (let i = 0; i < count; i += 1) {
      const candidate = verseIndex + i;
      if (candidate <= maxEnd) {
        list.push(candidate);
      }
    }
    return list;
  }, [verseIndex, versification, blockSize]);

  const primaryRef = versification.refAt(verseIndex);
  const language = languageOfVerse(verseIndex, versification);
  const isHebrew = language === 'hebrew';
  const masoretic = useMemo(
    () => (isHebrew ? adaptReference(primaryRef, 'kjv', 'masoretic') : null),
    [isHebrew, primaryRef],
  );

  // Load cached IndexedDB analyses first (instant & offline), falling back to STEPBible preview.
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      visibleVerses.map(async (v) => {
        const cached = await defaultOriginalProvider.getCachedVerse(v, versification);
        return [v, cached ?? defaultOriginalProvider.getStepBiblePreview(v, versification, stepDataset)] as const;
      }),
    ).then((entries) => {
      if (cancelled) {
        return;
      }
      setAnalyses((prev) => {
        const next = { ...prev };
        for (const [v, data] of entries) {
          next[v] = data;
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [visibleVerses, versification, stepDataset]);

  const handleAnalyze = async (targetVerses: readonly VerseIndex[]) => {
    if (analyzing) {
      return;
    }
    setAnalysisError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setAnalyzing(true);
    try {
      for (const v of targetVerses) {
        const res = await defaultOriginalProvider.analyzeVerse({
          verse: v,
          versification,
          translation,
          stepDataset,
          signal: controller.signal,
        });
        setAnalyses((prev) => ({ ...prev, [v]: res }));
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'No se pudo analizar el versículo.');
    } finally {
      setAnalyzing(false);
      abortRef.current = null;
    }
  };

  const openTokenSheet = useCallback(
    async (vIdx: VerseIndex, tokenIndex: number, token: OriginalWordToken) => {
      setSelected({ verseIndex: vIdx, tokenIndex, token });
      setDetailRecord(null);
      setDetailError(null);
      setSavedInNotes(false);
      setShowAllConcordance(false);
      setDetailLoading(true);
      try {
        const refOsis = osisOfVerse(vIdx, versification);
        const refLabel = formatVerseRef(versification.refAt(vIdx), esBooks);
        const record = await defaultOriginalProvider.getWordDetail({
          token,
          refOsis,
          refLabel,
          rv1909Text: translation.verseText(vIdx),
          language: languageOfVerse(vIdx, versification),
        });
        setDetailRecord(record);
      } catch (err) {
        setDetailError(err instanceof Error ? err.message : 'No se pudo cargar la ficha léxica.');
      } finally {
        setDetailLoading(false);
      }
    },
    [versification, translation],
  );

  const selectedRootKey = selected ? normalizeRootKey(selected.token) : null;
  const selectedVerseTokens = selected ? (analyses[selected.verseIndex]?.tokens ?? []) : [];

  // Offline STEPBible concordance: every other verse in the Bible using this exact lemma/Strong's.
  const concordanceVerses = useMemo(() => {
    if (!selected || !stepDataset) {
      return [];
    }
    const verseWords = stepDataset.index.wordsOf(selected.verseIndex);
    const strongsUpper = selected.token.strongs.toUpperCase();
    const match = verseWords.find(
      (w) =>
        (strongsUpper !== '' && w.strongs.toUpperCase() === strongsUpper) ||
        w.lemma === selected.token.lemma,
    );
    if (!match) {
      return [];
    }
    return stepDataset.index.versesOf(match.index).filter((v) => v !== selected.verseIndex);
  }, [selected, stepDataset]);

  const stepCountMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!stepDataset) {
      return map;
    }
    for (const v of visibleVerses) {
      for (const w of stepDataset.index.wordsOf(v)) {
        map.set(w.strongs.toUpperCase(), w.verseCount);
      }
    }
    return map;
  }, [stepDataset, visibleVerses]);

  const handleWordStep = (delta: -1 | 1) => {
    if (!selected) {
      return;
    }
    const nextIdx = selected.tokenIndex + delta;
    const nextToken = selectedVerseTokens[nextIdx];
    if (nextToken) {
      void openTokenSheet(selected.verseIndex, nextIdx, nextToken);
    }
  };

  const handleMessagesChange = (nextThread: readonly StudyMessage[]) => {
    if (!detailRecord) {
      return;
    }
    setDetailRecord({ ...detailRecord, thread: nextThread, updatedAt: new Date().toISOString() });
    void updateLexiconThread(detailRecord.key, nextThread).catch(() => undefined);
  };

  const handleSaveWordNote = async () => {
    if (!selected) {
      return;
    }
    const refOsis = osisOfVerse(selected.verseIndex, versification);
    const refLabel = formatVerseRef(versification.refAt(selected.verseIndex), esBooks);
    const now = new Date().toISOString();
    const detail = detailRecord?.detail;
    const key = detailRecord?.key ?? `${selected.token.strongs || selected.token.lemma}|${refOsis}`;
    await saveBookmark({
      id: `word:${key}`,
      kind: isHebrew ? 'hebrew' : 'greek',
      title: `${detail?.surface ?? selected.token.surface} (${detail?.transliteration ?? selected.token.transliteration}) — ${refLabel}`,
      ref: refOsis,
      strongs: detail?.strongs ?? selected.token.strongs,
      lemma: detail?.lemma ?? selected.token.lemma,
      summary: detail?.contextNuance ?? selected.token.glossEs,
      note: '',
      thread: detailRecord?.thread ?? [],
      createdAt: now,
      updatedAt: now,
    });
    setSavedInNotes(true);
  };

  const primaryLabel = formatVerseRef(primaryRef, esBooks);
  const canPrev = versification.isValidIndex(verseIndex - 1);
  const canNext = versification.isValidIndex(verseIndex + 1);
  const needsAnalysis = visibleVerses.some((v) => analyses[v]?.source === 'stepbible');

  return (
    <article className={styles.wrapper}>
      <div className={styles.layout}>
        <section className={styles.rvPane} aria-label="Texto Reina-Valera 1909">
          <div className={styles.headingRow}>
            <h1 className={styles.title}>{primaryLabel}</h1>
            <span className={styles.langBadge}>{isHebrew ? 'Hebreo · RTL' : 'Griego · LTR'}</span>
          </div>
          <p className={styles.meta}>
            {translation.manifest.name}
            {masoretic?.shifted && masoretic.note ? ` · ${masoretic.note}` : ''}
          </p>

          {visibleVerses.map((v) => {
            const ref = versification.refAt(v);
            return (
              <p key={v} className={styles.rvBlock}>
                <span className={styles.verseNum}>{ref.verse}</span>
                {translation.verseText(v)}
              </p>
            );
          })}

          <div className={styles.controlsRow}>
            <div className={styles.stepper}>
              <button
                type="button"
                className={styles.ghostBtn}
                disabled={!canPrev}
                onClick={() => {
                  setSelected(null);
                  onSelectVerse(verseIndex - 1);
                }}
              >
                ← Anterior
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                disabled={!canNext}
                onClick={() => {
                  setSelected(null);
                  onSelectVerse(verseIndex + 1);
                }}
              >
                Siguiente →
              </button>
            </div>

            <div className={styles.stepper}>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={analyzing}
                onClick={() => {
                  setBlockSize(1);
                  void handleAnalyze([verseIndex]);
                }}
              >
                {analyzing ? 'Analizando…' : needsAnalysis ? 'Analizar versículo' : 'Analizado ✓'}
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                disabled={analyzing}
                onClick={() => {
                  setBlockSize(3);
                  const ref = versification.refAt(verseIndex);
                  const range = versification.chapterRange(ref.book, ref.chapter);
                  const end = range ? Math.min(range.end, verseIndex + 2) : verseIndex;
                  const block: VerseIndex[] = [];
                  for (let v = verseIndex; v <= end; v += 1) {
                    block.push(v);
                  }
                  void handleAnalyze(block);
                }}
              >
                Bloque (3 vv.)
              </button>
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => {
                  handleCopyVerse();
                }}
              >
                {copiedText ? 'Copiado ✓' : 'Copiar'}
              </button>
            </div>
          </div>

          {analysisError && (
            <p className={styles.errorText} role="alert">
              {analysisError}
            </p>
          )}

          {translation.manifest.id === 'ntbt' && (
            <NtbtVerseNoteSection verseRef={primaryRef} variant="inline" />
          )}
        </section>

        <section className={styles.originalPane} aria-label="Flujo tipográfico original">
          {visibleVerses.map((v) => {
            const data = analyses[v];
            const ref = versification.refAt(v);
            const tokens = data?.tokens ?? [];
            return (
              <div key={v} className={styles.verseFlowGroup}>
                <div className={styles.verseFlowHeader}>
                  <span>
                    v. {ref.verse} ·{' '}
                    {data?.source === 'stepbible'
                      ? 'Lemas STEPBible (pulsa «Analizar versículo» para el texto completo)'
                      : 'Desglose completo en caché local'}
                  </span>
                  {selectedRootKey && <span>Raíz resaltada: {selectedRootKey}</span>}
                </div>

                {tokens.length > 0 ? (
                  <div className={styles.wordFlow} dir={isHebrew ? 'rtl' : 'ltr'}>
                    {tokens.map((token, idx) => {
                      const rootKey = normalizeRootKey(token);
                      const isMatch = selectedRootKey !== null && rootKey === selectedRootKey;
                      const isPicked =
                        selected?.verseIndex === v && selected.tokenIndex === idx;
                      return (
                        <button
                          key={`${String(v)}-${String(idx)}-${token.strongs}`}
                          type="button"
                          className={styles.wordToken}
                          data-root-match={isMatch}
                          data-selected={isPicked}
                          onClick={() => {
                            void openTokenSheet(v, idx, token);
                          }}
                        >
                          <span className={isHebrew ? styles.hebrewWord : styles.greekWord}>
                            {token.surface}
                          </span>
                          <span className={styles.tokenMeta}>
                            {token.transliteration}
                            {token.strongs ? ` · ${token.strongs}` : ''}
                          </span>
                          <span className={styles.tokenGloss}>{token.glossEs}</span>
                          {stepCountMap.get(token.strongs.toUpperCase()) !== undefined && (
                            <span className={styles.tokenCount}>
                              {String(stepCountMap.get(token.strongs.toUpperCase()))} vv.
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className={styles.hintText}>
                    Pulsa «Analizar versículo» para desglosar palabra por palabra este versículo y guardarlo en tu caché offline.
                  </p>
                )}
              </div>
            );
          })}
        </section>
      </div>

      <BottomSheet
        open={selected !== null}
        onClose={() => {
          setSelected(null);
          setSheetExpanded(false);
        }}
        title={selected ? `${selected.token.transliteration} · ${selected.token.strongs}` : ''}
        subtitle={
          selected
            ? `${formatVerseRef(versification.refAt(selected.verseIndex), esBooks)} · ${isHebrew ? 'Hebreo' : 'Griego'}`
            : ''
        }
        expanded={sheetExpanded}
        onExpandedChange={setSheetExpanded}
        headerExtra={
          selected ? (
            <div className={styles.sheetWordNav}>
              <button
                type="button"
                className={styles.sheetNavBtn}
                aria-label="Palabra anterior"
                disabled={selected.tokenIndex <= 0}
                onClick={() => {
                  handleWordStep(-1);
                }}
              >
                ←
              </button>
              <button
                type="button"
                className={styles.sheetNavBtn}
                aria-label="Palabra siguiente"
                disabled={selected.tokenIndex >= selectedVerseTokens.length - 1}
                onClick={() => {
                  handleWordStep(1);
                }}
              >
                →
              </button>
            </div>
          ) : undefined
        }
      >
        {selected && (
          <>
            <div className={styles.sheetOriginal}>
              <div className={isHebrew ? styles.hebrewWord : styles.greekWord}>
                {selected.token.surface}
              </div>
              <p className={styles.sheetPron}>
                Lema: {selected.token.lemma}
                {selected.token.glossEs ? ` · «${selected.token.glossEs}»` : ''}
                {detailRecord?.detail?.pronunciationEs
                  ? ` · /${detailRecord.detail.pronunciationEs}/`
                  : ''}
              </p>
              <div className={styles.sheetQuickActions}>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={() => {
                    void handleSaveWordNote();
                  }}
                >
                  {savedInNotes ? 'Guardado en notas ✓' : 'Guardar en notas'}
                </button>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={() => {
                    handleCopyVerse(selected.token);
                  }}
                >
                  {copiedText ? 'Copiado ✓' : 'Copiar cita'}
                </button>
                {onOpenInConnections && (
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    onClick={() => {
                      const target = selected.verseIndex;
                      setSelected(null);
                      onOpenInConnections(target);
                    }}
                  >
                    Ver en Conexiones →
                  </button>
                )}
              </div>
            </div>

            {concordanceVerses.length > 0 && (
              <div className={styles.concordanceSection}>
                <span className={styles.detailLabel}>
                  Misma palabra en otros {String(concordanceVerses.length)} versículos (offline)
                </span>
                <div className={styles.concordanceList}>
                  {(showAllConcordance ? concordanceVerses : concordanceVerses.slice(0, 6)).map((vIdx) => (
                    <button
                      key={vIdx}
                      type="button"
                      className={styles.concordanceItem}
                      onClick={() => {
                        setSelected(null);
                        onSelectVerse(vIdx);
                      }}
                    >
                      <span className={styles.concordanceRef}>
                        {formatVerseRef(versification.refAt(vIdx), esBooks)}
                      </span>
                      <span className={styles.concordanceText}>{translation.verseText(vIdx)}</span>
                    </button>
                  ))}
                </div>
                {concordanceVerses.length > 6 && !showAllConcordance && (
                  <button
                    type="button"
                    className={styles.ghostBtn}
                    style={{ marginTop: 8 }}
                    onClick={() => {
                      setShowAllConcordance(true);
                    }}
                  >
                    Ver los {String(concordanceVerses.length)} versículos
                  </button>
                )}
              </div>
            )}

            {detailLoading && <p className={styles.hintText}>Consultando ficha léxica…</p>}
            {detailError && (
              <p className={styles.errorText} role="alert">
                {detailError}
              </p>
            )}

            {detailRecord?.detail && (
              <>
                <div className={styles.detailBlock}>
                  <span className={styles.detailLabel}>Raíz (shoresh) / familia verbal</span>
                  <p className={styles.detailBody}>{detailRecord.detail.rootFamily}</p>
                </div>
                <div className={styles.detailBlock}>
                  <span className={styles.detailLabel}>Matiz en este contexto</span>
                  <p className={styles.detailBody}>{detailRecord.detail.contextNuance}</p>
                </div>
                <div className={styles.detailBlock}>
                  <span className={styles.detailLabel}>Puente con la RV1909</span>
                  <p className={styles.detailBody}>{detailRecord.detail.rv1909Bridge}</p>
                </div>

                <StudyThread
                  anchorContext={[
                    `Palabra: ${detailRecord.detail.surface} (${detailRecord.detail.transliteration}, ${detailRecord.detail.strongs})`,
                    `Lema/raíz: ${detailRecord.detail.lemma} / ${detailRecord.detail.root}`,
                    `Versículo (${formatVerseRef(versification.refAt(selected.verseIndex), esBooks)}, RV1909): "${translation.verseText(selected.verseIndex)}"`,
                    `Ficha léxica: ${detailRecord.detail.contextNuance} ${detailRecord.detail.rv1909Bridge}`,
                  ].join('\n')}
                  buildNeighborContext={() =>
                    formatContextWindowForPrompt(
                      extractVerseContextWindow(selected.verseIndex, versification, translation, 2),
                    )
                  }
                  messages={detailRecord.thread ?? []}
                  onMessagesChange={handleMessagesChange}
                  onSaveToNotes={() => {
                    void handleSaveWordNote();
                  }}
                  savedInNotes={savedInNotes}
                  onStartConversation={() => {
                    setSheetExpanded(true);
                  }}
                />
              </>
            )}
          </>
        )}
      </BottomSheet>
    </article>
  );
}
