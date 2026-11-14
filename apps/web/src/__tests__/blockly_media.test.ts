import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const MEDIA_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../public/blockly/media',
);

describe('self-hosted Blockly media', () => {
  // Blockly loads these from the `media` option passed to `Blockly.inject`: the sounds played
  // when blocks are attached (click), detached (disconnect), or deleted, plus its own images.
  const files = [
    ...['click', 'disconnect', 'delete'].flatMap((n) => [`${n}.mp3`, `${n}.ogg`, `${n}.wav`]),
    'sprites.png',
    'handclosed.cur',
    'handdelete.cur',
  ];

  it.each(files)('contains %s', (file) => {
    expect(fs.statSync(path.join(MEDIA_DIR, file)).size).toBeGreaterThan(0);
  });
});
