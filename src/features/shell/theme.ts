import { useEffect, useState } from 'react';

export type ThemePreference = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'bible-study:theme';
const FONT_SIZE_STORAGE_KEY = 'bible-study:font-size';
const MOBILE_MIN_VOTES_KEY = 'bible-study:mobile-min-votes';
const READING_ONLY_KEY = 'bible-study:reading-only';

export const DEFAULT_FONT_SIZE = 18.5;
export const MIN_FONT_SIZE = 17;
export const MAX_FONT_SIZE = 22;
export const DEFAULT_MOBILE_MIN_VOTES = 20;

const LIGHT_THEME_COLOR = '#FAF8F4';
const DARK_THEME_COLOR = '#161412';

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private mode restrictions.
  }
}

export function readThemePreference(): ThemePreference {
  const stored = readStorage(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') {
    return stored;
  }
  return 'light';
}

export function resolveTheme(pref: ThemePreference): 'light' | 'dark' {
  if (pref === 'light' || pref === 'dark') {
    return pref;
  }
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(pref: ThemePreference): 'light' | 'dark' {
  const resolved = resolveTheme(pref);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset['theme'] = resolved;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) {
      meta.content = resolved === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
    }
  }
  return resolved;
}

export function readReadingFontSize(): number {
  const raw = readStorage(FONT_SIZE_STORAGE_KEY);
  const parsed = raw !== null ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= MIN_FONT_SIZE && parsed <= MAX_FONT_SIZE) {
    return parsed;
  }
  return DEFAULT_FONT_SIZE;
}

export function applyReadingFontSize(sizePx: number): void {
  const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, sizePx));
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--reading-font-size', `${String(clamped)}px`);
  }
}

export function readMobileMinVotes(): number {
  const raw = readStorage(MOBILE_MIN_VOTES_KEY);
  if (raw === 'all') {
    return -Infinity;
  }
  const parsed = raw !== null ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 0) {
    return parsed;
  }
  return DEFAULT_MOBILE_MIN_VOTES;
}

export function readReadingOnly(): boolean {
  return readStorage(READING_ONLY_KEY) === 'true';
}

export function applyReadingOnly(enabled: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset['readingOnly'] = enabled ? 'true' : 'false';
  }
}

export function useEditorialSettings() {
  const [theme, setThemeState] = useState<ThemePreference>(readThemePreference);
  const [fontSize, setFontSizeState] = useState<number>(readReadingFontSize);
  const [mobileMinVotes, setMobileMinVotesState] = useState<number>(readMobileMinVotes);
  const [readingOnly, setReadingOnlyState] = useState<boolean>(readReadingOnly);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system' || typeof window === 'undefined') {
      return;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      applyTheme('system');
    };
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
    };
  }, [theme]);

  useEffect(() => {
    applyReadingFontSize(fontSize);
  }, [fontSize]);

  useEffect(() => {
    applyReadingOnly(readingOnly);
  }, [readingOnly]);

  const setTheme = (next: ThemePreference) => {
    writeStorage(THEME_STORAGE_KEY, next);
    setThemeState(next);
  };

  const setFontSize = (next: number) => {
    const clamped = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, next));
    writeStorage(FONT_SIZE_STORAGE_KEY, String(clamped));
    setFontSizeState(clamped);
  };

  const setMobileMinVotes = (next: number) => {
    writeStorage(MOBILE_MIN_VOTES_KEY, next === -Infinity ? 'all' : String(next));
    setMobileMinVotesState(next);
  };

  const setReadingOnly = (next: boolean) => {
    writeStorage(READING_ONLY_KEY, next ? 'true' : 'false');
    setReadingOnlyState(next);
  };

  return {
    theme,
    setTheme,
    fontSize,
    setFontSize,
    mobileMinVotes,
    setMobileMinVotes,
    readingOnly,
    setReadingOnly,
  } as const;
}
