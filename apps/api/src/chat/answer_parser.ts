/** Turns the model's answer into the segments the web app shows, parsing its block snippets. */
import type {
  DslBlockState,
  DslContext,
  DslDeclaration,
  DslError,
  DslFunction,
  DslParseOptions,
  DslVariable,
} from '@edulab/core-ast';
import { parseDsl } from '@edulab/core-ast';
import type { ChatSegment } from '@edulab/protocol';
import { ChatUiIdSchema } from '@edulab/protocol';

export interface AnswerContext {
  context: DslContext;
  refs: ReadonlyMap<number, string>;
  categories: ReadonlyMap<string, string>;
  symbols: { variables: DslVariable[]; functions: DslFunction[] };
  locale: string;
}

/** A block snippet the parser couldn't read, with what was wrong. */
export interface InvalidSnippet {
  text: string;
  errors: DslError[];
}

export interface ParsedAnswer {
  segments: ChatSegment[];
  invalid: InvalidSnippet[];
}

const FENCE = /```([\w-]*)[^\S\n]*\n([\s\S]*?)```/g;
// The kind may be missing, as in `[[tab_program]]`; such a reference is a UI element or a category.
const TOKEN = /\[\[(?:(ui|block|cat):)?([\w/-]+)\]\]/g;

/**
 * Text without what the chat must not show: HTML tags, links and images. Markdown links keep
 * their text; the web app shows the rest as plain text with simple markdown.
 */
export function sanitizeText(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^)]*)\)/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/https?:\/\/\S+/g, '');
}

/**
 * The known category reference for `ref`; a subcategory that the list doesn't have, as in the
 * beginner tier, falls back to its category.
 */
function knownCategory(ref: string, answer: AnswerContext): string | undefined {
  if (answer.categories.has(ref)) return ref;
  const category = ref.split('/')[0] ?? '';
  return ref.includes('/') && answer.categories.has(category) ? category : undefined;
}

/** The segment of a known category reference. */
function categorySegment(ref: string): ChatSegment {
  const [category = '', subcategory] = ref.split('/');
  return { kind: 'category', category, ...(subcategory && { subcategory }) };
}

/** The text segments with their UI, category and block references. */
function textSegments(text: string, answer: AnswerContext): ChatSegment[] {
  const segments: ChatSegment[] = [];
  const pushText = (part: string) => {
    const clean = sanitizeText(part);
    if (clean === '') return;
    const last = segments[segments.length - 1];
    if (last?.kind === 'text') last.text += clean;
    else segments.push({ kind: 'text', text: clean });
  };
  let index = 0;
  for (const match of text.matchAll(TOKEN)) {
    pushText(text.slice(index, match.index));
    index = match.index + match[0].length;
    const [, kind, value = ''] = match;
    if (kind === undefined || kind === 'ui' || kind === 'cat') {
      const id = kind === 'cat' ? undefined : ChatUiIdSchema.safeParse(value).data;
      const category = kind === 'ui' || id ? undefined : knownCategory(value, answer);
      if (id) segments.push({ kind: 'ui', id });
      else if (category) segments.push(categorySegment(category));
      // An unknown element is only named.
      else pushText(value);
    } else {
      const ref = Number(value);
      const blockId = answer.refs.get(ref);
      if (blockId) segments.push({ kind: 'block_ref', ref, blockId });
      else pushText(`#${value}`);
    }
  }
  pushText(text.slice(index));
  return segments;
}

/** A code fence as text; its references are plain text, since code can't hold UI elements. */
function codeText(language: string, body: string, answer: AnswerContext): string {
  const code = body.replace(TOKEN, (_match, kind: string | undefined, value: string) => {
    if (kind === 'block') return `#${value}`;
    const category = kind === 'ui' ? undefined : knownCategory(value, answer);
    return category ? (answer.categories.get(category) ?? value) : value;
  });
  return sanitizeText(`\`\`\`${language}\n${code}\`\`\``);
}

