import { describe, expect, it } from 'vitest';
import { normalizeRv1909Text, normalizeRv1909Verses } from './rv1909-normalizer.ts';

describe('RV1909 conservative orthography normalizer', () => {
  it('normalizes obsolete 1909 standalone accent marks including capitalized variants', () => {
    const sample =
      'Á la luz llamó Día, é hizo señal, ó dijo: Fué así, fuí yo, dió fruto, vió Dios, ví la fé en tí. FUÉ, VIO, TÍ.';
    const { text } = normalizeRv1909Text(sample);
    expect(text).toBe(
      'A la luz llamó Día, e hizo señal, o dijo: Fue así, fui yo, dio fruto, vio Dios, vi la fe en ti. FUE, VIO, TI.',
    );
  });

  it('preserves all modern Spanish diacritics without modification', () => {
    const protectedText =
      'Él dijo a tú y a mí: sí, sé que dé té más allá y aún está aquí.';
    const { text, replacements } = normalizeRv1909Text(protectedText);
    expect(text).toBe(protectedText);
    expect(replacements).toHaveLength(0);
  });

  it('does not alter accented vowels inside words', () => {
    const sample = 'Llamó, habló, envió, sirvió, movió, oyó, está, allá, también, corazón.';
    const { text, replacements } = normalizeRv1909Text(sample);
    expect(text).toBe(sample);
    expect(replacements).toHaveLength(0);
  });

  it('produces an accurate audit report across verses', () => {
    const { texts, audit } = normalizeRv1909Verses([
      { ref: 'Gen.1.3', text: 'Y dijo Dios: Sea la luz: y fué la luz.' },
      { ref: 'Gen.1.4', text: 'Y vió Dios que la luz era buena.' },
      { ref: 'Gen.1.11', text: 'Hierba que dé simiente en él, más aún.' },
    ]);
    expect(texts[0]).toBe('Y dijo Dios: Sea la luz: y fue la luz.');
    expect(texts[1]).toBe('Y vio Dios que la luz era buena.');
    expect(texts[2]).toBe('Hierba que dé simiente en él, más aún.');
    expect(audit.touchedVerses).toBe(2);
    expect(audit.totalReplacements).toBe(2);
    expect(audit.countsByWord['fué']).toBe(1);
    expect(audit.countsByWord['vió']).toBe(1);
    expect(audit.examples).toHaveLength(2);
  });
});
