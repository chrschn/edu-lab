import type { NepoNodeKind } from '../../ast/nodes.js';

/**
 * The nodes of `T` whose kind is in `Kinds`. Checked in the `default` branch of a generator, so a
 * kind with neither a `case` nor a list entry fails typechecking.
 */
export type UnsupportedNode<
  T extends { kind: NepoNodeKind },
  Kinds extends readonly NepoNodeKind[],
> = Extract<T, { kind: Kinds[number] }>;
