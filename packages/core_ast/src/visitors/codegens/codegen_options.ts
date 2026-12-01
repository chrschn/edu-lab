import type { MatrixSize } from '@edulab/protocol';

/** Settings of code generation besides the robot's codegen profile. */
export interface CodegenOptions {
  /** Name of the program, e.g. of the Java class. */
  programName?: string;
  /** UI locale, in whose language the robot speaks until a program sets another one. */
  locale?: string;
  /** Rows and columns of the robot's LED matrix, which the pixel and image helpers cover. */
  matrix?: MatrixSize;
}
