import { useEffect, useRef, useState } from 'react';
import { askStudyCompanion } from '../../services/ai/geminiClient.ts';
import type { StudyMessage, StudyPreset } from '../../services/storage/types.ts';
import styles from './StudyThread.module.css';

interface StudyThreadProps {
  readonly anchorContext: string;
  readonly buildNeighborContext?: () => string;
  readonly messages: readonly StudyMessage[];
  readonly onMessagesChange: (next: readonly StudyMessage[], contextIncluded?: boolean) => void;
  readonly onSaveToNotes?: () => void;
  readonly savedInNotes?: boolean;
  readonly onStartConversation?: () => void;
}

const PRESET_LABELS: Readonly<Record<Exclude<StudyPreset, 'libre'>, string>> = {
  simple: 'Más simple',
  contexto: 'Mirar el contexto',
  reflexivo: 'Ayúdame a verlo',
};

const PRESET_PROMPTS: Readonly<Record<Exclude<StudyPreset, 'libre'>, string>> = {
  simple: 'Explícamelo de forma más simple y cotidiana.',
  contexto: 'Muéstrame cómo el contexto de los versículos vecinos aclara este pasaje.',
  reflexivo: 'Ayúdame a verlo por mí mismo con una pista del texto y una pregunta.',
};

function createId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`;
}

export function StudyThread({
  anchorContext,
  buildNeighborContext,
  messages,
  onMessagesChange,
  onSaveToNotes,
  savedInNotes = false,
  onStartConversation,
}: StudyThreadProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const abortRef = useRef<AbortController | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      abortRef.current?.abort();
    };
  }, []);

  const handleInputResize = (value: string) => {
    setInput(value);
    const el = textareaRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${String(Math.min(el.scrollHeight, 132))}px`;
    }
  };

  const sendQuestion = async (questionText: string, preset: StudyPreset) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading || !online) {
      return;
    }

    setError(null);
    setConfirmClear(false);
    onStartConversation?.();

    const userMsg: StudyMessage = {
      id: createId(),
      role: 'user',
      text: trimmed,
      preset,
      createdAt: new Date().toISOString(),
    };
    const nextWithUser = [...messages, userMsg];
    const includeContext = preset === 'contexto';
    onMessagesChange(nextWithUser, includeContext);

    if (preset === 'libre') {
      handleInputResize('');
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const extraContext =
        includeContext && buildNeighborContext ? buildNeighborContext() : undefined;
      const reply = await askStudyCompanion({
        anchorContext,
        extraContext,
        history: messages,
        userQuestion: trimmed,
        preset,
        signal: controller.signal,
      });

      const assistantMsg: StudyMessage = {
        id: createId(),
        role: 'assistant',
        text: reply,
        preset,
        createdAt: new Date().toISOString(),
      };
      onMessagesChange([...nextWithUser, assistantMsg], includeContext);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar la consulta.';
      setError(msg);
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  return (
    <section className={styles.threadSection} aria-label="Compañero de estudio">
      <div className={styles.toolbar}>
        <h3 className={styles.heading}>Compañero de estudio</h3>
        <div className={styles.actions}>
          {onSaveToNotes && (
            <button
              type="button"
              className={styles.subtleBtn}
              data-saved={savedInNotes}
              onClick={onSaveToNotes}
            >
              {savedInNotes ? 'Guardado en notas' : 'Guardar en notas'}
            </button>
          )}
          {messages.length > 0 && !confirmClear && (
            <button
              type="button"
              className={styles.subtleBtn}
              onClick={() => {
                setConfirmClear(true);
              }}
            >
              Limpiar hilo
            </button>
          )}
          {confirmClear && (
            <span className={styles.inlineConfirm}>
              <span>¿Borrar diálogo?</span>
              <button
                type="button"
                className={styles.confirmBtn}
                onClick={() => {
                  onMessagesChange([]);
                  setConfirmClear(false);
                }}
              >
                Sí
              </button>
              <button
                type="button"
                className={styles.subtleBtn}
                onClick={() => {
                  setConfirmClear(false);
                }}
              >
                No
              </button>
            </span>
          )}
        </div>
      </div>

      {messages.length > 0 && (
        <div className={styles.messages}>
          {messages.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className={styles.userMessage}>
                {msg.preset && msg.preset !== 'libre' && (
                  <span className={styles.presetTag}>{PRESET_LABELS[msg.preset]}</span>
                )}
                {msg.text}
              </div>
            ) : (
              <div key={msg.id} className={styles.assistantMessage}>
                {msg.text.split(/\n{2,}/).map((para, idx) => (
                  <p key={idx}>{para.trim()}</p>
                ))}
              </div>
            ),
          )}
        </div>
      )}

      <div className={styles.chipsRow} role="group" aria-label="Modos de estudio rápido">
        {(['simple', 'contexto', 'reflexivo'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            className={styles.chip}
            disabled={loading || !online}
            onClick={() => {
              void sendQuestion(PRESET_PROMPTS[preset], preset);
            }}
          >
            {PRESET_LABELS[preset]}
          </button>
        ))}
      </div>

      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          void sendQuestion(input, 'libre');
        }}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          className={styles.textarea}
          placeholder="Pregunta algo sobre este pasaje…"
          value={input}
          disabled={!online || loading}
          onChange={(event) => {
            handleInputResize(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void sendQuestion(input, 'libre');
            }
          }}
          aria-label="Pregunta algo sobre este pasaje"
        />
        {loading ? (
          <button type="button" className={styles.stopBtn} onClick={handleStop}>
            Detener
          </button>
        ) : (
          <button
            type="submit"
            className={styles.sendBtn}
            disabled={!online || input.trim() === ''}
          >
            Enviar
          </button>
        )}
      </form>

      {!online && (
        <p className={styles.notice} role="status">
          Sin conexión para nuevas preguntas; tu historial guardado sigue disponible.
        </p>
      )}
      {error && (
        <p className={styles.errorNotice} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
