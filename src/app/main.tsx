import { translationDatasetPath } from '../core/datasets/paths.ts';
import { EditorialShell } from '../features/shell/EditorialShell.tsx';
import {
  applyReadingFontSize,
  applyTheme,
  readReadingFontSize,
  readThemePreference,
} from '../features/shell/theme.ts';
import { mount } from '../shared/lib/mount.tsx';
import { VizDataBoundary } from '../visualizations/shared/components/VizDataBoundary.tsx';
import { translationLoader, vizCoreLoader } from '../visualizations/shared/viz-data.ts';
import { registerOfflineCache } from './register-offline-cache.ts';
import {
  initialPreferredLocale,
  setActiveLocale,
  setPreferredLocale,
} from '../i18n/locale-choice.ts';
import { getLocale } from '../i18n/registry.ts';
import { localeFromPath } from '../i18n/locale-path.ts';
import { initialChoice } from './initial-choice.ts';
import { LOCALE_PREFERENCE, TRANSLATION_PREFERENCE } from '../shared/lib/preference-keys.ts';
import { readPreference } from '../shared/lib/preferences.ts';

// Apply saved editorial theme (default: warm ivory paper) and reading font size before first paint.
applyTheme(readThemePreference());
applyReadingFontSize(readReadingFontSize());

const url = new URL(window.location.href);
const { locale, translation } = initialChoice(
  url.searchParams,
  {
    locale: readPreference(LOCALE_PREFERENCE) ?? 'es',
    translation: readPreference(TRANSLATION_PREFERENCE) ?? 'rv1909',
  },
  navigator.languages,
  localeFromPath(url.pathname, import.meta.env.BASE_URL),
);
setActiveLocale(locale);
setPreferredLocale(initialPreferredLocale(navigator.languages));
document.documentElement.lang = getLocale(locale).tag;

const loadingTranslation = translationLoader(translation).load();
void loadingTranslation.catch(() => undefined);

mount(<VizDataBoundary>{(core) => <EditorialShell core={core} />}</VizDataBoundary>);

Promise.allSettled([vizCoreLoader.load(), loadingTranslation]).then(
  ([core, text]) => {
    if (core.status === 'rejected') {
      return;
    }
    registerOfflineCache(text.status === 'fulfilled' ? [translationDatasetPath(translation)] : []);
  },
  () => undefined,
);
