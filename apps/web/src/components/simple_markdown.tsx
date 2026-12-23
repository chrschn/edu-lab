/** The simple markdown of chat answers (and optionally legal docs) as React elements; nothing is read as HTML. */
import type { ReactElement, ReactNode } from 'react';

/** Marks the place of an inline element, e.g. a UI button, by its index in the text. */
export const INLINE_MARK = '\u0000';

/** Draws the inline element with the index, e.g. a UI button. */
export type InlineRenderer = (index: number) => ReactNode;

const NO_INLINE: InlineRenderer = () => null;

const CHAT_INLINE_PATTERN = new RegExp(
  `(\\*\\*[^*]+\\*\\*|\\*[^*\\s][^*]*\\*|\`[^\`]+\`|${INLINE_MARK}\\d+${INLINE_MARK})`,
  'g',
);
const DOC_INLINE_PATTERN = new RegExp(
  `(\\*\\*[^*]+\\*\\*|\\*[^*\\s][^*]*\\*|_[^_\\s][^_]*_|\`[^\`]+\`|https?:\\/\\/[^\\s)]+|[\\w.+-]+@[\\w-]+\\.[\\w.-]+|${INLINE_MARK}\\d+${INLINE_MARK})`,
  'g',
);
const MARK_PATTERN = new RegExp(`(${INLINE_MARK}\\d+${INLINE_MARK})`, 'g');
const LIST_ITEM = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;
const HEADING = /^(#{1,4})\s+(.*)$/;
const HORIZONTAL_RULE = /^---+\s*$/;
const TABLE_SEPARATOR = /^\|(?:\s*:?-+:?\s*\|)+\s*$/;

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

/** `**bold**`, `*italic*`, `` `code` ``, inline marks, and (in document mode) `_italic_` and links. */
function inline(
  text: string,
  renderInline: InlineRenderer,
  keyPrefix: string,
  allowDocumentSyntax: boolean,
): ReactNode[] {
  const pattern = allowDocumentSyntax ? DOC_INLINE_PATTERN : CHAT_INLINE_PATTERN;
  return text
    .split(pattern)
    .filter((part) => part !== '')
    .map((part, i) => {
      const key = `${keyPrefix}-${i}`;
      if (part.startsWith(INLINE_MARK))
        return <span key={key}>{renderInline(Number(part.slice(1, -1)))}</span>;
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={key}>
            {inline(part.slice(2, -2), renderInline, key, allowDocumentSyntax)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2)
        return <span key={key}>{code(part.slice(1, -1), renderInline, key)}</span>;
      if (
        part.length > 2 &&
        ((part.startsWith('*') && part.endsWith('*')) ||
          (allowDocumentSyntax && part.startsWith('_') && part.endsWith('_')))
      ) {
        return (
          <em key={key}>{inline(part.slice(1, -1), renderInline, key, allowDocumentSyntax)}</em>
        );
      }
      if (allowDocumentSyntax && /^https?:\/\//.test(part)) {
        // Trim trailing sentence punctuation such as periods or commas outside the URL.
        const trimmed = part.replace(/[.,;:]+$/, '');
        const trailing = part.slice(trimmed.length);
        return (
          <span key={key}>
            <a href={trimmed} target="_blank" rel="noopener noreferrer">
              {trimmed}
            </a>
            {trailing}
          </span>
        );
      }
      if (allowDocumentSyntax && /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(part)) {
        return (
          <a key={key} href={`mailto:${part}`}>
            {part}
          </a>
        );
      }
      return <span key={key}>{part}</span>;
    });
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** Splits `<br>` markers inside markdown table cells without reading raw HTML. */
function renderCell(
  text: string,
  renderInline: InlineRenderer,
  keyPrefix: string,
  allowDocumentSyntax: boolean,
): ReactNode[] {
  return text.split(/<br\s*\/?>/i).flatMap((segment, i) => [
    ...(i > 0 ? [<br key={`${keyPrefix}-br${i}`} />] : []),
    ...inline(segment, renderInline, `${keyPrefix}-s${i}`, allowDocumentSyntax),
  ]);
}

type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'code'; text: string }
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'hr' }
  | { kind: 'table'; headers: string[]; rows: string[][] };

/** Parses markdown text into blocks; document constructs are enabled only when requested. */
function blocks(text: string, allowDocumentSyntax: boolean): Block[] {
  const result: Block[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```'); i++) {
        codeLines.push(lines[i] ?? '');
      }
      result.push({ kind: 'code', text: codeLines.join('\n') });
      continue;
    }
    if (allowDocumentSyntax) {
      if (HORIZONTAL_RULE.test(line.trim())) {
        result.push({ kind: 'hr' });
        continue;
      }
      const heading = HEADING.exec(line);
      if (heading) {
        const level = Math.min(4, Math.max(1, (heading[1] ?? '#').length)) as 1 | 2 | 3 | 4;
        result.push({ kind: 'heading', level, text: heading[2] ?? '' });
        continue;
      }
      if (line.trim().startsWith('|') && TABLE_SEPARATOR.test((lines[i + 1] ?? '').trim())) {
        const headers = parseTableRow(line);
        const rows: string[][] = [];
        for (i += 2; i < lines.length && (lines[i] ?? '').trim().startsWith('|'); i++) {
          rows.push(parseTableRow(lines[i] ?? ''));
        }
        i--;
        result.push({ kind: 'table', headers, rows });
        continue;
      }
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
  renderInline = NO_INLINE,
  allowDocumentSyntax = false,
}: {
  text: string;
  renderInline?: InlineRenderer;
  /** Enables headings, horizontal rules, tables, `_italic_`, and links (off for untrusted chat). */
  allowDocumentSyntax?: boolean;
}): ReactElement {
  return (
    <>
      {blocks(text, allowDocumentSyntax).map((block, i) => {
        const key = `b${i}`;
        if (block.kind === 'hr') return <hr key={key} />;
        if (block.kind === 'heading') {
          const content = inline(block.text, renderInline, key, allowDocumentSyntax);
          if (block.level === 1) return <h1 key={key}>{content}</h1>;
          if (block.level === 2) return <h2 key={key}>{content}</h2>;
          if (block.level === 3) return <h3 key={key}>{content}</h3>;
          return <h4 key={key}>{content}</h4>;
        }
        if (block.kind === 'table') {
          return (
            <div key={key} className="edu-markdown-table-wrap">
              <table className="edu-markdown-table">
                <thead>
                  <tr>
                    {block.headers.map((header, j) => (
                      <th key={j}>
                        {renderCell(header, renderInline, `${key}-h${j}`, allowDocumentSyntax)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, r) => (
                    <tr key={r}>
                      {row.map((cell, c) => (
                        <td key={c}>
                          {renderCell(cell, renderInline, `${key}-r${r}c${c}`, allowDocumentSyntax)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === 'code') {
          return (
            <pre key={key} className="edu-chat-code">
              {block.text}
            </pre>
          );
        }
        if (block.kind === 'list') {
          const items = block.items.map((item, j) => (
            <li key={j}>{inline(item, renderInline, `${key}-${j}`, allowDocumentSyntax)}</li>
          ));
          return block.ordered ? <ol key={key}>{items}</ol> : <ul key={key}>{items}</ul>;
        }
        return (
          <p key={key}>
            {block.lines.flatMap((line, j) => [
              ...(j > 0 ? [<br key={`${key}-br${j}`} />] : []),
              ...inline(line, renderInline, `${key}-${j}`, allowDocumentSyntax),
            ])}
          </p>
        );
      })}
    </>
  );
}
