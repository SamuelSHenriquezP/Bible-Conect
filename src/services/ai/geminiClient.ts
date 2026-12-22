import type { LinkExplanation, StudyMessage, StudyPreset } from '../storage/types.ts';
import {
  buildLinkExplanationPrompt,
  buildPresetInstruction,
  STUDY_SYSTEM_PROMPT,
  trimHistoryForApi,
} from './prompts.ts';

const API_KEY_STORAGE = 'bible-study:gemini-api-key';
const MODEL_STORAGE = 'bible-study:gemini-model';

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

export function readGeminiApiKey(): string {
  try {
    return window.localStorage.getItem(API_KEY_STORAGE)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed === '') {
      window.localStorage.removeItem(API_KEY_STORAGE);
    } else {
      window.localStorage.setItem(API_KEY_STORAGE, trimmed);
    }
  } catch {
    // Ignore storage errors.
  }
}

export function readGeminiModel(): string {
  try {
    const stored = window.localStorage.getItem(MODEL_STORAGE)?.trim();
    return stored && stored.length > 0 ? stored : DEFAULT_GEMINI_MODEL;
  } catch {
    return DEFAULT_GEMINI_MODEL;
  }
}

export function saveGeminiModel(model: string): void {
  try {
    const trimmed = model.trim();
    window.localStorage.setItem(MODEL_STORAGE, trimmed || DEFAULT_GEMINI_MODEL);
  } catch {
    // Ignore storage errors.
  }
}

export class GeminiClientError extends Error {
  readonly code: 'offline' | 'missing_key' | 'invalid_key' | 'quota' | 'aborted' | 'network' | 'parse';
  constructor(
    code: GeminiClientError['code'],
    message: string,
  ) {
    super(message);
    this.name = 'GeminiClientError';
    this.code = code;
  }
}

interface GeminiContent {
  readonly role: 'user' | 'model';
  readonly parts: readonly { readonly text: string }[];
}

interface GeminiResponse {
  readonly candidates?: readonly {
    readonly content?: {
      readonly parts?: readonly { readonly text?: string }[];
    };
  }[];
  readonly error?: { readonly message?: string; readonly code?: number };
}

async function callGemini(params: {
  readonly contents: readonly GeminiContent[];
  readonly systemInstruction?: string | undefined;
  readonly jsonMode?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly apiKeyOverride?: string | undefined;
  readonly modelOverride?: string | undefined;
}): Promise<string> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GeminiClientError(
      'offline',
      'Sin conexión a internet. Tu caché local y notas guardadas siguen disponibles.',
    );
  }

  const apiKey = (params.apiKeyOverride ?? readGeminiApiKey()).trim();
  if (!apiKey) {
    throw new GeminiClientError(
      'missing_key',
      'Configura tu clave API de Gemini en Ajustes para usar el compañero de estudio.',
    );
  }

  const model = (params.modelOverride ?? readGeminiModel()).trim() || DEFAULT_GEMINI_MODEL;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const body: Record<string, unknown> = {
    contents: params.contents,
    generationConfig: {
      temperature: params.jsonMode ? 0.2 : 0.45,
      ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  if (params.systemInstruction) {
    body['systemInstruction'] = { parts: [{ text: params.systemInstruction }] };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(params.signal !== undefined ? { signal: params.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new GeminiClientError('aborted', 'Consulta detenida.');
    }
    throw new GeminiClientError(
      'network',
      'No se pudo conectar con Gemini. Verifica tu conexión e inténtalo de nuevo.',
    );
  }

  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new GeminiClientError(
        'invalid_key',
        'La clave API de Gemini no es válida o no tiene permiso para este modelo. Revísala en Ajustes.',
      );
    }
    if (response.status === 429) {
      throw new GeminiClientError(
        'quota',
        'Cuota de Gemini agotada temporalmente. Espera unos momentos o revisa tu plan en Google AI Studio.',
      );
    }
    if (response.status === 404) {
      throw new GeminiClientError(
        'network',
        `El modelo "${model}" no fue encontrado. Actualiza el identificador del modelo en Ajustes.`,
      );
    }
    throw new GeminiClientError(
      'network',
      `Error del servicio Gemini (HTTP ${String(response.status)}).`,
    );
  }

  const data = (await response.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? '')
    .join('')
    .trim();

  if (!text) {
    throw new GeminiClientError('parse', 'Gemini devolvió una respuesta vacía.');
  }
  return text;
}

