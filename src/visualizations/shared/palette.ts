import { GENRES, type GenreId } from '../../core/bible/genres.ts';

/** Background of every visualization (warm sepia graphite surface for WebGL readability). */
export const VIZ_SURFACE = '#161412';

/**
 * Editorial muted palette for book genres: warm terracotta/ochre/umber tones for OT and
 * restrained slate/sage/indigo tones for NT — zero neon rainbow saturation.
 */
export const GENRE_COLORS: Readonly<Record<GenreId, string>> = {
  law: '#b5634d',
  history: '#c27d52',
  poetry: '#b8924c',
  'major-prophets': '#9e5a63',
  'minor-prophets': '#8c8a52',
  gospels: '#4f7a8c',
  acts: '#5a8572',
  'pauline-epistles': '#5d7396',
  'general-epistles': '#6b8b83',
  revelation: '#886e99',
};

export type Rgb = readonly [red: number, green: number, blue: number];

/** Converts `#rrggbb` into linear-light-agnostic sRGB channels in [0, 1]. */
export function hexToRgb(hex: string): Rgb {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const [, red = '0', green = '0', blue = '0'] = match;
  return [parseInt(red, 16) / 255, parseInt(green, 16) / 255, parseInt(blue, 16) / 255];
}

/** Genre colors as RGB channels, indexed by genre ordinal (for WebGL uniforms). */
export const GENRE_RGB: readonly Rgb[] = GENRES.map((genre) => hexToRgb(GENRE_COLORS[genre.id]));

/** Genre colors as hex strings, indexed by genre ordinal (for Canvas 2D). */
export const GENRE_HEX: readonly string[] = GENRES.map((genre) => GENRE_COLORS[genre.id]);
