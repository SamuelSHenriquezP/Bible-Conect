import { parsePassageOsisId, toPassageOsisId, type Passage } from '../../core/bible/passage.ts';
import type { Versification } from '../../core/bible/versification.ts';

const LAST_PASSAGE_KEY = 'bible-study:last-passage';
const RECENT_PASSAGES_KEY = 'bible-study:recent-passages';
const MAX_RECENTS = 5;

export interface RecentPassageItem {
  readonly osis: string;
  readonly label: string;
}

export function readLastPassage(versification: Versification): Passage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LAST_PASSAGE_KEY);
    if (!raw) {
      return null;
    }
    return parsePassageOsisId(raw, versification) ?? null;
  } catch {
    return null;
  }
}

export function saveLastPassage(passage: Passage, versification: Versification): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LAST_PASSAGE_KEY, toPassageOsisId(passage, versification));
  } catch {
    // Ignore storage errors.
  }
}

export function readRecentPassages(): readonly RecentPassageItem[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RECENT_PASSAGES_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is RecentPassageItem =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as RecentPassageItem).osis === 'string' &&
        typeof (item as RecentPassageItem).label === 'string',
    );
  } catch {
    return [];
  }
}

export function pushRecentPassage(osis: string, label: string): readonly RecentPassageItem[] {
  const existing = readRecentPassages().filter((item) => item.osis !== osis);
  const next = [{ osis, label }, ...existing].slice(0, MAX_RECENTS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_PASSAGES_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors.
    }
  }
  return next;
}