function stripJsonFence(raw: string): string {
  return raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

export async function generateLinkExplanation(params: {
  readonly sourceRef: string;
  readonly sourceText: string;
  readonly targetRef: string;
  readonly targetText: string;
  readonly sharedLemma?: string | null | undefined;
  readonly signal?: AbortSignal | undefined;
}): Promise<LinkExplanation> {
  const prompt = buildLinkExplanationPrompt(params);
  const raw = await callGemini({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    systemInstruction: STUDY_SYSTEM_PROMPT,
    jsonMode: true,
    signal: params.signal,
  });

  try {
    const parsed = JSON.parse(stripJsonFence(raw)) as Partial<LinkExplanation>;
    const validTypes = new Set([
      'cita_literal',
      'alusion',
      'eco_tematico',
      'paralelo',
      'contraste',
    ]);
    const validConfidence = new Set(['alta', 'media', 'baja']);
    return {
      tipo: validTypes.has(parsed.tipo ?? '') ? (parsed.tipo as LinkExplanation['tipo']) : 'eco_tematico',
      resumen: typeof parsed.resumen === 'string' && parsed.resumen.trim() ? parsed.resumen.trim() : 'Vínculo temático registrado en la base de referencias cruzadas.',
      textoCompartido:
        typeof parsed.textoCompartido === 'string' && parsed.textoCompartido.trim()
          ? parsed.textoCompartido.trim()
          : '—',
      matizOriginal:
        typeof parsed.matizOriginal === 'string' && parsed.matizOriginal.trim()
          ? parsed.matizOriginal.trim()
          : null,
      confianza: validConfidence.has(parsed.confianza ?? '')
        ? (parsed.confianza as LinkExplanation['confianza'])
        : 'media',
    };
  } catch {
    throw new GeminiClientError(
      'parse',
      'No se pudo interpretar la ficha estructurada de Gemini. Intenta regenerarla.',
    );
  }
}

export async function askStudyCompanion(params: {
  readonly anchorContext: string;
  readonly extraContext?: string | undefined;
  readonly history: readonly StudyMessage[];
  readonly userQuestion: string;
  readonly preset: StudyPreset;
  readonly signal?: AbortSignal | undefined;
}): Promise<string> {
  const recent = trimHistoryForApi(params.history);
  const presetGuide = buildPresetInstruction(params.preset);
  const contextHeader = [
    'CONTEXTO ANCLADO:',
    params.anchorContext,
    params.extraContext ? `\nCONTEXTO AMPLIADO (VERSÍCULOS VECINOS):\n${params.extraContext}` : '',
    presetGuide ? `\n${presetGuide}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const contents: GeminiContent[] = [
    { role: 'user', parts: [{ text: contextHeader }] },
    {
      role: 'model',
      parts: [{ text: 'Entendido. Me anclo en este texto exacto para ayudarte a estudiarlo.' }],
    },
    ...recent.map((msg) => ({
      role: (msg.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      parts: [{ text: msg.text }],
    })),
    { role: 'user', parts: [{ text: params.userQuestion }] },
  ];

  return callGemini({
    contents,
    systemInstruction: STUDY_SYSTEM_PROMPT,
    jsonMode: false,
    signal: params.signal,
  });
}

export async function testGeminiConnection(
  apiKey: string,
  model: string,
  signal?: AbortSignal,
): Promise<{ readonly ok: boolean; readonly message: string }> {
  try {
    const reply = await callGemini({
      contents: [{ role: 'user', parts: [{ text: 'Responde únicamente: Conexión verificada.' }] }],
      apiKeyOverride: apiKey,
      modelOverride: model,
      signal,
    });
    return { ok: true, message: reply.slice(0, 80) || 'Conexión verificada.' };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : 'Error desconocido al probar conexión.',
    };
  }
}

export interface AvailableGeminiModel {
  readonly id: string;
  readonly displayName: string;
}

interface ModelsListResponse {
  readonly models?: readonly {
    readonly name?: string;
    readonly displayName?: string;
    readonly supportedGenerationMethods?: readonly string[];
  }[];
}

export async function listAvailableGeminiModels(
  apiKey: string,
  signal?: AbortSignal,
): Promise<readonly AvailableGeminiModel[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new GeminiClientError('offline', 'Sin conexión para consultar tus modelos disponibles.');
  }
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new GeminiClientError('missing_key', 'Pega primero tu clave API de Gemini.');
  }

  let response: Response;
  try {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmed)}`,
      { ...(signal !== undefined ? { signal } : {}) },
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new GeminiClientError('aborted', 'Consulta cancelada.');
    }
    throw new GeminiClientError('network', 'No se pudo consultar la lista de modelos de Gemini.');
  }

  if (!response.ok) {
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new GeminiClientError('invalid_key', 'La clave API no es válida o no tiene permisos.');
    }
    throw new GeminiClientError(
      'network',
      `Error al listar modelos (HTTP ${String(response.status)}).`,
    );
  }

  const data = (await response.json()) as ModelsListResponse;
  const items: AvailableGeminiModel[] = [];
  for (const m of data.models ?? []) {
    const methods = m.supportedGenerationMethods ?? [];
    if (!methods.includes('generateContent') || !m.name) {
      continue;
    }
    const id = m.name.replace(/^models\//, '');
    if (!id.toLowerCase().includes('gemini')) {
      continue;
    }
    items.push({
      id,
      displayName: m.displayName?.trim() || id,
    });
  }

  // Prioritize Flash / Flash-Lite / Hydrogen models (best for free tier & speed).
  const rank = (id: string) => {
    const lower = id.toLowerCase();
    if (lower.includes('flash-lite')) return 0;
    if (lower.includes('flash')) return 1;
    if (lower.includes('hydrogen')) return 2;
    return 3;
  };
  return items.sort((a, b) => rank(a.id) - rank(b.id) || b.id.localeCompare(a.id));
}

export async function generateRawJson<T>(params: {
  readonly prompt: string;
  readonly signal?: AbortSignal | undefined;
}): Promise<T> {
  const raw = await callGemini({
    contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
    systemInstruction: STUDY_SYSTEM_PROMPT,
    jsonMode: true,
    signal: params.signal,
  });
  try {
    return JSON.parse(stripJsonFence(raw)) as T;
  } catch {
    throw new GeminiClientError(
      'parse',
      'La respuesta JSON de Gemini no tuvo el formato esperado. Intenta nuevamente.',
    );
  }
}
