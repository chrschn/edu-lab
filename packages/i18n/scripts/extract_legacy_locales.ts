/**
 * One-off porting aid: extracts the block texts of the legacy Blockly fork's `msg/js/<locale>.js`
 * into `src/locales/generated/<locale>.json` (git-ignored), to copy entries into `src/locales/`.
 * Run with `pnpm --filter @edulab/i18n run extract:legacy [path/to/blockly/msg/js]`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Extracts the `Blockly.Msg.KEY = "value";` assignments of a legacy message file. */
export function parseLegacyBlocklyMsgJs(source: string): Record<string, string> {
  const result: Record<string, string> = {};
  const regex = /^Blockly\.Msg\.([A-Za-z0-9_]+)\s*=\s*("(?:[^"\\]|\\.)*");/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    const key = match[1];
    try {
      const value = JSON.parse(match[2]) as string;
      result[key] = value;
    } catch {
      result[key] = match[2].slice(1, -1);
    }
  }
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const legacyDir = process.argv[2] || path.resolve(process.cwd(), '../../../blockly/msg/js');
  const outDir = path.resolve(process.cwd(), 'src/locales/generated');
  fs.mkdirSync(outDir, { recursive: true });

  for (const locale of ['en', 'de']) {
    const file = path.join(legacyDir, `${locale}.js`);
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, 'utf8');
      const parsed = parseLegacyBlocklyMsgJs(content);
      fs.writeFileSync(path.join(outDir, `${locale}.json`), JSON.stringify(parsed, null, 2));
      console.log(`Extracted ${Object.keys(parsed).length} keys for locale '${locale}'`);
    }
  }
}
