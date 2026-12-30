import { useCallback, useEffect, useMemo, useRef, useState, useTransition, use } from 'react';
import { formatPassage, parsePassageOsisId, toPassageOsisId, type Passage } from '../../core/bible/passage.ts';
import { isTranslationId, type TranslationId } from '../../core/datasets/ids.ts';
import { translationDatasetPath } from '../../core/datasets/paths.ts';
import { esBooks } from '../../i18n/books/es.ts';
import { setActiveLocale } from '../../i18n/locale-choice.ts';
import { splitLocalePath } from '../../i18n/locale-path.ts';
import { TRANSLATION_PREFERENCE } from '../../shared/lib/preference-keys.ts';
import { readPreference, writePreference } from '../../shared/lib/preferences.ts';
import { InstallLink } from '../../shared/ui/InstallGuide.tsx';
import { TRANSLATION_MANIFESTS } from '../../translations/registry.ts';
import {
  originalWordsIfLoaded,
  originalWordsLoader,
  resetTranslation,
  translationLoader,
  type VizCore,
} from '../../visualizations/shared/viz-data.ts';
import type { OriginalWordsDataset } from '../../words/load-original-words.ts';
import { VOTE_THRESHOLDS } from '../../visualizations/shared/link-filter.ts';
import {
  CONNECTION_LENSES,
  TIMELINE_ERAS,
  type ConnectionLensId,
  type TimelineEraId,
} from '../../visualizations/shared/connection-lenses.ts';
import { Explorer } from '../../app/Explorer.tsx';
import { cacheDatasets } from '../../app/register-offline-cache.ts';
import {
  listAvailableGeminiModels,
  readGeminiApiKey,
  readGeminiModel,
  saveGeminiApiKey,
  saveGeminiModel,
  testGeminiConnection,
  type AvailableGeminiModel,
} from '../../services/ai/geminiClient.ts';
import {
  clearAiCache,
  clearNtbtStoredBooks,
  getNtbtStorageStats,
  getStorageStats,
  type NtbtStorageStats,
} from '../../services/storage/db.ts';
import type { StorageStats } from '../../services/storage/types.ts';
import { subscribeExplainConnection } from '../explain/explainBus.ts';
import { ExplainLinkSheet, type ExplainLinkRequest } from '../explain/ExplainLinkSheet.tsx';
import {
  clearNtbtNotesCache,
  downloadAllNtbtBooks,
  type NtbtDownloadProgress,
} from '../notes/ntbtNotes.ts';
import { NotesView } from '../notes/NotesView.tsx';
import { OriginalView } from '../original/OriginalView.tsx';
import { BottomSheet } from './BottomSheet.tsx';
import {
  subscribeExplorerState,
  subscribeOpenOriginal,
  subscribeOpenPicker,
  type PickerOpenStep,
} from './navigationBus.ts';
import { PassagePicker } from './PassagePicker.tsx';
import {
  pushRecentPassage,
  readLastPassage,
  readRecentPassages,
  saveLastPassage,
  type RecentPassageItem,
} from './readingHistory.ts';
import { MAX_FONT_SIZE, MIN_FONT_SIZE, resolveTheme, useEditorialSettings } from './theme.ts';
import styles from './EditorialShell.module.css';

export type AppSection = 'conexiones' | 'original' | 'notas' | 'ajustes';

const SECTION_PARAM = 'section';
const MOBILE_SLIDER_THRESHOLDS = [50, 20, 10, 4, 1, -Infinity] as const;
const OT_GENRES = 'law,history,poetry,major-prophets,minor-prophets';
const NT_GENRES = 'gospels,acts,pauline-epistles,general-epistles,revelation';

type TestamentFilter = 'all' | 'ot' | 'nt';

function readInitialSection(): AppSection {
  if (typeof window === 'undefined') {
    return 'conexiones';
  }
  const param = new URL(window.location.href).searchParams.get(SECTION_PARAM);
  if (param === 'conexiones' || param === 'original' || param === 'notas' || param === 'ajustes') {
    return param;
  }
  return 'conexiones';
}

function readPassageFromUrl(core: VizCore): Passage {
  if (typeof window !== 'undefined') {
    const ref = new URL(window.location.href).searchParams.get('ref');
    if (ref !== null) {
      const parsed = parsePassageOsisId(ref, core.versification);
      if (parsed) {
        return parsed;
      }
    }
    const last = readLastPassage(core.versification);
    if (last !== null) {
      return last;
    }
  }
  return { kind: 'chapter', book: 'John', chapter: 19 };
}

