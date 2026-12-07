import { neuralNetworkLayers, nnCsv, parseNnCsv, parseNnNumber } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import { useRef } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLabStore } from '../../store/use_lab_store.js';
import type { NnExploreAction, NnExploreView } from './nn_explore.js';
import { NN_EXPLORE_START, nextExploreStep, neuronFormula } from './nn_explore.js';

interface StepButton {
  action: NnExploreAction;
  label: MessageKey;
  title: MessageKey;
}

const STEP_BUTTONS: StepButton[] = [
  { action: 'network', label: 'NN_EXPLORE_RUN_NETWORK', title: 'NN_EXPLORE_RUN_NETWORK_TITLE' },
  { action: 'layer', label: 'NN_EXPLORE_RUN_LAYER', title: 'NN_EXPLORE_RUN_LAYER_TITLE' },
  { action: 'neuron', label: 'NN_EXPLORE_RUN_NEURON', title: 'NN_EXPLORE_RUN_NEURON_TITLE' },
];

/** Saves `text` as a file in the browser's downloads. */
function saveTextFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** The buttons that step through the network, and where the stepping is. */
export function NnExploreControls({
  nn,
  view,
}: {
  nn: NeuralNetwork;
  view: NnExploreView;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const step = useLabStore(useShallow((s) => s.nnExploreStep));
  const rowCount = useLabStore((s) => s.nnExploreRows.length);
  const hasSimulation = useLabStore((s) => s.manifest.hasSimulation);
  const precision = nn.precision ?? 2;
  const { last, next } = view;

  const go = (action: NnExploreAction) => {
    const sizes = neuralNetworkLayers(nn).map((layer) => layer.length);
    useLabStore.getState().setNnExploreStep(nextExploreStep(step, action, sizes, rowCount));
  };

  const runInSimulation = () => {
    const store = useLabStore.getState();
    store.setActiveDrawer('sim');
    store.setSimRunning(true);
  };

  return (
    <div className="edu-nn-explore-controls">
      <div className="edu-nn-toolbar-group">
        {STEP_BUTTONS.map(({ action, label, title }) => (
          <button
            key={action}
            type="button"
            className="edu-tier-btn"
            disabled={rowCount === 0}
            title={t(title, undefined, locale)}
            onClick={() => go(action)}
          >
            {t(label, undefined, locale)}
          </button>
        ))}
        <button
          type="button"
          className="edu-tier-btn"
          title={t('NN_EXPLORE_RESET_TITLE', undefined, locale)}
          onClick={() => useLabStore.getState().setNnExploreStep(NN_EXPLORE_START)}
        >
          {t('NN_EXPLORE_RESET', undefined, locale)}
        </button>
        {hasSimulation && (
          <button type="button" className="edu-tier-btn" onClick={runInSimulation}>
            {t('NN_RUN_IN_SIMULATION', undefined, locale)}
          </button>
        )}
      </div>
      <div className="edu-nn-explore-status" aria-live="polite">
        {step.shown > 0 && (
          <span>
            {t('NN_EXPLORE_ROW', { row: String(step.row + 1), count: String(rowCount) }, locale)}
          </span>
        )}
        {next && <span>{t('NN_EXPLORE_NEXT_NEURON', { name: next }, locale)}</span>}
        {last && (
          <span className="edu-nn-explore-math">
            {t(
              'NN_EXPLORE_MATH',
              { math: neuronFormula(nn, last, precision, locale, view.values.get(last)) },
              locale,
            )}
          </span>
        )}
      </div>
    </div>
  );
}

/** The test data: one row of input values per test, editable and stored as CSV. */
export function NnTestDataTable({ nn }: { nn: NeuralNetwork }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const rows = useLabStore((s) => s.nnExploreRows);
  const step = useLabStore(useShallow((s) => s.nnExploreStep));
  const fileRef = useRef<HTMLInputElement>(null);
  const setRows = useLabStore.getState().setNnExploreRows;

  const setCell = (r: number, c: number, text: string) =>
    setRows(
      rows.map((row, i) => {
        if (i !== r) return row;
        const cells = nn.inputs.map((_, j) => row[j] ?? '');
        cells[c] = text;
        return cells;
      }),
    );

  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const store = useLabStore.getState();
    const loaded = parseNnCsv(await file.text(), nn.inputs.length);
    if (!loaded) {
      const count = String(nn.inputs.length);
      store.showToast('error', t('NN_INVALID_CSV', { count }, locale));
      return;
    }
    store.setNnExploreRows(loaded);
    store.setNnExploreStep(NN_EXPLORE_START);
    store.showToast('success', t('NN_CSV_LOADED', { count: String(loaded.length) }, locale));
  };

  return (
    <section className="edu-nn-data" aria-label={t('NN_TEST_DATA', undefined, locale)}>
      <div className="edu-nn-data-head">
        <h3 className="edu-nn-data-title">{t('NN_TEST_DATA', undefined, locale)}</h3>
        <button
          type="button"
          className="edu-tier-btn"
          disabled={rows.length <= 1}
          onClick={() => setRows(rows.slice(0, -1))}
          aria-label={t('NN_REMOVE_ROW', undefined, locale)}
          title={t('NN_REMOVE_ROW', undefined, locale)}
        >
          −
        </button>
        <button
          type="button"
          className="edu-tier-btn"
          onClick={() => setRows([...rows, []])}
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
              {nn.inputs.map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r} className={step.shown > 0 && r === step.row ? 'current' : ''}>
                <th scope="row">{r + 1}</th>
                {nn.inputs.map((name, c) => {
                  const text = row[c] ?? '';
                  const valid = parseNnNumber(text) !== undefined;
                  return (
                    <td key={name}>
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
          onClick={() => saveTextFile('test-data.csv', nnCsv(nn.inputs, rows))}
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
