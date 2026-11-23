/**
 * Whether the tests with the real compiler run (`test:compiler`). They aren't part of the normal
 * test run, as their load lets tests of other packages time out.
 */
export const TEST_COMPILER = Boolean(process.env.EDU_LAB_TEST_COMPILER);