/** A snippet's blocks; a start block gives its declarations and the blocks below it instead. */
function snippetBlocks(
  blocks: readonly DslBlockState[],
  declarations: DslDeclaration[],
): DslBlockState[] {
  return blocks.flatMap((block) => {
    if (block.type !== 'robControls_start') return [block];
    for (let d = block.inputs?.ST?.block; d; d = d.next?.block) {
      const name = d.fields?.VAR;
      const type = d.fields?.TYPE;
      if (typeof name === 'string' && typeof type === 'string') {
        declarations.push({ name, type, ...(d.inputs?.VALUE && { value: d.inputs.VALUE }) });
      }
    }
    return block.next ? [block.next.block] : [];
  });
}

/** The program's variables and functions with those the answer's snippets define. */
function answerSymbols(raw: string, answer: AnswerContext): DslParseOptions {
  const variables = new Map(answer.symbols.variables.map((v) => [v.name, v]));
  const functions = new Map(answer.symbols.functions.map((f) => [f.name, f]));
  for (const [, language, body = ''] of raw.matchAll(FENCE)) {
    if (language !== 'blocks') continue;
    // Snippets with errors still name their definitions; the errors are reported below.
    const result = parseDsl(body, answer.context, { ...answer.symbols, locale: answer.locale });
    for (const v of result.variables) if (!variables.has(v.name)) variables.set(v.name, v);
    for (const f of result.functions) functions.set(f.name, f);
  }
  return {
    variables: [...variables.values()],
    functions: [...functions.values()],
    locale: answer.locale,
  };
}

/**
 * The answer's segments; snippets that couldn't be read are left out and listed. A snippet may
 * use the variables and functions that another snippet of the answer defines.
 */
export function parseAnswer(raw: string, answer: AnswerContext): ParsedAnswer {
  const segments: ChatSegment[] = [];
  const push = (...parts: ChatSegment[]) => {
    for (const part of parts) {
      const last = segments[segments.length - 1];
      if (part.kind === 'text' && last?.kind === 'text') last.text += part.text;
      else segments.push(part);
    }
  };
  const invalid: InvalidSnippet[] = [];
  const known = new Set(answer.symbols.variables.map((v) => v.name));
  const symbols = answerSymbols(raw, answer);
  let index = 0;
  for (const match of raw.matchAll(FENCE)) {
    push(...textSegments(raw.slice(index, match.index), answer));
    index = match.index + match[0].length;
    const [, language = '', body = ''] = match;
    if (language !== 'blocks') {
      // Other code, e.g. a line of the generated Python, is shown as code in one piece.
      push({ kind: 'text', text: codeText(language, body, answer) });
      continue;
    }
    const result = parseDsl(body, answer.context, symbols);
    if (result.errors.length > 0) {
      invalid.push({ text: body, errors: result.errors });
      continue;
    }
    const declarations = [...result.declarations];
    const blocks = snippetBlocks(result.blocks, declarations);
    push({
      kind: 'blocks',
      blocks: blocks.map((b) => ({ ...b })),
      // Variables the program already has need no declaration.
      declarations: declarations
        .filter((d) => !known.has(d.name))
        .map((d) => ({ name: d.name, type: d.type, ...(d.value && { value: { ...d.value } }) })),
    });
  }
  push(...textSegments(raw.slice(index), answer));
  return { segments, invalid };
}

/** The message that asks the model once more for blocks it couldn't be understood in. */
export function reaskMessage(invalid: readonly InvalidSnippet[]): string {
  const problems = invalid
    .map((snippet, i) => {
      const errors = snippet.errors.map((e) => `  line ${e.line}: ${e.message}`).join('\n');
      return `Snippet ${i + 1}:\n${snippet.text.trimEnd()}\nProblems:\n${errors}`;
    })
    .join('\n\n');
  return `Some of your blocks could not be read:\n\n${problems}\n\nThe user hasn't seen your answer. Write the answer they will see, with readable blocks from the block list. Don't mention this message, a mistake or a correction.`;
}
