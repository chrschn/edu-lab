import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as util from 'node:util';
import * as zlib from 'node:zlib';

/** A MicroPython runtime image that a program is embedded into. */
export type MicroPythonRuntime = 'microbit-v1' | 'microbit-v2' | 'calliope-v3';

const RESOURCE_DIR = fileURLToPath(new URL('../resources/micropython/', import.meta.url));

/** Libraries that a Calliope V3 program can import; they are inlined into `main.py`. */
const CALLIOPE_V3_LIBRARIES = ['callibot2', 'sht31', 'tcs3472', 'tm1637'] as const;

// micro:bit V1 runtimes read the script from a fixed flash block.
const V1_SCRIPT_ADDRESS = 0x3e000;
const V1_MAX_BLOCK_SIZE = 8188;

// MicroPython filesystem of the nRF52833 runtimes (micro:bit V2, Calliope V3).
const FS_START_ADDRESS = 0x6d000;
// Flash region end 0x73000 minus the scratch page.
const FS_END_ADDRESS = 0x72000;
const FS_CHUNK_SIZE = 128;
// The first and last byte of a chunk point to the previous and next chunk.
const FS_CHUNK_DATA_SIZE = 126;
const MAIN_PY_HEADER = [0xfe, 0xff, 0x07, ...Buffer.from('main.py', 'ascii')];

/** Extended Linear Address record of the UICR (0x1000xxxx), which ends the flash data. */
const UICR_RECORD = ':020000041000EA';

const gunzip = util.promisify(zlib.gunzip);
const runtimeCache = new Map<MicroPythonRuntime, Promise<string>>();

/** The Intel HEX of the runtime image. */
function loadRuntimeHex(runtime: MicroPythonRuntime): Promise<string> {
  let hex = runtimeCache.get(runtime);
  if (!hex) {
    const file = path.join(RESOURCE_DIR, `${runtime.replace('-', '_')}_runtime.hex.gz`);
    hex = fs.readFile(file).then(async (gz) => (await gunzip(gz)).toString('ascii'));
    // A failed read is retried on the next compile.
    hex.catch(() => runtimeCache.delete(runtime));
    runtimeCache.set(runtime, hex);
  }
  return hex;
}

/** The runtime image with the script as `main.py`, as Intel HEX; throws if the script is too big. */
export async function buildMicroPythonHex(
  runtime: MicroPythonRuntime,
  script: string,
): Promise<string> {
  const runtimeHex = await loadRuntimeHex(runtime);
  const source = runtime === 'calliope-v3' ? await inlineLibraries(script) : script;
  const bytes = Buffer.from(source.replace(/\r\n?/g, '\n'), 'utf8');
  if (bytes.length === 0) return runtimeHex;
  return runtime === 'microbit-v1'
    ? embedV1Script(runtimeHex, bytes)
    : embedFilesystem(runtimeHex, bytes);
}

/** The script with each `from <library> import …` line replaced by the library's source. */
export async function inlineLibraries(script: string): Promise<string> {
  const inlined = new Set<string>();
  const lines: string[] = [];
  for (const line of script.split('\n')) {
    const moduleName = /^from\s+(\w+)(?:\.\w+)*\s+import\s/.exec(line)?.[1];
    const library = CALLIOPE_V3_LIBRARIES.find((name) => name === moduleName);
    if (!library) {
      lines.push(line);
    } else if (!inlined.has(library)) {
      inlined.add(library);
      const file = path.join(RESOURCE_DIR, 'libraries', `${library}.py`);
      lines.push((await fs.readFile(file, 'utf8')).replace(/\n$/, ''));
    }
  }
  return lines.join('\n');
}

/** Inserts the script block of a micro:bit V1 runtime before the runtime's last five records. */
function embedV1Script(runtimeHex: string, script: Buffer): string {
  const header = Buffer.alloc(4);
  header.write('MP', 0, 'ascii');
  header.writeUInt16LE(script.length, 2);
  let block = Buffer.concat([header, script]);
  block = Buffer.concat([block, Buffer.alloc(16 - (block.length % 16))]);
  if (block.length > V1_MAX_BLOCK_SIZE) {
    throw new Error(`The program must be smaller than ${V1_MAX_BLOCK_SIZE} bytes.`);
  }
  const records = runtimeHex.split(/\s+/).filter((record) => record !== '');
  const scriptRecords = bytesToIntelHex(V1_SCRIPT_ADDRESS, block, 0x00).split('\n');
  return [...records.slice(0, -5), ...scriptRecords, ...records.slice(-5)].join('\n') + '\n';
}