function readInitialTranslation(): TranslationId {
  if (typeof window !== 'undefined') {
    const param = new URL(window.location.href).searchParams.get('t');
    if (param !== null && isTranslationId(param)) {
      return param;
    }
    const stored = readPreference(TRANSLATION_PREFERENCE);
    if (stored !== null && isTranslationId(stored)) {
      return stored;
    }
  }
  return 'rv1909';
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

/**
 * Mobile-first editorial shell wrapping the intact cross-reference & arc engine.
 * Synchronizes `?ref=` across Conexiones and Original without losing scroll or verse context.
 */
export function EditorialShell({ core }: { readonly core: VizCore }) {
  const settings = useEditorialSettings();
  const [section, setSection] = useState<AppSection>(readInitialSection);
  const [passage, setPassage] = useState<Passage>(() => readPassageFromUrl(core));
  const [recentPassages, setRecentPassages] = useState<readonly RecentPassageItem[]>(
    readRecentPassages,
  );
  const [translationId, setTranslationId] = useState<TranslationId>(readInitialTranslation);
  const [isSwitchingTranslation, startTranslationTransition] = useTransition();
  const [translationSwitchError, setTranslationSwitchError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerStep, setPickerStep] = useState<PickerOpenStep>('book');
  const [headerHidden, setHeaderHidden] = useState(false);
  const [connectionsMode, setConnectionsMode] = useState<'threads' | 'arcs'>(() =>
    settings.readingOnly || isMobileViewport() ? 'threads' : 'arcs',
  );
  const [minVotes, setMinVotes] = useState<number>(() =>
    isMobileViewport() ? settings.mobileMinVotes : 4,
  );
  const [testamentFilter, setTestamentFilter] = useState<TestamentFilter>('all');
  const [activeLens, setActiveLens] = useState<ConnectionLensId>('all');
  const [activeEra, setActiveEra] = useState<TimelineEraId>('all');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [originalWords, setOriginalWords] = useState<OriginalWordsDataset | null>(() =>
    originalWordsIfLoaded(),
  );
  const [explainRequest, setExplainRequest] = useState<ExplainLinkRequest | null>(null);
  const [apiKey, setApiKey] = useState<string>(() => readGeminiApiKey());
  const [geminiModel, setGeminiModel] = useState<string>(() => readGeminiModel());
  const [testingApi, setTestingApi] = useState(false);
  const [apiStatus, setApiStatus] = useState<{ readonly ok: boolean; readonly message: string } | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<readonly AvailableGeminiModel[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [ntbtStats, setNtbtStats] = useState<NtbtStorageStats | null>(null);
  const [ntbtDownloading, setNtbtDownloading] = useState(false);
  const [ntbtProgress, setNtbtProgress] = useState<NtbtDownloadProgress | null>(null);
  const [ntbtError, setNtbtError] = useState<string | null>(null);
  const ntbtAbortRef = useRef<AbortController | null>(null);
  const lastScrollY = useRef(0);

  useEffect(() => {
    return subscribeExplainConnection((payload) => {
      setExplainRequest(payload);
    });
  }, []);

  // Keep EditorialShell header, active passage, and translation 100% synced with Explorer clicks.
  useEffect(() => {
    return subscribeExplorerState(({ passage: nextPassage, translation: nextTranslation }) => {
      if (nextPassage !== null) {
        setPassage((prev) =>
          toPassageOsisId(prev, core.versification) ===
          toPassageOsisId(nextPassage, core.versification)
            ? prev
            : nextPassage,
        );
      }
      setTranslationId((prev) => (prev === nextTranslation ? prev : nextTranslation));
    });
  }, [core.versification]);

  useEffect(() => {
    if (section !== 'ajustes') {
      return;
    }
    void getStorageStats()
      .then(setStorageStats)
      .catch(() => undefined);
    void getNtbtStorageStats()
      .then(setNtbtStats)
      .catch(() => undefined);
  }, [section]);

  useEffect(() => {
    if (section !== 'original' || originalWords !== null) {
      return;
    }
    let cancelled = false;
    void originalWordsLoader
      .load()
      .then((dataset) => {
        if (!cancelled) {
          setOriginalWords(dataset);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [section, originalWords]);

  // Ensure Spanish locale is active for book names and upstream UI controls.
  useEffect(() => {
    setActiveLocale('es');
    document.documentElement.lang = 'es';
  }, []);

  const activeTranslation = use(translationLoader(translationId).load());

  // Sync URL query params (?ref=, ?t=, ?section=, ?votes=, ?hide=) and notify upstream Explorer via popstate.
  const syncUrl = useCallback(
    (
      nextPassage: Passage,
      nextSection: AppSection,
      nextMode: 'threads' | 'arcs',
      nextVotes: number,
      nextTestament: TestamentFilter = testamentFilter,
      nextTranslation: TranslationId = translationId,
      nextLens: ConnectionLensId = activeLens,
      nextEra: TimelineEraId = activeEra,
    ) => {
      if (typeof window === 'undefined') {
        return;
      }
      const url = new URL(window.location.href);
      url.searchParams.set('ref', toPassageOsisId(nextPassage, core.versification));
      url.searchParams.set('t', nextTranslation);
      if (nextSection === 'conexiones') {
        url.searchParams.delete(SECTION_PARAM);
      } else {
        url.searchParams.set(SECTION_PARAM, nextSection);
      }
      if (nextVotes === -Infinity) {
        url.searchParams.set('votes', 'all');
      } else if (VOTE_THRESHOLDS.includes(nextVotes)) {
        url.searchParams.set('votes', String(nextVotes));
      }
      if (nextTestament === 'ot') {
        url.searchParams.set('hide', NT_GENRES);
      } else if (nextTestament === 'nt') {
        url.searchParams.set('hide', OT_GENRES);
      } else {
        url.searchParams.delete('hide');
      }
      if (nextLens !== 'all') {
        url.searchParams.set('lens', nextLens);
      } else {
        url.searchParams.delete('lens');
      }
      if (nextEra !== 'all') {
        url.searchParams.set('era', nextEra);
      } else {
        url.searchParams.delete('era');
      }
      const base = import.meta.env.BASE_URL;
      const { locale } = splitLocalePath(url.pathname, base);
      const localeBase = locale === null ? base : `${base}${locale}/`;
      const targetPath = nextMode === 'threads' ? `${localeBase}threads/` : localeBase;
      const nextHref = `${targetPath}?${url.searchParams.toString().replaceAll('%2C', ',')}${url.hash}`;
      if (nextHref !== `${url.pathname}${window.location.search}${url.hash}`) {
        window.history.replaceState(null, '', nextHref);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    [core.versification, testamentFilter, translationId, activeLens, activeEra],
  );

  // On first mount on mobile, ensure Threads or high-relevance Arcs + active translation are synced.
  useEffect(() => {
    syncUrl(passage, section, connectionsMode, minVotes, testamentFilter, translationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to browser navigation or upstream Explorer passage/translation changes to keep URL synchronized.
  useEffect(() => {
    const onPopState = () => {
      const params = new URL(window.location.href).searchParams;
      const ref = params.get('ref');
      if (ref) {
        const parsed = parsePassageOsisId(ref, core.versification);
        if (parsed) {
          setPassage(parsed);
        }
      }
      const tParam = params.get('t');
      if (tParam && isTranslationId(tParam)) {
        startTranslationTransition(() => {
          setTranslationId(tParam);
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [core.versification]);

  // Direct jump from PassagePanel ("Leer en Hebreo/Griego →") straight to Original on that exact verse.
  useEffect(() => {
    return subscribeOpenOriginal((targetPassage) => {
      setPassage(targetPassage);
      setHeaderHidden(false);
      setSection('original');
      syncUrl(targetPassage, 'original', connectionsMode, minVotes);
    });
  }, [connectionsMode, minVotes, syncUrl]);

  useEffect(() => {
    return subscribeOpenPicker((step) => {
      setPickerStep(step);
      setPickerOpen(true);
    });
  }, []);

  const handleSelectTranslation = (nextId: TranslationId) => {
    if (nextId === translationId) {
      return;
    }
    setTranslationSwitchError(null);
    startTranslationTransition(async () => {
      try {
        await translationLoader(nextId).load();
      } catch {
        resetTranslation(nextId);
        setTranslationSwitchError(
          'No se pudo descargar esta traducción (verifica tu conexión la primera vez).',
        );
        return;
      }
      writePreference(TRANSLATION_PREFERENCE, nextId);
      cacheDatasets([translationDatasetPath(nextId)]);
      setTranslationId(nextId);
      syncUrl(passage, section, connectionsMode, minVotes, testamentFilter, nextId);
    });
  };

  // Remember last read passage and update recents whenever passage changes.
  useEffect(() => {
    saveLastPassage(passage, core.versification);
    const osis = toPassageOsisId(passage, core.versification);
    const label = formatPassage(passage, core.versification, esBooks);
    setRecentPassages(pushRecentPassage(osis, label));
  }, [passage, core.versification]);

  const handlePassageChange = (next: Passage) => {
    setPassage(next);
    syncUrl(next, section, connectionsMode, minVotes);
  };

  const handleSectionChange = (next: AppSection) => {
    setHeaderHidden(false);
    setSection(next);
    syncUrl(passage, next, connectionsMode, minVotes);
  };

  const handleConnectionsMode = (nextMode: 'threads' | 'arcs') => {
    setConnectionsMode(nextMode);
    syncUrl(passage, section, nextMode, minVotes);
  };

  const handleSliderChange = (index: number) => {
    const threshold = MOBILE_SLIDER_THRESHOLDS[index] ?? 20;
    setMinVotes(threshold);
    syncUrl(passage, section, connectionsMode, threshold);
  };

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const currentY = event.currentTarget.scrollTop;
    const delta = currentY - lastScrollY.current;
    if (currentY > 64 && delta > 10) {
      setHeaderHidden(true);
    } else if (delta < -8 || currentY <= 24) {
      setHeaderHidden(false);
    }
    lastScrollY.current = currentY;
  };

  const passageLabel = formatPassage(passage, core.versification, esBooks);

  const activeVerseRef = useMemo(() => {
    if (passage.kind === 'verse') {
      return core.versification.refAt(passage.verse);
    }
    return { book: passage.book, chapter: passage.chapter, verse: 1 };
  }, [passage, core.versification]);

  const activeVerseIndex = useMemo(
    () => core.versification.indexOf(activeVerseRef) ?? 0,
    [activeVerseRef, core.versification],
  );

  const sliderIndex = Math.max(
    0,
    MOBILE_SLIDER_THRESHOLDS.findIndex((v) => v === minVotes),
  );

  const jumpTarget: AppSection = section === 'original' ? 'conexiones' : 'original';

  return (
    <div className={styles.shell}>
      <header className={styles.topBar} data-hidden={headerHidden && section !== 'conexiones'}>
        <button
          type="button"
          className={styles.passageBtn}
          onClick={() => {
            setPickerOpen(true);
          }}
          aria-label={`Cambiar pasaje actual (${passageLabel})`}
        >
          <span>{passageLabel}</span>
          <svg
            className={styles.chevron}
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <nav className={styles.desktopNav} aria-label="Secciones principales">
          {(
            [
              ['conexiones', 'Conexiones'],
              ['original', 'Original'],
              ['notas', 'Notas'],
              ['ajustes', 'Ajustes'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={styles.desktopNavBtn}
              data-active={section === id}
              aria-current={section === id ? 'page' : undefined}
              onClick={() => {
                handleSectionChange(id);
              }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className={styles.topRightActions}>
          {section === 'conexiones' && (
            <button
              type="button"
              className={styles.readingModeBtn}
              data-active={settings.readingOnly}
              title={
                settings.readingOnly
                  ? 'Mostrar hilos y arcos de conexiones'
                  : 'Apagar hilos/arcos y dejar solo lectura bíblica'
              }
              onClick={() => {
                const next = !settings.readingOnly;
                settings.setReadingOnly(next);
                if (next && connectionsMode !== 'threads') {
                  handleConnectionsMode('threads');
                }
              }}
            >
              {settings.readingOnly ? 'Solo lectura ✓' : 'Solo lectura'}
            </button>
          )}
          <button
            type="button"
            className={styles.themeToggleBtn}
            aria-label={
              resolveTheme(settings.theme) === 'dark'
                ? 'Cambiar a Papel claro'
                : 'Cambiar a Grafito cálido'
            }
            title={
              resolveTheme(settings.theme) === 'dark' ? 'Papel claro' : 'Grafito cálido (noche)'
            }
            onClick={() => {
              const currentResolved = resolveTheme(settings.theme);
              settings.setTheme(currentResolved === 'dark' ? 'light' : 'dark');
            }}
          >
            {resolveTheme(settings.theme) === 'dark' ? (
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={styles.jumpBtn}
            onClick={() => {
              handleSectionChange(jumpTarget);
            }}
          >
            {jumpTarget === 'original' ? 'Original →' : '← Conexiones'}
          </button>
        </div>
      </header>

      <main className={styles.content} data-section={section} onScroll={handleScroll}>
        {/* Keep Explorer mounted so the WebGL arc engine and 344,799 CSR index never reload */}
        <div
          className={styles.connectionsHost}
          style={{ display: section === 'conexiones' ? 'flex' : 'none' }}
          aria-hidden={section !== 'conexiones'}
        >
          <div className={styles.mobileFilterDock} role="region" aria-label="Controles de lectura y conexiones">
            <div className={styles.modeSwitch} role="group" aria-label="Modo de lectura">
              <button
                type="button"
                className={styles.modeBtn}
                data-active={settings.readingOnly}
                onClick={() => {
                  settings.setReadingOnly(true);
                  if (connectionsMode !== 'threads') {
                    handleConnectionsMode('threads');
                  }
                }}
              >
                Lectura
              </button>
              <button
                type="button"
                className={styles.modeBtn}
                data-active={!settings.readingOnly && connectionsMode === 'threads'}
                onClick={() => {
                  settings.setReadingOnly(false);
                  handleConnectionsMode('threads');
                }}
              >
                Hilos
              </button>
              <button
                type="button"
                className={styles.modeBtn}
                data-active={!settings.readingOnly && connectionsMode === 'arcs'}
                onClick={() => {
                  settings.setReadingOnly(false);
                  handleConnectionsMode('arcs');
                }}
              >
                Arcos
              </button>
            </div>
            {!settings.readingOnly && (
              <>
                <label className={styles.sliderWrap}>
                  <span className={styles.sliderLabel}>
                    {minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)} v.`}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={MOBILE_SLIDER_THRESHOLDS.length - 1}
                    step={1}
                    value={sliderIndex}
                    onChange={(event) => {
                      handleSliderChange(Number(event.target.value));
                    }}
                    className={styles.rangeInput}
                    aria-label="Relevancia mínima de conexiones"
                  />
                </label>
                <button
                  type="button"
                  className={styles.filterHelpBtn}
                  data-active={testamentFilter !== 'all' || activeLens !== 'all' || activeEra !== 'all'}
                  onClick={() => {
                    setFilterSheetOpen(true);
                  }}
                  aria-label="Abrir ayuda y filtros de conexiones"
                >
                  {activeLens !== 'all'
                    ? `${CONNECTION_LENSES.find((l) => l.id === activeLens)?.shortLabel ?? 'Lente'} · ${minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)}`}`
                    : activeEra !== 'all'
                      ? `Época · ${minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)}`}`
                      : testamentFilter === 'all'
                        ? `Filtros · ${minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)}`}`
                        : testamentFilter === 'ot'
                          ? `Solo AT · ${minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)}`}`
                          : `Solo NT · ${minVotes === -Infinity ? 'Todas' : `≥${String(minVotes)}`}`}
                </button>
              </>
            )}
          </div>

          <div className={styles.explorerWrap}>
            <Explorer core={core} />
          </div>
        </div>

        {section === 'original' && (
          <OriginalView
            verseIndex={activeVerseIndex}
            versification={core.versification}
            translation={activeTranslation}
            stepDataset={originalWords}
            onSelectVerse={(nextVerse) => {
              handlePassageChange({ kind: 'verse', verse: nextVerse });
            }}
            onOpenInConnections={(nextVerse) => {
              const nextPassage: Passage = { kind: 'verse', verse: nextVerse };
              setPassage(nextPassage);
              setHeaderHidden(false);
              setSection('conexiones');
              syncUrl(nextPassage, 'conexiones', connectionsMode, minVotes);
            }}
          />
        )}

        {section === 'notas' && (
          <NotesView
            currentRefOsis={toPassageOsisId(passage, core.versification)}
            currentRefLabel={passageLabel}
            currentVerseText={activeTranslation.verseText(activeVerseIndex)}
            onOpenRef={(refOsis, targetSection) => {
              const parsed = parsePassageOsisId(refOsis, core.versification);
              if (parsed) {
                setPassage(parsed);
                setHeaderHidden(false);
                setSection(targetSection);
                syncUrl(parsed, targetSection, connectionsMode, minVotes);
              }
            }}
          />
        )}

        {section === 'ajustes' && (
          <section className={styles.readingContainer}>
            <h1 className={styles.chapterTitle}>Ajustes de lectura</h1>
            <InstallLink variant="settings" />

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>
                Traducción bíblica {isSwitchingTranslation ? '(cargando…)' : ''}
              </span>
              <div className={styles.translationGrid} role="group" aria-label="Traducción bíblica">
                {TRANSLATION_MANIFESTS.map((manifest) => (
                  <button
                    key={manifest.id}
                    type="button"
                    className={styles.translationBtn}
                    data-active={translationId === manifest.id}
                    onClick={() => {
                      handleSelectTranslation(manifest.id);
                    }}
                  >
                    <span className={styles.translationAbbr}>{manifest.abbreviation}</span>
                    <span className={styles.translationName}>{manifest.name}</span>
                  </button>
                ))}
              </div>
              {translationSwitchError && (
                <p className={styles.statusErr} role="alert" style={{ marginTop: 8 }}>
                  {translationSwitchError}
                </p>
              )}
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Modo de lectura bíblica</span>
              <div className={styles.segmented} role="group" aria-label="Modo de lectura bíblica">
                <button
                  type="button"
                  className={styles.segBtn}
                  data-active={settings.readingOnly}
                  onClick={() => {
                    settings.setReadingOnly(true);
                    if (connectionsMode !== 'threads') {
                      handleConnectionsMode('threads');
                    }
                  }}
                >
                  Solo lectura (sin hilos)
                </button>
                <button
                  type="button"
                  className={styles.segBtn}
                  data-active={!settings.readingOnly}
                  onClick={() => {
                    settings.setReadingOnly(false);
                  }}
                >
                  Con hilos y arcos
                </button>
              </div>
              <p className={styles.settingHint} style={{ marginTop: 6 }}>
                En «Solo lectura» oculta los hilos y arcos visuales para leer la Biblia limpia; al tocar cualquier versículo sigues teniendo notas NTBT, hebreo/griego, conexiones e IA.
              </p>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Tema de superficie</span>
              <div className={styles.segmented} role="group" aria-label="Tema">
                {(
                  [
                    ['light', 'Papel claro'],
                    ['dark', 'Grafito cálido'],
                    ['system', 'Sistema'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={styles.segBtn}
                    data-active={settings.theme === value}
                    onClick={() => {
                      settings.setTheme(value);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.settingGroup}>
              <label className={styles.settingLabel} htmlFor="font-size-range">
                Tamaño de lectura ({settings.fontSize.toFixed(1)}px)
              </label>
              <input
                id="font-size-range"
                type="range"
                min={MIN_FONT_SIZE}
                max={MAX_FONT_SIZE}
                step={0.5}
                value={settings.fontSize}
                onChange={(event) => {
                  settings.setFontSize(Number(event.target.value));
                }}
                className={styles.rangeInput}
                style={{ width: '100%' }}
              />
              <div className={styles.previewBox}>
                <p className={styles.verseBlock} style={{ marginBottom: 8 }}>
                  <span className={styles.verseNum}>1</span>
                  En el principio crio Dios los cielos y la tierra.
                </p>
                <div className={styles.hebrewPreview}>בְּרֵאשִׁית בָּרָא אֱלֹהִים</div>
              </div>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Umbral inicial de conexiones en móvil</span>
              <div className={styles.segmented} role="group" aria-label="Umbral inicial móvil">
                {(
                  [
                    [20, 'Alta (≥20)'],
                    [10, 'Media (≥10)'],
                    [4, 'Amplia (≥4)'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={styles.segBtn}
                    data-active={settings.mobileMinVotes === value}
                    onClick={() => {
                      settings.setMobileMinVotes(value);
                      setMinVotes(value);
                      syncUrl(passage, section, connectionsMode, value);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Compañero de estudio (Gemini BYOK)</span>
              <div className={styles.fieldStack}>
                <input
                  type="password"
                  className={styles.textInput}
                  placeholder="Clave API de Gemini (solo local)"
                  value={apiKey}
                  onChange={(event) => {
                    setApiKey(event.target.value);
                    saveGeminiApiKey(event.target.value);
                  }}
                  aria-label="Clave API de Gemini"
                />
                <input
                  type="text"
                  className={styles.textInput}
                  placeholder="Identificador de modelo (ej. gemini-2.5-flash)"
                  value={geminiModel}
                  onChange={(event) => {
                    setGeminiModel(event.target.value);
                    saveGeminiModel(event.target.value);
                  }}
                  aria-label="Identificador de modelo Gemini"
                />
                <div className={styles.inlineRow}>
                  <button
                    type="button"
                    className={styles.actionBtn}
                    disabled={testingApi}
                    onClick={() => {
                      setTestingApi(true);
                      setApiStatus(null);
                      void testGeminiConnection(apiKey, geminiModel).then((res) => {
                        setApiStatus(res);
                        setTestingApi(false);
                      });
                    }}
                  >
                    {testingApi ? 'Probando…' : 'Probar conexión'}
                  </button>
                  <button
                    type="button"
                    className={styles.actionBtn}
                    disabled={loadingModels}
                    onClick={() => {
                      setLoadingModels(true);
                      setApiStatus(null);
                      void listAvailableGeminiModels(apiKey)
                        .then((models) => {
                          setAvailableModels(models);
                          setApiStatus({
                            ok: true,
                            message: `${String(models.length)} modelos disponibles. Toca uno para seleccionarlo.`,
                          });
                        })
                        .catch((err: unknown) => {
                          setApiStatus({
                            ok: false,
                            message:
                              err instanceof Error
                                ? err.message
                                : 'No se pudieron consultar los modelos.',
                          });
                        })
                        .finally(() => {
                          setLoadingModels(false);
                        });
                    }}
                  >
                    {loadingModels ? 'Consultando…' : 'Ver modelos de mi clave'}
                  </button>
                </div>
                {apiStatus && (
                  <span className={apiStatus.ok ? styles.statusOk : styles.statusErr}>
                    {apiStatus.message}
                  </span>
                )}
                {availableModels.length > 0 && (
                  <div className={styles.modelsList} role="group" aria-label="Modelos Gemini disponibles">
                    {availableModels.slice(0, 12).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={styles.modelChip}
                        data-active={geminiModel === m.id}
                        title={m.displayName}
                        onClick={() => {
                          setGeminiModel(m.id);
                          saveGeminiModel(m.id);
                        }}
                      >
                        {m.id}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <p className={styles.settingHint}>
                Tu clave jamás se incluye en el código ni se envía a ningún servidor intermedio; se guarda únicamente en localStorage.
              </p>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Almacenamiento local (IndexedDB)</span>
              <p className={styles.settingHint}>
                {storageStats
                  ? `${String(storageStats.explanationsCount)} vínculos en caché · ${String(storageStats.lexiconCount)} análisis originales · ${String(storageStats.bookmarksCount)} notas guardadas (${(storageStats.estimatedBytes / 1024).toFixed(1)} KB)`
                  : 'Calculando uso local…'}
              </p>
              <div className={styles.inlineRow} style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => {
                    void clearAiCache()
                      .then(() => getStorageStats())
                      .then(setStorageStats);
                  }}
                >
                  Limpiar caché de IA (conserva tus notas)
                </button>
              </div>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Notas de estudio NTBT (almacenamiento interno)</span>
              <p className={styles.settingHint}>
                {ntbtStats
                  ? `${String(ntbtStats.booksCount)} / 66 libros guardados en el teléfono (${(ntbtStats.storedBytes / (1024 * 1024)).toFixed(1)} MB comprimidos)${ntbtStats.persisted ? ' · Almacenamiento persistente activo' : ''}`
                  : 'Comprobando libros guardados…'}
              </p>
              {ntbtDownloading && ntbtProgress && (
                <div className={styles.ntbtProgressWrap}>
                  <div className={styles.ntbtProgressTrack}>
                    <div
                      className={styles.ntbtProgressFill}
                      style={{
                        width: `${String(Math.round((ntbtProgress.completed / ntbtProgress.total) * 100))}%`,
                      }}
                    />
                  </div>
                  <span className={styles.settingHint}>
                    Guardando {String(ntbtProgress.completed)} / {String(ntbtProgress.total)} libros…
                  </span>
                </div>
              )}
              {ntbtError && (
                <p className={styles.statusErr} role="alert" style={{ marginTop: 6 }}>
                  {ntbtError}
                </p>
              )}
              <div className={styles.inlineRow} style={{ marginTop: 10 }}>
                {!ntbtDownloading ? (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    disabled={ntbtStats !== null && ntbtStats.booksCount >= 66}
                    onClick={() => {
                      const controller = new AbortController();
                      ntbtAbortRef.current = controller;
                      setNtbtDownloading(true);
                      setNtbtError(null);
                      void downloadAllNtbtBooks({
                        signal: controller.signal,
                        onProgress: (progress) => {
                          setNtbtProgress(progress);
                        },
                      })
                        .then(() => getNtbtStorageStats())
                        .then(setNtbtStats)
                        .catch((err: unknown) => {
                          if (!(err instanceof DOMException && err.name === 'AbortError')) {
                            setNtbtError(
                              err instanceof Error
                                ? err.message
                                : 'No se pudieron descargar todas las notas NTBT.',
                            );
                          }
                          void getNtbtStorageStats().then(setNtbtStats);
                        })
                        .finally(() => {
                          setNtbtDownloading(false);
                          ntbtAbortRef.current = null;
                        });
                    }}
                  >
                    {ntbtStats && ntbtStats.booksCount >= 66
                      ? 'Las 66 notas NTBT están guardadas ✓'
                      : ntbtStats && ntbtStats.booksCount > 0
                        ? `Completar descarga (faltan ${String(66 - ntbtStats.booksCount)})`
                        : 'Guardar notas NTBT en el teléfono (~20 MB)'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    onClick={() => {
                      ntbtAbortRef.current?.abort();
                    }}
                  >
                    Cancelar descarga
                  </button>
                )}
                {ntbtStats && ntbtStats.booksCount > 0 && !ntbtDownloading && (
                  <button
                    type="button"
                    className={styles.actionBtn}
                    onClick={() => {
                      clearNtbtNotesCache();
                      void clearNtbtStoredBooks()
                        .then(() => getNtbtStorageStats())
                        .then(setNtbtStats);
                    }}
                  >
                    Liberar notas NTBT
                  </button>
                )}
              </div>
              <p className={styles.settingHint} style={{ marginTop: 8 }}>
                Cada libro que abras en NTBT también se guarda automáticamente en el almacenamiento interno para leerlo sin conexión.
              </p>
            </div>

            <div className={styles.settingGroup}>
              <span className={styles.settingLabel}>Atribuciones y licencias</span>
              <ul className={styles.creditsList}>
                <li>
                  Motor base: <strong>bible-cross-references</strong> © 2026 Oleksii Trekhleb (Licencia MIT).
                </li>
                <li>
                  Referencias cruzadas (344.799):{' '}
                  <a href="https://www.openbible.info/labs/cross-references/" target="_blank" rel="noreferrer">
                    OpenBible.info
                  </a>{' '}
                  (CC BY 4.0, re-indexadas a KJV).
                </li>
                <li>
                  Lemas hebreos y griegos:{' '}
                  <a href="https://www.STEPBible.org" target="_blank" rel="noreferrer">
                    STEPBible.org
                  </a>{' '}
                  / Tyndale House, Cambridge (CC BY 4.0).
                </li>
                <li>
                  Texto bíblico por defecto: <strong>Reina-Valera 1909</strong> (Dominio público, normalización ortográfica conservadora).
                </li>
                <li>
                  Edición de estudio opcional: <strong>Nueva Traducción BibliaTodo (NTBT)</strong> —{' '}
                  <a href="https://www.bibliatodo.org/es/ntbt/" target="_blank" rel="noreferrer">
                    BibliaTodo Bible Society
                  </a>
                  .
                </li>
                <li>
                  Respaldo opcional en español: <strong>Versión Biblia Libre (VBL)</strong> © 2018–2020 Jonathan Gallagher y Shelly Barrios de Avila (CC BY-SA 4.0).
                </li>
              </ul>
            </div>
          </section>
        )}
      </main>

      <nav className={styles.bottomNav} aria-label="Navegación inferior">
        <button
          type="button"
          className={styles.navBtn}
          data-active={section === 'conexiones'}
          onClick={() => {
            handleSectionChange('conexiones');
          }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M4 18a8 8 0 0 1 16 0" />
            <path d="M8 18a4 4 0 0 1 8 0" />
            <path d="M2 18h20" />
          </svg>
          <span>Conexiones</span>
        </button>

        <button
          type="button"
          className={styles.navBtn}
          data-active={section === 'original'}
          onClick={() => {
            handleSectionChange('original');
          }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>Original</span>
        </button>

        <button
          type="button"
          className={styles.navBtn}
          data-active={section === 'notas'}
          onClick={() => {
            handleSectionChange('notas');
          }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <span>Notas</span>
        </button>

        <button
          type="button"
          className={styles.navBtn}
          data-active={section === 'ajustes'}
          onClick={() => {
            handleSectionChange('ajustes');
          }}
        >
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M12 3v2m0 14v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M3 12h2m14 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
          </svg>
          <span>Ajustes</span>
        </button>
      </nav>

      <PassagePicker
        open={pickerOpen}
        onClose={() => {
          setPickerOpen(false);
          setPickerStep('book');
        }}
        current={passage}
        versification={core.versification}
        translation={activeTranslation}
        recents={recentPassages}
        initialStep={pickerStep}
        onSelect={handlePassageChange}
      />

      <ExplainLinkSheet
        request={explainRequest}
        onClose={() => {
          setExplainRequest(null);
        }}
        versification={core.versification}
        translation={activeTranslation}
      />

      <BottomSheet
        open={filterSheetOpen}
        onClose={() => {
          setFilterSheetOpen(false);
        }}
        title="Filtros y guía de conexiones"
        subtitle="Ajusta cuántas líneas ves en Arcos e Hilos"
      >
        <p className={styles.settingHint} style={{ marginTop: 0, marginBottom: 16 }}>
          Cada arco o hilo une dos versículos relacionados en la Biblia. Empieza con conexiones fuertes para ver las citas principales y abre el filtro cuando quieras explorar ecos más sutiles.
        </p>

        <div className={styles.settingGroup} style={{ paddingTop: 0 }}>
          <span className={styles.settingLabel}>Fuerza mínima del vínculo</span>
          <div className={styles.filterGrid}>
            {(
              [
                [50, 'Muy fuertes (≥50)'],
                [20, 'Recomendado (≥20)'],
                [4, 'Amplio (≥4)'],
                [-Infinity, 'Todas (344.799)'],
              ] as const
            ).map(([votes, label]) => (
              <button
                key={label}
                type="button"
                className={styles.segBtn}
                data-active={minVotes === votes}
                onClick={() => {
                  setMinVotes(votes);
                  syncUrl(passage, section, connectionsMode, votes);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.settingGroup}>
          <span className={styles.settingLabel}>Tipo de conexión (Lentes temáticos)</span>
          <div className={styles.filterGrid}>
            {CONNECTION_LENSES.map((lens) => (
              <button
                key={lens.id}
                type="button"
                className={styles.segBtn}
                data-active={activeLens === lens.id}
                title={lens.description}
                onClick={() => {
                  setActiveLens(lens.id);
                  syncUrl(
                    passage,
                    section,
                    connectionsMode,
                    minVotes,
                    testamentFilter,
                    translationId,
                    lens.id,
                    activeEra,
                  );
                }}
              >
                {lens.shortLabel}
              </button>
            ))}
          </div>
          {activeLens !== 'all' && (
            <p className={styles.settingHint} style={{ marginTop: 8 }}>
              {CONNECTION_LENSES.find((l) => l.id === activeLens)?.description}
            </p>
          )}
        </div>

        <div className={styles.settingGroup}>
          <span className={styles.settingLabel}>Línea de tiempo bíblica (Épocas)</span>
          <div className={styles.filterGrid}>
            {TIMELINE_ERAS.map((era) => (
              <button
                key={era.id}
                type="button"
                className={styles.segBtn}
                data-active={activeEra === era.id}
                title={era.span}
                onClick={() => {
                  setActiveEra(era.id);
                  const targetPassage =
                    era.id !== 'all'
                      ? (parsePassageOsisId(era.startRef, core.versification) ?? passage)
                      : passage;
                  if (era.id !== 'all') {
                    setPassage(targetPassage);
                  }
                  syncUrl(
                    targetPassage,
                    section,
                    connectionsMode,
                    minVotes,
                    testamentFilter,
                    translationId,
                    activeLens,
                    era.id,
                  );
                }}
              >
                {era.label}
              </button>
            ))}
          </div>
          <p className={styles.settingHint} style={{ marginTop: 8 }}>
            Toca una época para filtrar las conexiones de esa etapa histórica y situarte en su pasaje de inicio.
          </p>
        </div>

        <div className={styles.settingGroup} style={{ borderBottom: 0 }}>
          <span className={styles.settingLabel}>Testamento visible</span>
          <div className={styles.segmented}>
            {(
              [
                ['all', 'Toda la Biblia'],
                ['ot', 'Solo AT'],
                ['nt', 'Solo NT'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={styles.segBtn}
                data-active={testamentFilter === val}
                onClick={() => {
                  setTestamentFilter(val);
                  syncUrl(passage, section, connectionsMode, minVotes, val);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
