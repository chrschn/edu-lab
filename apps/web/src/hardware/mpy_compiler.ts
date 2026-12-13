/** Compiles MicroPython programs to `.mpy` bytecode (ABI v6, Pybricks 3.x) in the browser. */
import wasmUrl from '@pybricks/mpy-cross-v6/build/mpy-cross-v6.wasm?url';

/** Pybricks runs the program as its main module. */
const MAIN_FILE = '__main__.py';

export interface MpyCompileResult {
  /** The bytecode; unset if the program has errors. */
  mpy?: Uint8Array;
  /** What the compiler reported, e.g. syntax errors with their line. */
  errors: string[];
}

/** Compiles the program; `wasmPath` defaults to the bundled compiler. */
export async function compileMpy(
  source: string,
  wasmPath: string = wasmUrl,
): Promise<MpyCompileResult> {
  // The compiler is only loaded once a program for a Pybricks hub is run.
  const { compile } = await import('@pybricks/mpy-cross-v6');
  // Without line numbers, which the lab never shows, the program uploads faster.
  const result = await compile(MAIN_FILE, source, ['-O3'], wasmPath);
  if (result.status === 0 && result.mpy) return { mpy: result.mpy, errors: [] };
  return {
    errors: result.err.length > 0 ? result.err : [`mpy-cross exited with ${result.status}`],
  };
}

/** The bytes as base64, the form `FlashPayload` carries compiled programs in. */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