/** Inserts `main.py` into the filesystem region of a nRF52833 runtime, right before the UICR. */
function embedFilesystem(runtimeHex: string, script: Buffer): string {
  const fsSize = FS_END_ADDRESS - FS_START_ADDRESS;
  const maxSize = (fsSize / FS_CHUNK_SIZE) * FS_CHUNK_DATA_SIZE - 9;
  if (script.length >= maxSize) {
    throw new Error(`The program must be smaller than ${maxSize} bytes.`);
  }
  const uicrIndex = runtimeHex.lastIndexOf(UICR_RECORD);
  if (uicrIndex < 0) throw new Error('The MicroPython runtime has no UICR record.');

  // The universal-hex data record type, which the runtime's DAPLink section expects.
  const recordType = 0x0d;
  const fsHex = bytesToIntelHex(FS_START_ADDRESS, filesystemChunks(script), recordType);
  // A 0xFD byte after the filesystem marks the scratch page.
  let scratchHex = bytesToIntelHex(FS_END_ADDRESS, Buffer.from([0xfd]), recordType);
  const elaLength = UICR_RECORD.length + 1;
  if (fsHex.slice(0, elaLength) === scratchHex.slice(0, elaLength)) {
    scratchHex = scratchHex.slice(elaLength);
  }
  const fsRecords = padHexString(`${fsHex}\n${scratchHex}\n`);
  return runtimeHex.slice(0, uicrIndex) + fsRecords + runtimeHex.slice(uicrIndex);
}

/** The filesystem chunks that store the script as `main.py`. */
function filesystemChunks(script: Buffer): Buffer {
  const chunks: Buffer[] = [];
  const firstDataSize = FS_CHUNK_SIZE - MAIN_PY_HEADER.length - 1;
  let content = Buffer.concat([Buffer.from(MAIN_PY_HEADER), script.subarray(0, firstDataSize)]);
  let rest = script.subarray(firstDataSize);
  chunks.push(padChunk(content));
  while (rest.length > 0) {
    // Chunk numbers start at 1; each chunk links to its neighbours.
    const index = chunks.length + 1;
    chunks[chunks.length - 1][FS_CHUNK_SIZE - 1] = index;
    content = Buffer.concat([Buffer.from([index - 1]), rest.subarray(0, FS_CHUNK_DATA_SIZE)]);
    rest = rest.subarray(FS_CHUNK_DATA_SIZE);
    chunks.push(padChunk(content));
  }
  // The header's second byte is where the file ends in the last chunk.
  const lastOffset = (content.length - 1) % FS_CHUNK_DATA_SIZE;
  chunks[0][1] = lastOffset;
  // An end offset of 0 needs an empty chunk after the last one.
  if (lastOffset === 0) {
    chunks[chunks.length - 1][FS_CHUNK_SIZE - 1] = chunks.length + 1;
    chunks.push(padChunk(Buffer.from([chunks.length])));
  }
  return Buffer.concat(chunks);
}

function padChunk(content: Buffer): Buffer {
  return Buffer.concat([content, Buffer.alloc(FS_CHUNK_SIZE - content.length, 0xff)]);
}

/** Intel HEX records of the data, starting with an Extended Linear Address record. */
export function bytesToIntelHex(address: number, data: Buffer, recordType: number): string {
  const elaRecord = (addr: number): string =>
    hexRecord([0x02, 0x00, 0x00, 0x04, (addr >> 24) & 0xff, (addr >> 16) & 0xff]);
  let ela = address >>> 16;
  const records = [elaRecord(address)];
  for (let offset = 0; offset < data.length; offset += 16, address += 16) {
    if (address >>> 16 !== ela) {
      ela = address >>> 16;
      records.push(elaRecord(address));
    }
    const chunk = data.subarray(offset, offset + 16);
    records.push(
      hexRecord([chunk.length, (address >> 8) & 0xff, address & 0xff, recordType, ...chunk]),
    );
  }
  return records.join('\n');
}

/** A record of the bytes (length, address, type, data) with its checksum. */
function hexRecord(bytes: number[]): string {
  const sum = bytes.reduce((total, b) => total + b, 0);
  const hex = Buffer.from([...bytes, -sum & 0xff]).toString('hex');
  return `:${hex.toUpperCase()}`;
}

/** Appends padding records so the text length is a multiple of 512, the USB block size. */
function padHexString(records: string, alignment = 512): string {
  if (records.length % alignment === 0) return records;
  // Padding records (type 0x0C) hold 0xFF bytes, so their checksum is always F4.
  const padding = (chars: number): string =>
    `:${(chars / 2).toString(16).padStart(2, '0').toUpperCase()}00000C${'F'.repeat(chars)}F4\n`;
  const maxDataChars = 32;
  const maxRecord = padding(maxDataChars);
  const minRecordLength = padding(0).length;
  let charsNeeded = alignment - ((records.length + minRecordLength) % alignment);
  while (charsNeeded >= maxRecord.length) {
    records += maxRecord;
    charsNeeded -= maxRecord.length;
  }
  // Too many for one record: split into two, as a record has at most 32 data characters.
  if (charsNeeded > maxDataChars) {
    const secondToLast = padding(charsNeeded - minRecordLength * 2);
    records += secondToLast;
    charsNeeded -= secondToLast.length;
  }
  return records + padding(charsNeeded);
}
