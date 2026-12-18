import { isNepoExpr } from '../../ast/children.js';
import type { NepoExpr } from '../../ast/nodes.js';
import { cppString, pyString } from './safe_codegen.js';

const SAFE_ENUM_TOKEN = /^[A-Za-z_][A-Za-z0-9_]*(?:(?:\.|::)[A-Za-z_][A-Za-z0-9_]*)*$/;

/** Fills the `${arg}` placeholders of a MakeCode extension code template with escaped literals. */
export function fillTemplate(
  template: string,
  args: Record<string, NepoExpr | string | number | boolean>,
  emitExpr: (expr: NepoExpr) => string,
  language: 'python' | 'cpp' = 'cpp',
): string {
  return template.replace(/\$\{(\w+)\}/g, (match, name: string) => {
    if (!Object.hasOwn(args, name)) return match;
    const arg = args[name];
    if (arg === undefined) return match;
    if (isNepoExpr(arg)) return emitExpr(arg);
    if (typeof arg === 'number') return Number.isFinite(arg) ? String(arg) : '0';
    if (typeof arg === 'boolean') {
      return language === 'python' ? (arg ? 'True' : 'False') : arg ? 'true' : 'false';
    }
    if (typeof arg === 'string') {
      if (SAFE_ENUM_TOKEN.test(arg)) return arg;
      return language === 'python' ? pyString(arg) : cppString(arg);
    }
    return '0';
  });
}
