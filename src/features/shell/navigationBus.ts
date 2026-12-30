import type { Passage } from '../../core/bible/passage.ts';
import type { TranslationId } from '../../core/datasets/ids.ts';

export interface ExplorerStatePayload {
  readonly passage: Passage | null;
  readonly translation: TranslationId;
}

export type PickerOpenStep = 'book' | 'chapter';

type ExplorerStateListener = (payload: ExplorerStatePayload) => void;
type OpenOriginalListener = (passage: Passage) => void;
type OpenPickerListener = (step: PickerOpenStep) => void;

const explorerStateListeners = new Set<ExplorerStateListener>();
const openOriginalListeners = new Set<OpenOriginalListener>();
const openPickerListeners = new Set<OpenPickerListener>();

/** Notifies the editorial shell whenever the user selects a passage or translation inside Explorer. */
export function notifyExplorerState(payload: ExplorerStatePayload): void {
  for (const listener of explorerStateListeners) {
    listener(payload);
  }
}

export function subscribeExplorerState(listener: ExplorerStateListener): () => void {
  explorerStateListeners.add(listener);
  return () => {
    explorerStateListeners.delete(listener);
  };
}

/** Jumps immediately to the Original (Hebrew/Greek) view focused on the given passage. */
export function requestOpenOriginal(passage: Passage): void {
  for (const listener of openOriginalListeners) {
    listener(passage);
  }
}

export function subscribeOpenOriginal(listener: OpenOriginalListener): () => void {
  openOriginalListeners.add(listener);
  return () => {
    openOriginalListeners.delete(listener);
  };
}

/** Opens the Book & Chapter picker directly on the requested step ('book' or 'chapter'). */
export function requestOpenPicker(step: PickerOpenStep = 'book'): void {
  for (const listener of openPickerListeners) {
    listener(step);
  }
}

export function subscribeOpenPicker(listener: OpenPickerListener): () => void {
  openPickerListeners.add(listener);
  return () => {
    openPickerListeners.delete(listener);
  };
}
