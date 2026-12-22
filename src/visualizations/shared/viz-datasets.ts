import {
  crossReferencesDatasetPath,
  originalWordsDatasetPath,
  translationDatasetPath,
} from '../../core/datasets/paths.ts';
import { CROSS_REFERENCE_SOURCE_MANIFESTS } from '../../cross-references/registry.ts';
import type { CrossReferenceSourceManifest } from '../../cross-references/source-manifest.ts';
import { DEFAULT_TRANSLATION_ID } from '../../translations/registry.ts';

/** The cross-reference source the visualizations draw. */
export function vizCrossReferenceSource(): CrossReferenceSourceManifest {
  const manifest = CROSS_REFERENCE_SOURCE_MANIFESTS.find(
    ({ enabledByDefault }) => enabledByDefault,
  );
  if (!manifest) {
    throw new Error('No cross-reference source is enabled by default.');
  }
  return manifest;
}

/**
 * The datasets precached for the default reading experience, including the Original section.
 */
export function sharedDatasetPaths(): readonly string[] {
  return [
    crossReferencesDatasetPath(vizCrossReferenceSource().id),
    translationDatasetPath(DEFAULT_TRANSLATION_ID),
    originalWordsDatasetPath('stepbible'),
  ];
}
