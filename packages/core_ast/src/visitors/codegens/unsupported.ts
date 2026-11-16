import type { NepoNodeKind } from '../../ast/nodes.js';

/** Blocks the parser doesn't know; no generator translates them, validation reports them. */
export const UNKNOWN_KINDS = [
  'UnknownExpr',
  'UnknownStmt',
] as const satisfies readonly NepoNodeKind[];

/**
 * The nodes of `T` whose kind is in `Kinds`. Checked in the `default` branch of a generator, so a
 * kind with neither a `case` nor a list entry fails typechecking.
 */
export type UnsupportedNode<
  T extends { kind: NepoNodeKind },
  Kinds extends readonly NepoNodeKind[],
> = Extract<T, { kind: Kinds[number] }>;
