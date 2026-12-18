/** Entry point of the compiler worker; `--unpack` only unpacks the libraries (for the image). */
import { AVR_SDKS, avrSdkDir } from './avr_cpp.js';
import { CALLIOPE_SDKS, calliopeSdkDir } from './calliope_sdk.js';
import { resolveToolCredentials } from './cpp_build.js';
import { createWorkerServer, validateWorkerStartupConfig } from './worker_server.js';

const unpacked = await Promise.all([
  ...CALLIOPE_SDKS.map(async (sdk) => ({ sdk, dir: await calliopeSdkDir(sdk) })),
  ...AVR_SDKS.map(async (sdk) => ({ sdk, dir: await avrSdkDir(sdk) })),
]);
const missing = unpacked.filter((entry) => !entry.dir).map((entry) => entry.sdk);
if (missing.length > 0) {
  throw new Error(`Missing compiler library packs: ${missing.join(', ')}`);
}
if (!process.argv.includes('--unpack')) {
  const creds = resolveToolCredentials();
  const { host, port, secret } = validateWorkerStartupConfig(
    process.env,
    process.argv,
    process.getuid?.(),
    creds,
  );
  const server = createWorkerServer({ secret });
  server.listen(port, host, () =>
    console.log(`Compiler worker listening on http://${host}:${port}`),
  );
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
