import { neuralNetworkLayers } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useLabStore } from '../../store/use_lab_store.js';
import { NnDataTable } from './nn_data_table.js';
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

/** The test data of Explore: one row of input values per test. */
export function NnTestDataTable({ nn }: { nn: NeuralNetwork }): ReactElement {
  const rows = useLabStore((s) => s.nnExploreRows);
  const step = useLabStore(useShallow((s) => s.nnExploreStep));
  return (
    <NnDataTable
      title="NN_TEST_DATA"
      columns={nn.inputs}
      rows={rows}
      currentRow={step.shown > 0 ? step.row : undefined}
      fileName="test-data.csv"
      onRowsChange={(changed) => useLabStore.getState().setNnExploreRows(changed)}
      onLoad={(loaded) => {
        const store = useLabStore.getState();
        store.setNnExploreRows(loaded);
        store.setNnExploreStep(NN_EXPLORE_START);
      }}
    />
  );
}
