import {
  parseNnNumber,
  withHiddenLayerAdded,
  withHiddenLayerRemoved,
  withRandomValues,
  withRoundedValues,
} from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { NeuralNetwork, NnActivation } from '@edulab/protocol';
import { NN_MAX_HIDDEN_LAYERS, NnActivationSchema } from '@edulab/protocol';
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { NnTabMode } from '../../store/neural_network_slice.js';
import { useLabStore } from '../../store/use_lab_store.js';
import { exploreView } from './nn_explore.js';
import { NnExploreControls, NnTestDataTable } from './nn_explore_panel.js';
import { NnLearnCharts, NnLearnControls, NnTrainingDataTable } from './nn_learn_panel.js';
import { NnGraph } from './nn_graph.js';
import './neural_network.css';

const ACTIVATION_LABELS: Record<NnActivation, MessageKey> = {
  linear: 'NN_ACTIVATION_LINEAR',
  relu: 'NN_ACTIVATION_RELU',
  tanh: 'NN_ACTIVATION_TANH',
  sigmoid: 'NN_ACTIVATION_SIGMOID',
  bool: 'NN_ACTIVATION_BOOL',
};

const DECIMALS = [0, 1, 2, 3, 4];

/** The settings of the network: hidden layers, activation, decimals and random values. */
function NnDefineTools(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  const offered = useLabStore((s) => s.manifest.nnActivations);
  const integersOnly = useLabStore((s) => s.manifest.nnIntegersOnly === true);
  const [randomFrom, setRandomFrom] = useState('-1');
  const [randomTo, setRandomTo] = useState('1');
  const set = useLabStore.getState().setNeuralNetwork;

  // An imported network may use an activation the robot doesn't offer; it stays selectable.
  const activations = [...new Set([...(offered ?? NnActivationSchema.options), nn.activation])];
  const from = parseNnNumber(randomFrom);
  const to = parseNnNumber(randomTo);
  const hidden = nn.hiddenNeurons.length;

  return (
    <>
      <div className="edu-nn-toolbar-group">
        <span className="edu-nn-toolbar-label">{t('NN_HIDDEN_LAYERS', undefined, locale)}</span>
        <button
          type="button"
          className="edu-tier-btn"
          disabled={hidden === 0}
          onClick={() => set(withHiddenLayerRemoved(nn))}
          aria-label={t('NN_REMOVE_LAYER', undefined, locale)}
          title={t('NN_REMOVE_LAYER', undefined, locale)}
        >
          −
        </button>
        <span className="edu-nn-toolbar-count">{hidden}</span>
        <button
          type="button"
          className="edu-tier-btn"
          disabled={hidden >= NN_MAX_HIDDEN_LAYERS}
          onClick={() => set(withHiddenLayerAdded(nn))}
          aria-label={t('NN_ADD_LAYER', undefined, locale)}
          title={t('NN_ADD_LAYER', undefined, locale)}
        >
          +
        </button>
      </div>

      <label className="edu-nn-toolbar-group">
        <span className="edu-nn-toolbar-label">{t('NN_ACTIVATION', undefined, locale)}</span>
        <select
          className="edu-input"
          value={nn.activation}
          onChange={(event) => {
            const activation = NnActivationSchema.safeParse(event.target.value);
            if (activation.success) set({ ...nn, activation: activation.data });
          }}
        >
          {activations.map((a) => (
            <option key={a} value={a}>
              {t(ACTIVATION_LABELS[a], undefined, locale)}
            </option>
          ))}
        </select>
      </label>

      <label className="edu-nn-toolbar-group">
        <span className="edu-nn-toolbar-label">{t('NN_DECIMALS', undefined, locale)}</span>
        <select
          className="edu-input"
          value={nn.precision ?? 2}
          onChange={(event) => set({ ...nn, precision: Number(event.target.value) })}
        >
          {DECIMALS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>

      <div className="edu-nn-toolbar-group">
        <button
          type="button"
          className="edu-tier-btn"
          disabled={from === undefined || to === undefined}
          onClick={() => {
            if (from === undefined || to === undefined) return;
            const random = withRandomValues(nn, from, to);
            set(integersOnly ? withRoundedValues(random) : random);
          }}
        >
          {t('NN_RANDOM_VALUES', undefined, locale)}
        </button>
        <label className="edu-nn-toolbar-group">
          <span className="edu-nn-toolbar-label">{t('NN_RANDOM_FROM', undefined, locale)}</span>
          <input
            className={`edu-input edu-nn-number ${from === undefined ? 'invalid' : ''}`}
            value={randomFrom}
            onChange={(event) => setRandomFrom(event.target.value)}
          />
        </label>
        <label className="edu-nn-toolbar-group">
          <span className="edu-nn-toolbar-label">{t('NN_RANDOM_TO', undefined, locale)}</span>
          <input
            className={`edu-input edu-nn-number ${to === undefined ? 'invalid' : ''}`}
            value={randomTo}
            onChange={(event) => setRandomTo(event.target.value)}
          />
        </label>
      </div>
    </>
  );
}

interface ModeButton {
  mode: NnTabMode;
  label: MessageKey;
}

const MODES: ModeButton[] = [
  { mode: 'define', label: 'NN_MODE_DEFINE' },
  { mode: 'explore', label: 'NN_MODE_EXPLORE' },
  { mode: 'learn', label: 'NN_MODE_LEARN' },
];

const HELP: Record<NnTabMode, MessageKey> = {
  define: 'NN_TAB_HELP',
  explore: 'NN_EXPLORE_HELP',
  learn: 'NN_LEARN_HELP',
};

/** Switches between defining the network and exploring it with test data. */
function NnModeSwitch(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const current = useLabStore((s) => s.nnTabMode);
  return (
    <div className="edu-nn-modes" role="group" aria-label={t('NN_MODE', undefined, locale)}>
      {MODES.map(({ mode, label }) => (
        <button
          key={mode}
          type="button"
          className={`edu-tier-btn ${mode === current ? 'active' : ''}`}
          aria-pressed={mode === current}
          onClick={() => useLabStore.getState().setNnTabMode(mode)}
        >
          {t(label, undefined, locale)}
        </button>
      ))}
    </div>
  );
}

/** Learn: the training data, the network as training changes it, and its charts. */
function NnLearnView({ nn }: { nn: NeuralNetwork }): ReactElement {
  const training = useLabStore((s) => s.nnTraining.network);
  const selected = useLabStore(useShallow((s) => s.nnSelectedParam));
  const shown = training ?? nn;
  return (
    <div className="edu-nn-explore">
      <NnTrainingDataTable nn={nn} />
      <NnGraph
        nn={shown}
        selection={{
          selected,
          onSelect: (param) => useLabStore.getState().selectNnParam(param),
        }}
      />
      <NnLearnCharts nn={shown} />
    </div>
  );
}

/** The xNN tab: the program's neural network, to define, explore with test data, or train. */
export function NeuralNetworkTab(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  const mode = useLabStore((s) => s.nnTabMode);
  const rows = useLabStore((s) => s.nnExploreRows);
  const step = useLabStore(useShallow((s) => s.nnExploreStep));
  const view = useMemo(() => exploreView(nn, rows[step.row], step), [nn, rows, step]);
  return (
    <div className="edu-nn-tab">
      <div className="edu-nn-toolbar">
        <NnModeSwitch />
        {mode === 'define' && <NnDefineTools />}
        {mode === 'explore' && <NnExploreControls nn={nn} view={view} />}
        {mode === 'learn' && <NnLearnControls nn={nn} />}
      </div>
      <p className="edu-help-text edu-nn-help">{t(HELP[mode], undefined, locale)}</p>
      {mode === 'define' && <NnGraph nn={nn} />}
      {mode === 'explore' && (
        <div className="edu-nn-explore">
          <NnTestDataTable nn={nn} />
          <NnGraph nn={nn} explore={view} />
        </div>
      )}
      {mode === 'learn' && <NnLearnView nn={nn} />}
    </div>
  );
}
