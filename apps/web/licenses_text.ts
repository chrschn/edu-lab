/** The text of `licenses.txt`, which the web build writes next to `index.html`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Dependency } from 'rollup-plugin-license';

const repoRoot = path.resolve(import.meta.dirname, '../..');

/** Where a dependency's source can be found. */
function sourceOf(dependency: Dependency): string | null {
  const { repository, homepage } = dependency;
  if (typeof repository === 'string') return repository;
  return repository?.url ?? homepage;
}

/** License texts of packages that state them only in comments, which minification strips. */
const KNOWN_LICENSE_TEXTS: ReadonlyMap<string, string> = new Map([
  [
    'qrcode-generator',
    `MIT License

Copyright (c) 2009 Kazuhiko Arase

URL: http://www.d-project.com/

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The word 'QR Code' is registered trademark of DENSO WAVE INCORPORATED
http://www.denso-wave.com/qrcode/faqpatent-e.html`,
  ],
]);

/** Stands in for the license text that some packages (e.g. Blockly's) don't ship. */
function missingLicenseText(dependency: Dependency): string {
  const known = dependency.name ? KNOWN_LICENSE_TEXTS.get(dependency.name) : undefined;
  if (known) return known;
  return dependency.license === 'Apache-2.0'
    ? '(The package contains no license text. Its license, the Apache License 2.0, is at the end of this file.)'
    : '(The package contains no license text.)';
}

/** The text of `licenses.txt`: the licenses of the lab and of everything bundled with it. */
export function licensesText(dependencies: Dependency[]): string {
  const read = (file: string): string => fs.readFileSync(path.join(repoRoot, file), 'utf-8').trim();
  const packages = dependencies
    // The workspace packages are the lab itself.
    .filter((dependency) => !dependency.name?.startsWith('@edulab/'))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
    .map((dependency) => {
      const source = sourceOf(dependency);
      return [
        `${dependency.name ?? '(unnamed)'} ${dependency.version ?? ''}`.trim(),
        `License: ${dependency.license ?? 'not stated'}`,
        ...(source ? [`Source: ${source}`] : []),
        '',
        dependency.licenseText?.trim() ?? missingLicenseText(dependency),
        ...(dependency.noticeText ? ['', dependency.noticeText.trim()] : []),
      ].join('\n');
    });
  return [
    'EDU Lab is licensed under the Apache License 2.0, whose text is at the end of this file.',
    read('NOTICE'),
    read('THIRD_PARTY_NOTICES.md'),
    `npm packages bundled into this app (${packages.length}):`,
    ...packages,
    `Roboto (fonts):\n\n${read('apps/web/src/assets/fonts/OFL-roboto.txt')}`,
    `Roboto Condensed (fonts):\n\n${read('apps/web/src/assets/fonts/OFL-roboto-condensed.txt')}`,
    // Last, as it applies to the lab, the Material Symbols, and the Blockly media.
    read('LICENSE'),
  ].join(`\n\n${'='.repeat(80)}\n\n`);
}
