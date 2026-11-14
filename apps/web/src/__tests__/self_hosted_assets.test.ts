import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** All files below `dir` with one of the extensions. */
function filesIn(dir: string, extensions: string[]): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .flatMap((entry) =>
      entry.isFile() && extensions.includes(path.extname(entry.name))
        ? [path.join(entry.parentPath, entry.name)]
        : [],
    );
}

/** URLs of other origins; XML namespaces such as the SVG one are names, not requests. */
function externalUrls(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^\s'")]+/g)]
    .map(([url]) => url)
    .filter((url) => !url.startsWith('http://www.w3.org/'));
}

describe('self-hosted assets', () => {
  // Fonts, icons, and media are copied into the repository (see THIRD_PARTY_NOTICES.md) and
  // served from the lab's origin.
  const files = [path.join(WEB_DIR, 'index.html'), ...filesIn(path.join(WEB_DIR, 'src'), ['.css'])];

  it.each(files.map((file) => [path.relative(WEB_DIR, file), file]))(
    '%s loads nothing from other origins',
    (_name, file) => {
      expect(externalUrls(fs.readFileSync(file, 'utf-8'))).toEqual([]);
    },
  );
});
