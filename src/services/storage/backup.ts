import type { BookmarkKind, BookmarkRecord, StudyMessage } from './types.ts';

export interface BackupPayload {
  readonly version: 1;
  readonly exportedAt: string;
  readonly bookmarks: readonly BookmarkRecord[];
}

export function exportBookmarksJson(bookmarks: readonly BookmarkRecord[]): string {
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    bookmarks,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

const KIND_LABELS: Readonly<Record<BookmarkKind, string>> = {
  connection: 'Conexión',
  hebrew: 'Hebreo',
  greek: 'Griego',
};

export function exportBookmarksMarkdown(bookmarks: readonly BookmarkRecord[]): string {
  const lines: string[] = [
    '# Notas y Glosario — Estudio Bíblico',
    '',
    `Exportado: ${new Date().toISOString().slice(0, 10)} · ${String(bookmarks.length)} entradas`,
    '',
  ];

  for (const item of bookmarks) {
    lines.push(`## ${item.title}`);
    lines.push(
      `- **Tipo:** ${KIND_LABELS[item.kind]} | **ID:** \`${item.id}\` | **Ref:** \`${item.ref}\`${item.strongs ? ` | **Strong:** \`${item.strongs}\`` : ''}`,
    );
    if (item.summary.trim()) {
      lines.push('');
      lines.push(`> ${item.summary.trim()}`);
    }
    if (item.note.trim()) {
      lines.push('');
      lines.push(`**Nota personal:** ${item.note.trim()}`);
    }
    if (item.thread.length > 0) {
      lines.push('');
      lines.push('### Hilo de estudio');
      for (const msg of item.thread) {
        const speaker = msg.role === 'user' ? 'Lector' : 'Compañero';
        lines.push(`- **${speaker}:** ${msg.text.replaceAll('\n', ' ')}`);
      }
    }
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  return lines.join('\n');
}

function isBookmarkKind(value: unknown): value is BookmarkKind {
  return value === 'connection' || value === 'hebrew' || value === 'greek';
}

function sanitizeThread(value: unknown): StudyMessage[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const result: StudyMessage[] = [];
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) {
      continue;
    }
    const rec = raw as Record<string, unknown>;
    const role = rec['role'];
    const text = rec['text'];
    if ((role === 'user' || role === 'assistant') && typeof text === 'string' && text.trim()) {
      result.push({
        id: typeof rec['id'] === 'string' ? rec['id'] : `msg-${String(result.length)}`,
        role,
        text,
        createdAt:
          typeof rec['createdAt'] === 'string' ? rec['createdAt'] : new Date().toISOString(),
      });
    }
  }
  return result;
}

export function parseImportedBookmarksJson(rawJson: string): BookmarkRecord[] {
  const parsed = JSON.parse(rawJson) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        'bookmarks' in parsed &&
        Array.isArray((parsed as { bookmarks: unknown }).bookmarks)
      ? (parsed as { bookmarks: unknown[] }).bookmarks
      : null;

  if (!list) {
    throw new Error('El archivo JSON no contiene un respaldo válido de notas.');
  }

  const now = new Date().toISOString();
  const valid: BookmarkRecord[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec['id'] !== 'string' || typeof rec['title'] !== 'string') {
      continue;
    }
    valid.push({
      id: rec['id'],
      kind: isBookmarkKind(rec['kind']) ? rec['kind'] : 'connection',
      title: rec['title'],
      ref: typeof rec['ref'] === 'string' ? rec['ref'] : '',
      ...(typeof rec['targetRef'] === 'string' ? { targetRef: rec['targetRef'] } : {}),
      ...(typeof rec['strongs'] === 'string' ? { strongs: rec['strongs'] } : {}),
      ...(typeof rec['lemma'] === 'string' ? { lemma: rec['lemma'] } : {}),
      summary: typeof rec['summary'] === 'string' ? rec['summary'] : '',
      note: typeof rec['note'] === 'string' ? rec['note'] : '',
      thread: sanitizeThread(rec['thread']),
      createdAt: typeof rec['createdAt'] === 'string' ? rec['createdAt'] : now,
      updatedAt: typeof rec['updatedAt'] === 'string' ? rec['updatedAt'] : now,
    });
  }
  return valid;
}

export function parseImportedBookmarksMarkdown(markdown: string): BookmarkRecord[] {
  const sections = markdown.split(/^## /m).slice(1);
  const now = new Date().toISOString();
  const records: BookmarkRecord[] = [];

  for (let i = 0; i < sections.length; i += 1) {
    const block = sections[i] ?? '';
    const lines = block.split(/\r?\n/);
    const title = (lines[0] ?? '').trim();
    if (!title) {
      continue;
    }

    const metaLine = lines.find((l) => l.startsWith('- **Tipo:**')) ?? '';
    const kind: BookmarkKind = metaLine.includes('Hebreo')
      ? 'hebrew'
      : metaLine.includes('Griego')
        ? 'greek'
        : 'connection';
    const idMatch = /\*\*ID:\*\*\s*`([^`]+)`/.exec(metaLine);
    const refMatch = /\*\*Ref:\*\*\s*`([^`]+)`/.exec(metaLine);
    const strongsMatch = /\*\*Strong:\*\*\s*`([^`]+)`/.exec(metaLine);

    const summaryLine = lines.find((l) => l.startsWith('> ')) ?? '';
    const summary = summaryLine.replace(/^>\s*/, '').trim();

    const noteLine = lines.find((l) => l.startsWith('**Nota personal:**')) ?? '';
    const note = noteLine.replace(/^\*\*Nota personal:\*\*\s*/, '').trim();

    const thread: StudyMessage[] = [];
    for (const line of lines) {
      if (line.startsWith('- **Lector:**')) {
        thread.push({
          id: `md-${String(i)}-${String(thread.length)}`,
          role: 'user',
          text: line.replace(/^- \*\*Lector:\*\*\s*/, '').trim(),
          createdAt: now,
        });
      } else if (line.startsWith('- **Compañero:**')) {
        thread.push({
          id: `md-${String(i)}-${String(thread.length)}`,
          role: 'assistant',
          text: line.replace(/^- \*\*Compañero:\*\*\s*/, '').trim(),
          createdAt: now,
        });
      }
    }

    records.push({
      id: idMatch?.[1] ?? `md-import-${String(i)}-${Date.now()}`,
      kind,
      title,
      ref: refMatch?.[1] ?? '',
      ...(strongsMatch?.[1] ? { strongs: strongsMatch[1] } : {}),
      summary,
      note,
      thread,
      createdAt: now,
      updatedAt: now,
    });
  }

  return records;
}
