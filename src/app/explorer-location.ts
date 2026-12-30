import { GENRES } from '../core/bible/genres.ts';
import { parsePassageOsisId, toPassageOsisId, type Passage } from '../core/bible/passage.ts';
import type { Versification } from '../core/bible/versification.ts';
import type { TranslationId } from '../core/datasets/ids.ts';
import { DEFAULT_TRANSLATION_ID } from '../translations/registry.ts';
import {
  DEFAULT_LINK_FILTER,
  VOTE_THRESHOLDS,
  type LinkFilter,
} from '../visualizations/shared/link-filter.ts';
import {
  isConnectionLensId,
  isTimelineEraId,
} from '../visualizations/shared/connection-lenses.ts';
import { LOCALE_PARAM, localeFromParams } from '../i18n/locale-choice.ts';
import type { LocaleId } from '../i18n/locale-id.ts';
import { localePathSegment, splitLocalePath } from '../i18n/locale-path.ts';
import { DEFAULT_LOCALE_ID } from '../i18n/registry.ts';
import { translationFromParams, TRANSLATION_PARAM } from './translation-choice.ts';

/** URL query parameter holding the focused passage as an OSIS ID (`?ref=John.3.16`, `?ref=Isa.53`). */
const PASSAGE_PARAM = 'ref';
/** The minimum number of votes, when it isn't the default: a number, or `all` for no minimum. */
const VOTES_PARAM = 'votes';
/** Hidden genres, comma-separated, e.g. `hide=law,history`. */
const HIDE_PARAM = 'hide';
/** Thematic connection lens, e.g. `lens=messianic`. */
const LENS_PARAM = 'lens';
/** Biblical timeline era filter, e.g. `era=life-of-christ`. */
const ERA_PARAM = 'era';

/** A page of the explorer: which view it shows, and where. */
export interface ViewRoute<Id extends string> {
  readonly id: Id;
  /** Path relative to the site's base: `''` for the home page, or e.g. `'threads/'`. */
  readonly path: string;
}

/** What the URL says: the active view, the focused passage, the link filter and the text. */
export interface ExplorerLocation<Id extends string> {
  readonly view: Id;
  readonly passage: Passage | null;
  readonly filter: LinkFilter;
  readonly translation: TranslationId;
  /**
   * The language the interface speaks. A link naming one reads as its author read it; a link
   * naming none reads in the recipient's own language, which is the case for English authors,
   * since `?lang=en` is left out to keep a plain link plain.
   */
  readonly locale: LocaleId;
}

/** Unknown thresholds and genres fall back to the defaults. */
function parseFilter(params: URLSearchParams): LinkFilter {
  const votes = params.get(VOTES_PARAM);
  const minVotes = votes === 'all' ? -Infinity : Number(votes);
  const hidden = new Set((params.get(HIDE_PARAM) ?? '').split(','));
  const rawLens = params.get(LENS_PARAM);
  const rawEra = params.get(ERA_PARAM);
  return {
    minVotes:
      votes !== null && VOTE_THRESHOLDS.includes(minVotes)
        ? minVotes
        : DEFAULT_LINK_FILTER.minVotes,
    hiddenGenres: new Set(GENRES.filter(({ id }) => hidden.has(id)).map(({ id }) => id)),
    ...(rawLens !== null && isConnectionLensId(rawLens) && rawLens !== 'all'
      ? { lens: rawLens }
      : {}),
    ...(rawEra !== null && isTimelineEraId(rawEra) && rawEra !== 'all' ? { era: rawEra } : {}),
  };
}

/** `threads`, `threads/` and `threads/index.html` all name the `threads/` page. */
function normalizePath(path: string): string {
  const withoutIndex = path.endsWith('index.html') ? path.slice(0, -'index.html'.length) : path;
  return withoutIndex === '' || withoutIndex.endsWith('/') ? withoutIndex : `${withoutIndex}/`;
}

/**
 * Reads the view, the passage, the filter and the translation from a URL. Unknown paths show the
 * home view (the first route), an unknown passage shows none, and unknown filter values keep the
 * defaults.
 *
 * `defaultTranslation` is a function of the language rather than a value, because the two are not
 * independent: a reader who has never chosen a translation should get the one that matches the
 * language they are reading in. Resolving the language first and asking for its translation
 * afterwards is what keeps the two in step — ask a store instead and a URL reached by pressing
 * Back can answer with last page's language, which is how a `?lang=pt` entry ended up showing the
 * Portuguese interface over the English Bible.
 */
export function parseExplorerUrl<Id extends string>(
  url: URL,
  base: string,
  routes: readonly [ViewRoute<Id>, ...ViewRoute<Id>[]],
  versification: Versification,
  defaultTranslation: (locale: LocaleId) => TranslationId,
  defaultLocale: LocaleId,
): ExplorerLocation<Id> {
  const { locale: pathLocale, rest } = splitLocalePath(url.pathname, base);
  const path = normalizePath(rest);
  const route = routes.find((candidate) => candidate.path === path) ?? routes[0];
  const id = url.searchParams.get(PASSAGE_PARAM);
  // The path wins over `?lang=`, because the file served at that path is already in that
  // language: its title, its description and its `lang` were decided before the app ran, and a
  // query parameter cannot change any of them. Nothing that was ever shared is affected — no
  // link predates the language paths, so no saved link carries one.
  const locale = pathLocale ?? localeFromParams(url.searchParams) ?? defaultLocale;
  return {
    view: route.id,
    passage: id === null ? null : (parsePassageOsisId(id, versification) ?? null),
    filter: parseFilter(url.searchParams),
    translation: translationFromParams(url.searchParams) ?? defaultTranslation(locale),
    locale,
  };
}

