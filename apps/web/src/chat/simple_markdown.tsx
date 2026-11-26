/** The simple markdown of chat answers as React elements; nothing is read as HTML. */
import type { ReactElement, ReactNode } from 'react';

/** Marks the place of an inline element, e.g. a UI button, by its index in the text. */
export const INLINE_MARK = '\u0000';

/** Draws the inline element with the index, e.g. a UI button. */
export type InlineRenderer = (index: number) => ReactNode;

const INLINE_PATTERN = new RegExp(
  `(\\*\\*[^*]+\\*\\*|\\*[^*\\s][^*]*\\*|\`[^\`]+\`|${INLINE_MARK}\\d+${INLINE_MARK})`,
  'g',
);
const MARK_PATTERN = new RegExp(`(${INLINE_MARK}\\d+${INLINE_MARK})`, 'g');

/** Code text with its inline marks drawn as the elements. */
function code(text: string, renderInline: InlineRenderer, keyPrefix: string): ReactNode[] {
  return text
    .split(MARK_PATTERN)
    .filter((part) => part !== '')
    .map((part, i) => {
      const key = `${keyPrefix}-${i}`;
      // An element written as code, e.g. `[[ui:share_program]]`, is drawn as the element.
      if (part.startsWith(INLINE_MARK))
        return <span key={key}>{renderInline(Number(part.slice(1, -1)))}</span>;
      return <code key={key}>{part}</code>;
    });
}

/** `**bold**`, `*italic*`, `` `code` `` and inline marks of a line. */
function inline(text: string, renderInline: InlineRenderer, keyPrefix: string): ReactNode[] {
  return text
    .split(INLINE_PATTERN)
    .filter((part) => part !== '')
    .map((part, i) => {
      const key = `${keyPrefix}-${i}`;
      if (part.startsWith(INLINE_MARK))
        return <span key={key}>{renderInline(Number(part.slice(1, -1)))}</span>;
      if (part.startsWith('**') && part.endsWith('**'))
        return <strong key={key}>{inline(part.slice(2, -2), renderInline, key)}</strong>;
      if (part.startsWith('`') && part.endsWith('`'))
        return <span key={key}>{code(part.slice(1, -1), renderInline, key)}</span>;
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2)
        return <em key={key}>{inline(part.slice(1, -1), renderInline, key)}</em>;
      return <span key={key}>{part}</span>;
    });
}

type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; text: string };

const LIST_ITEM = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;

/** Paragraphs, lists and code blocks of the text. */
function blocks(text: string): Block[] {
  const result: Block[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trimStart().startsWith('```')) {
      const code: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```'); i++) {
        code.push(lines[i] ?? '');
      }
      result.push({ kind: 'code', text: code.join('\n') });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    const last = result[result.length - 1];
    if (item) {
      const ordered = item[1] !== undefined;
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(item[2] ?? '');
      else result.push({ kind: 'list', ordered, items: [item[2] ?? ''] });
    } else if (line.trim() === '') {
      result.push({ kind: 'paragraph', lines: [] });
    } else if (last?.kind === 'paragraph') {
      last.lines.push(line);
    } else {
      result.push({ kind: 'paragraph', lines: [line] });
    }
  }
  return result.filter((b) => b.kind !== 'paragraph' || b.lines.length > 0);
}

/** The text as paragraphs, lists and code, with its inline elements drawn by `renderInline`. */
export function SimpleMarkdown({
  text,
  renderInline,
}: {
  text: string;
  renderInline: InlineRenderer;
}): ReactElement {
  return (
    <>
      {blocks(text).map((block, i) => {
        const key = `b${i}`;
        if (block.kind === 'code') {
          return (
            <pre key={key} className="edu-chat-code">
              {block.text}
            </pre>
          );
        }
        if (block.kind === 'list') {
          const items = block.items.map((item, j) => (
            <li key={j}>{inline(item, renderInline, `${key}-${j}`)}</li>
          ));
          return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
        }
        return (
          <p key={key}>
            {block.lines.flatMap((line, j) => [
              ...(j > 0 ? [<br key={`${key}-br${j}`} />] : []),
              ...inline(line, renderInline, `${key}-${j}`),
            ])}
          </p>
        );
      })}
    </>
  );
}
