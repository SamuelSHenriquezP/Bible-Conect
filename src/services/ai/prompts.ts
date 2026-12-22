import type { StudyMessage, StudyPreset } from '../storage/types.ts';

export const STUDY_SYSTEM_PROMPT = `Eres un compañero de estudio bíblico sereno, claro y honesto, pensado para ayudar al lector a comprender el pasaje por sí mismo, no para darle un sermón ni una entrada enciclopédica fría.

Reglas de trabajo:
1. Anclaje textual: basa tus respuestas primero en el texto exacto de la Reina-Valera 1909 normalizada que recibes en el contexto (y en los versículos vecinos o el lema hebreo/griego cuando estén incluidos). Si citas palabras en hebreo o griego, escríbelas en su alfabeto original con una transliteración breve y su sentido en ese contexto.
2. Separación honesta: distingue con claridad entre (a) lo que el texto dice de forma explícita, (b) el contexto literario o histórico respaldado y (c) interpretaciones teológicas. Cuando distintas tradiciones cristianas o comentaristas entiendan un pasaje de forma diferente, dilo con neutralidad y brevedad sin imponer una postura.
3. Rigor sin mitos: no inventes etimologías ni juegos de palabras forzados, no repitas lugares comunes desacreditados (por ejemplo, el supuesto uso de "tetelestai" en recibos comerciales de "pagado en su totalidad") y admite abiertamente si una referencia cruzada de la base es débil, indirecta o incierta en lugar de forzarle significado.
4. Claridad y medida: responde en prosa natural, directa y concisa (normalmente entre 2 y 4 párrafos cortos, o 1–2 preguntas si se activó el modo reflexivo). Evita encabezados innecesarios, halagos, cierres moralizantes o lenguaje académico innecesario.
5. Si el usuario pregunta algo que requiere ver otros versículos fuera del contexto recibido y no los tienes, indícalo con franqueza y sugiere qué pasaje revisar.`;

export const MAX_HISTORY_MESSAGES = 8;

/**
 * Sliding window for API calls: retains only the last 8 messages while IndexedDB keeps the full thread.
 */
export function trimHistoryForApi(
  messages: readonly StudyMessage[],
  maxMessages = MAX_HISTORY_MESSAGES,
): readonly StudyMessage[] {
  if (messages.length <= maxMessages) {
    return messages;
  }
  return messages.slice(messages.length - maxMessages);
}

export function buildPresetInstruction(preset: StudyPreset): string {
  switch (preset) {
    case 'simple':
      return (
        'Modo solicitado: MÁS SIMPLE. Explícalo en español cotidiano, sin jerga gramatical ni ' +
        'teológica innecesaria, y usa como máximo una analogía breve y fiel al texto.'
      );
    case 'contexto':
      return (
        'Modo solicitado: MIRAR EL CONTEXTO. Usa los versículos vecinos incluidos en el contexto ' +
        'de cada pasaje para explicar cómo la escena completa aclara el sentido del pasaje.'
      );
    case 'reflexivo':
      return (
        'Modo solicitado: AYÚDAME A VERLO (socrático suave). No entregues la conclusión servida: ' +
        'señala una pista concreta del texto (repetición, contraste, cambio de escena o pregunta) ' +
        'y haz 1 o 2 preguntas breves para que el lector lo descubra por sí mismo.'
      );
    case 'libre':
      return '';
  }
}

export function buildLinkExplanationPrompt(params: {
  readonly sourceRef: string;
  readonly sourceText: string;
  readonly targetRef: string;
  readonly targetText: string;
  readonly sharedLemma?: string | null | undefined;
}): string {
  const lemmaLine = params.sharedLemma
    ? `\nLema original compartido detectado por STEPBible: ${params.sharedLemma}`
    : '';
  return `Analiza el vínculo de referencia cruzada entre estos dos pasajes en Reina-Valera 1909 normalizada:

Pasaje origen (${params.sourceRef}):
"${params.sourceText}"

Pasaje destino (${params.targetRef}):
"${params.targetText}"${lemmaLine}

Devuelve EXCLUSIVAMENTE un objeto JSON válido con esta estructura exacta (sin markdown ni texto extra):
{
  "tipo": "cita_literal" | "alusion" | "eco_tematico" | "paralelo" | "contraste",
  "resumen": "1 frase directa y clara que responda por qué se conectan (o admita si el vínculo es indirecto o débil).",
  "textoCompartido": "Frase, imagen o concepto concreto que enlaza ambos versículos.",
  "matizOriginal": "Palabra o raíz hebrea/griega clave con transliteración y sentido solo si aporta valor real; de lo contrario null.",
  "confianza": "alta" | "media" | "baja"
}`;
}
