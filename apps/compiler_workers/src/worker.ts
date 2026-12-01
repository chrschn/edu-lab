/** Entry point of the compiler worker; `--unpack` only unpacks the libraries (for the image). */
import { AVR_SDKS, avrSdkDir } from './avr_cpp.js';
import { CALLIOPE_SDKS, calliopeSdkDir } from './calliope_sdk.js';
import { createWorkerServer } from './worker_server.js';

await Promise.all([...CALLIOPE_SDKS.map(calliopeSdkDir), ...AVR_SDKS.map(avrSdkDir)]);
if (!process.argv.includes('--unpack')) {
  const port = Number(process.env.PORT ?? 8080);
  const server = createWorkerServer();
  server.listen(port, () => console.log(`Compiler worker listening on port ${port}`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}
