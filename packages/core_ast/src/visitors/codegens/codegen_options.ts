/** Settings of code generation that come from the user, not from the robot. */
export interface CodegenOptions {
  /** Name of the program, e.g. of the Java class. */
  programName?: string;
  /** UI locale, in whose language the robot speaks until a program sets another one. */
  locale?: string;
}
