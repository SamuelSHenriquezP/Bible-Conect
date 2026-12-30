import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  clearNtbtNotesCache,
  loadNtbtBookNotes,
  sanitizeNtbtHtml,
} from './ntbtNotes.ts';

describe('sanitizeNtbtHtml', () => {
  it('preserves allowed editorial tags and lang/dir attributes', () => {
    const input =
      '<h2>Título</h2><p>Texto con <em>énfasis</em> y <bdi lang="he" dir="rtl">בְּרֵאשִׁית</bdi>.</p><ul><li>Punto</li></ul>';
    expect(sanitizeNtbtHtml(input)).toBe(input);
  });

  it('strips scripts, styles, event handlers, and disallowed tags', () => {
    const input =
      '<script>alert(1)</script><style>body{color:red}</style><p onclick="evil()" style="color:red">Hola <iframe src="x"></iframe><a href="javascript:alert(1)">link</a></p>';
    expect(sanitizeNtbtHtml(input)).toBe('<p>Hola link</p>');
  });

  it('rejects invalid dir or lang attribute values', () => {
    const input = '<span dir="javascript:x" lang="123 bad">ok</span>';
    expect(sanitizeNtbtHtml(input)).toBe('<span>ok</span>');
  });
});

describe('loadNtbtBookNotes', () => {
  beforeEach(() => {
    clearNtbtNotesCache();
    vi.restoreAllMocks();
  });

  it('fetches once per book and caches the result', async () => {
    const payload = {
      bookId: 'Gen',
      name: 'Génesis',
      edition: 'estudio',
      attribution: 'BibliaTodo Bible Society',
      verses: { '1.1': { nota: '<p>Nota de prueba</p>' } },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => JSON.stringify(payload),
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = await loadNtbtBookNotes('Gen');
    const second = await loadNtbtBookNotes('Gen');
    expect(first).toEqual(payload);
    expect(second).toEqual(payload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null and evicts cache entry on HTTP error', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    vi.stubGlobal('fetch', fetchMock);

    const first = await loadNtbtBookNotes('Exod');
    expect(first).toBeNull();
    const second = await loadNtbtBookNotes('Exod');
    expect(second).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
