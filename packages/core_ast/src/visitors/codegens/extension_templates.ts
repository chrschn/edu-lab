import type { NepoExpr } from '../../ast/nodes.js';

/** Fills the `${arg}` placeholders of a MakeCode extension code template. */
export function fillTemplate(
  template: string,
  args: Record<string, NepoExpr | string | number | boolean>,
  emitExpr: (expr: NepoExpr) => string,
): string {
  return template.replace(/\$\{(\w+)\}/g, (match, name: string) => {
    const arg = args[name];
    if (arg === undefined) return match;
    return typeof arg === 'object' ? emitExpr(arg) : String(arg);
  });
}
