import {
  parseNnNumber,
  withHiddenLayerAdded,
  withHiddenLayerRemoved,
  withRandomValues,
} from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { NnActivation } from '@edulab/protocol';
import { NN_MAX_HIDDEN_LAYERS, NnActivationSchema } from '@edulab/protocol';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';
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
function NnToolbar(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  const offered = useLabStore((s) => s.manifest.nnActivations);
  const [randomFrom, setRandomFrom] = useState('-1');
  const [randomTo, setRandomTo] = useState('1');
  const set = useLabStore.getState().setNeuralNetwork;

  // An imported network may use an activation the robot doesn't offer; it stays selectable.
  const activations = [...new Set([...(offered ?? NnActivationSchema.options), nn.activation])];
  const from = parseNnNumber(randomFrom);
  const to = parseNnNumber(randomTo);
  const hidden = nn.hiddenNeurons.length;

  return (
    <div className="edu-nn-toolbar">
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
            if (from !== undefined && to !== undefined) set(withRandomValues(nn, from, to));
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
    </div>
  );
}

/** The xNN tab: the program's neural network, to shape, name and weight. */
export function NeuralNetworkTab(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  return (
    <div className="edu-nn-tab">
      <NnToolbar />
      <p className="edu-help-text edu-nn-help">{t('NN_TAB_HELP', undefined, locale)}</p>
      <NnGraph nn={nn} />
    </div>
  );
}
