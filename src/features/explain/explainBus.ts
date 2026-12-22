import type { VerseIndex } from '../../core/bible/verse-ref.ts';

export interface ExplainConnectionPayload {
  readonly sourceVerse: VerseIndex;
  readonly targetVerse: VerseIndex;
}

type Listener = (payload: ExplainConnectionPayload) => void;
const listeners = new Set<Listener>();

export function requestExplainConnection(payload: ExplainConnectionPayload): void {
  for (const listener of listeners) {
    listener(payload);
  }
}

export function subscribeExplainConnection(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
