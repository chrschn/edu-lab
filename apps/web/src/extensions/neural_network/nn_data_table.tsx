import { nnCsv, parseNnCsv, parseNnNumber } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { useRef } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';

const MAX_NN_CSV_BYTES = 1024 * 1024;

/** Saves `text` as a file in the browser's downloads. */
function saveTextFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export interface NnDataTableProps {
  title: MessageKey;
  /** The neuron of each column: the inputs, then for training data the wanted outputs. */
  columns: readonly string[];
  /** How many of the last columns hold wanted outputs, which are marked as such. */
  targets?: number;
  rows: string[][];
  /** The row being computed or trained, marked in the table. */
  currentRow: number | undefined;
  fileName: string;
  onRowsChange: (rows: string[][]) => void;
  /** Called with rows read from a CSV file, instead of `onRowsChange`. */
  onLoad: (rows: string[][]) => void;
}

/** A table of number rows, one column per neuron, that can be loaded from and saved as CSV. */
export function NnDataTable({
  title,
  columns,
  targets = 0,
  rows,
  currentRow,
  fileName,
  onRowsChange,
  onLoad,
}: NnDataTableProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const fileRef = useRef<HTMLInputElement>(null);
  const firstTarget = columns.length - targets;

  const setCell = (r: number, c: number, text: string) =>
    onRowsChange(
      rows.map((row, i) => {
        if (i !== r) return row;
        const cells = columns.map((_, j) => row[j] ?? '');
        cells[c] = text;
        return cells;
      }),
    );

  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const { showToast } = useLabStore.getState();
    const loaded =
      file.size <= MAX_NN_CSV_BYTES ? parseNnCsv(await file.text(), columns.length) : undefined;
    if (!loaded) {
      const names = columns.join('; ');
      showToast('error', t('NN_INVALID_CSV', { count: String(columns.length), names }, locale));
      return;
    }
    onLoad(loaded);
    showToast('success', t('NN_CSV_LOADED', { count: String(loaded.length) }, locale));
  };

  return (
    <section className="edu-nn-data" aria-label={t(title, undefined, locale)}>
      <div className="edu-nn-data-head">
        <h3 className="edu-nn-data-title">{t(title, undefined, locale)}</h3>
        <button
          type="button"
          className="edu-tier-btn"
          disabled={rows.length <= 1}
          onClick={() => onRowsChange(rows.slice(0, -1))}
          aria-label={t('NN_REMOVE_ROW', undefined, locale)}
          title={t('NN_REMOVE_ROW', undefined, locale)}
        >
          −
        </button>
        <button
          type="button"
          className="edu-tier-btn"
          onClick={() => onRowsChange([...rows, []])}
          aria-label={t('NN_ADD_ROW', undefined, locale)}
          title={t('NN_ADD_ROW', undefined, locale)}
        >
          +
        </button>
      </div>
      <div className="edu-nn-data-scroll">
        <table className="edu-nn-data-table">
          <thead>
            <tr>
              <th scope="col" />
              {columns.map((name, c) => (
                <th
                  key={`${c}${name}`}
                  scope="col"
                  className={c >= firstTarget ? 'target' : ''}
                  title={c >= firstTarget ? t('NN_TARGET_COLUMN', { name }, locale) : undefined}
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={r === currentRow ? 'current' : ''}>
                <th scope="row">{r + 1}</th>
                {columns.map((name, c) => {
                  const text = row[c] ?? '';
                  const valid = parseNnNumber(text) !== undefined;
                  return (
                    <td key={`${c}${name}`} className={c === firstTarget ? 'first-target' : ''}>
                      <input
                        className={`edu-input edu-nn-number ${valid ? '' : 'invalid'}`}
                        value={text}
                        placeholder="0"
                        aria-invalid={!valid}
                        aria-label={`${t('NN_TEST_DATA_ROW', { row: String(r + 1) }, locale)}, ${name}`}
                        onChange={(event) => setCell(r, c, event.target.value)}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="edu-nn-data-files">
        <button type="button" className="edu-tier-btn" onClick={() => fileRef.current?.click()}>
          {t('NN_LOAD_CSV', undefined, locale)}
        </button>
        <button
          type="button"
          className="edu-tier-btn"
          onClick={() => saveTextFile(fileName, nnCsv(columns, rows))}
        >
          {t('NN_SAVE_CSV', undefined, locale)}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          hidden
          onChange={(event) => void load(event)}
        />
      </div>
    </section>
  );
}