/**
 * The translation a URL need not name for this reader: the one they land on without a `?t=`. For
 * a reader on the default translation that is the default, and their links stay plain; for anyone
 * else nothing may be left out, or the URL would reopen on a different text than it shows.
 */
export function plainTranslationFor(preferred: TranslationId): TranslationId | null {
  return preferred === DEFAULT_TRANSLATION_ID ? DEFAULT_TRANSLATION_ID : null;
}

/**
 * The language a URL need not name for this reader, on the same reasoning as the translation
 * above: a URL naming none is read in the reader's own language, so the only language safe to
 * leave out is the one they would land on anyway.
 *
 * Without this, an address that explicitly says `?lang=en` loses it the first time the app
 * rebuilds the URL — and the next read fills the gap from the reader's own preference instead,
 * so a Portuguese reader following an English link is quietly moved back to Portuguese.
 */
export function plainLocaleFor(preferred: LocaleId): LocaleId | null {
  return preferred === DEFAULT_LOCALE_ID ? DEFAULT_LOCALE_ID : null;
}

/**
 * The URL (path and query, without the origin) that shows a passage in a view with a filter.
 * Defaults are left out, so a plain link stays plain.
 */
export function explorerUrl(
  route: ViewRoute<string>,
  {
    passage,
    filter,
    translation,
    locale,
  }: Pick<ExplorerLocation<string>, 'passage' | 'filter' | 'translation' | 'locale'>,
  base: string,
  versification: Versification,
  /**
   * The translation the URL need not name, because a reader opening it would land on that one
   * anyway: their own standing choice. `null` names the translation whatever it is, which is what
   * a link meant for someone else needs — their choice must not quietly replace its text.
   */
  omitTranslation: TranslationId | null = DEFAULT_TRANSLATION_ID,
  /** The language the URL need not name, for the same reason. See `plainLocaleFor`. */
  omitLocale: LocaleId | null = DEFAULT_LOCALE_ID,
): string {
  // A language other than the default lives in the path, so the query need not repeat it. The
  // default language has no segment of its own and keeps naming itself in the query where it has
  // to — see `plainLocaleFor`.
  const localeSegment = localePathSegment(locale);
  const params = new URLSearchParams();
  if (passage !== null) {
    params.set(PASSAGE_PARAM, toPassageOsisId(passage, versification));
  }
  if (translation !== omitTranslation) {
    params.set(TRANSLATION_PARAM, translation);
  }
  if (localeSegment === '' && locale !== omitLocale) {
    params.set(LOCALE_PARAM, locale);
  }
  if (filter.minVotes !== DEFAULT_LINK_FILTER.minVotes) {
    params.set(VOTES_PARAM, filter.minVotes === -Infinity ? 'all' : String(filter.minVotes));
  }
  if (filter.hiddenGenres.size > 0) {
    const hidden = GENRES.filter(({ id }) => filter.hiddenGenres.has(id)).map(({ id }) => id);
    params.set(HIDE_PARAM, hidden.join(','));
  }
  if (filter.lens && filter.lens !== 'all') {
    params.set(LENS_PARAM, filter.lens);
  }
  if (filter.era && filter.era !== 'all') {
    params.set(ERA_PARAM, filter.era);
  }
  // Commas are fine in a query and far more readable than %2C.
  const query = params.toString().replaceAll('%2C', ',');
  return `${base}${localeSegment}${route.path}${query === '' ? '' : `?${query}`}`;
}

/**
 * The same address with the language moved out of the query and into the path, or `null` where
 * there is nothing to move.
 *
 * Links shared before the language paths existed name their language as `?lang=pt`, and they go
 * on working exactly as they did. This quietly rewrites one in the address bar on arrival, so
 * that the link the reader then copies, or the one their browser bookmarks, is the shape that
 * previews in Portuguese when it is shared on. The rewrite itself moves one parameter and
 * touches nothing else, `utm_` tags and the fragment included — though the first navigation the
 * reader makes afterwards rebuilds the query from the app's own state, as it always has, and
 * drops anything the app does not own.
 */
export function localeUpgradeUrl<Id extends string>(
  url: URL,
  base: string,
  routes: readonly [ViewRoute<Id>, ...ViewRoute<Id>[]],
): string | null {
  // Only ever rewrite an address this app actually serves. Without this the rewrite happily
  // invented paths out of whatever it was given — a link from another deployment became this
  // one's home page, a doubled slash became a URL that 404s, and `/base/en/` became `/base/pt/en/`.
  if (!url.pathname.startsWith(base)) {
    return null;
  }
  const { locale: pathLocale, rest } = splitLocalePath(url.pathname, base);
  if (pathLocale !== null) {
    return null;
  }
  const path = normalizePath(rest);
  if (!routes.some((candidate) => candidate.path === path)) {
    return null;
  }
  const locale = localeFromParams(url.searchParams);
  const segment = locale === null ? '' : localePathSegment(locale);
  if (segment === '') {
    return null;
  }
  const params = new URLSearchParams(url.searchParams);
  params.delete(LOCALE_PARAM);
  const query = params.toString().replaceAll('%2C', ',');
  return `${base}${segment}${path}${query === '' ? '' : `?${query}`}${url.hash}`;
}
