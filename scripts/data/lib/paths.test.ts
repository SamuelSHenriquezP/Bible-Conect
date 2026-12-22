import { sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_DIR,
  RAW_DATA_DIR,
  REPO_ROOT,
  SOURCES_FILE,
  publicFilePath,
  rawFilePath,
} from './paths.ts';

const posix = (p: string) => p.replaceAll(sep, '/');

describe("the pipeline's paths", () => {
  it('are all inside the repository', () => {
    for (const path of [SOURCES_FILE, RAW_DATA_DIR, PUBLIC_DIR]) {
      expect(path.startsWith(REPO_ROOT)).toBe(true);
    }
  });

  it('point at the places the README documents', () => {
    expect(posix(SOURCES_FILE).endsWith('/data/sources.json')).toBe(true);
    expect(posix(RAW_DATA_DIR).endsWith('/data/raw')).toBe(true);
    expect(posix(PUBLIC_DIR).endsWith('/public')).toBe(true);
  });

  it('resolve a raw file under data/raw', () => {
    expect(posix(rawFilePath('bsb.txt'))).toBe(`${posix(RAW_DATA_DIR)}/bsb.txt`);
  });

  it('resolve a generated dataset under public', () => {
    expect(posix(publicFilePath('data/translations/bsb.json'))).toBe(
      `${posix(PUBLIC_DIR)}/data/translations/bsb.json`,
    );
  });
});
