/*
 * Based on the TensorFlow Playground (https://github.com/tensorflow/playground),
 * Copyright 2016 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.
 * Changed by EDU Lab: rewritten in TypeScript, from the Open Roberta Lab's port.
 */
import { parseNnNumber } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';
import { NnDataTable } from './nn_data_table.js';
import { formatNnValue } from './nn_layout.js';
import { paramValue } from './nn_learn.js';
import type { NnParam } from './nn_learn.js';
import { NnLineChart } from './nn_line_chart.js';
import type { NnChartPoint } from './nn_line_chart.js';
import { runNnTraining } from './nn_trainer.js';

const EPOCH_CHOICES = [100, 1000, 10000];

/** Decimals of losses, which get small as the network learns. */
const LOSS_DECIMALS = 4;

/** The training buttons and settings, and where training is. */
export function NnLearnControls({ nn }: { nn: NeuralNetwork }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const running = useLabStore((s) => s.nnTraining.running);
  const epoch = useLabStore((s) => s.nnTraining.epoch);
  const loss = useLabStore((s) => s.nnTraining.snapshots.at(-1)?.loss);
  const rowCount = useLabStore((s) => s.nnTrainingRows.length);
  const epochs = useLabStore((s) => s.nnEpochsToTrain);
  const [rateText, setRateText] = useState(String(nn.learningRate));
  const rate = parseNnNumber(rateText);
  const rateValid = rate !== undefined && rate > 0;
  const store = useLabStore.getState();

  // Stops training when the tab closes.
  useEffect(() => () => useLabStore.getState().setNnTrainingRunning(false), []);

  return (
    <div className="edu-nn-explore-controls">
      <div className="edu-nn-toolbar-group">
        <button
          type="button"
          className="edu-tier-btn"
          disabled={running || rowCount === 0}
          title={t('NN_LEARN_ONE_ROW_TITLE', undefined, locale)}
          onClick={() => store.trainNnRow()}
        >
          {t('NN_LEARN_ONE_ROW', undefined, locale)}
        </button>
        <button
          type="button"
          className="edu-tier-btn"
          disabled={running || rowCount === 0}
          title={t('NN_LEARN_ONE_EPOCH_TITLE', undefined, locale)}
          onClick={() => store.trainNnEpochs(1)}
        >
          {t('NN_LEARN_ONE_EPOCH', undefined, locale)}
        </button>
        <button
          type="button"
          className={`edu-tier-btn ${running ? 'active' : ''}`}
          disabled={rowCount === 0}
          aria-pressed={running}
          title={t('NN_LEARN_TRAIN_TITLE', undefined, locale)}
          onClick={() => (running ? store.setNnTrainingRunning(false) : runNnTraining())}
        >
          {t(running ? 'NN_LEARN_PAUSE' : 'NN_LEARN_TRAIN', undefined, locale)}
        </button>
        <button
          type="button"
          className="edu-tier-btn"
          title={t('NN_LEARN_RESET_TITLE', undefined, locale)}
          onClick={() => store.resetNnTraining()}
        >
          {t('NN_LEARN_RESET', undefined, locale)}
        </button>
      </div>
      <label className="edu-nn-toolbar-group">
        <span className="edu-nn-toolbar-label">{t('NN_LEARN_EPOCHS', undefined, locale)}</span>
        <select
          className="edu-input"
          value={epochs}
          onChange={(event) => store.setNnEpochsToTrain(Number(event.target.value))}
        >
          {EPOCH_CHOICES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="edu-nn-toolbar-group">
        <span className="edu-nn-toolbar-label">{t('NN_LEARNING_RATE', undefined, locale)}</span>
        <input
          className={`edu-input edu-nn-number ${rateValid ? '' : 'invalid'}`}
          value={rateText}
          aria-invalid={!rateValid}
          onChange={(event) => {
            setRateText(event.target.value);
            const value = parseNnNumber(event.target.value);
            const current = useLabStore.getState().neuralNetwork;
            if (value !== undefined && value > 0 && value !== current.learningRate) {
              store.setNeuralNetwork({ ...current, learningRate: value });
            }
          }}
        />
      </label>
      <div className="edu-nn-explore-status" aria-live="polite">
        {epoch > 0 && <span>{t('NN_LEARN_EPOCH', { epoch: String(epoch) }, locale)}</span>}
        {loss !== undefined && (
          <span className="edu-nn-explore-math">
            {t('NN_LEARN_LOSS', { loss: formatNnValue(loss, LOSS_DECIMALS, locale) }, locale)}
          </span>
        )}
      </div>
    </div>
  );
}

/** The training data: input values followed by the wanted output values. */
export function NnTrainingDataTable({ nn }: { nn: NeuralNetwork }): ReactElement {
  const rows = useLabStore((s) => s.nnTrainingRows);
  const started = useLabStore((s) => s.nnTraining.original !== null);
  const row = useLabStore((s) => s.nnTraining.row);
  const setRows = (changed: string[][]) => useLabStore.getState().setNnTrainingRows(changed);
  return (
    <NnDataTable
      title="NN_TRAINING_DATA"
      columns={[...nn.inputs, ...nn.outputs]}
      targets={nn.outputs.length}
      rows={rows}
      currentRow={started ? row : undefined}
      fileName="training-data.csv"
      onRowsChange={setRows}
      onLoad={setRows}
    />
  );
}

function paramTitle(param: NnParam, locale: string): string {
  return param.kind === 'weight'
    ? t('NN_EDIT_WEIGHT', { from: param.from, to: param.to }, locale)
    : t('NN_EDIT_BIAS', { name: param.name }, locale);
}

/** The loss over the epochs, and the course of the selected weight or bias. */
export function NnLearnCharts({ nn }: { nn: NeuralNetwork }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const snapshots = useLabStore((s) => s.nnTraining.snapshots);
  const selected = useLabStore((s) => s.nnSelectedParam);
  const precision = Math.max(nn.precision ?? 2, 2);
  const losses: NnChartPoint[] = snapshots.map((s) => ({ epoch: s.epoch, value: s.loss }));
  const course: NnChartPoint[] = [];
  if (selected) {
    for (const s of snapshots) {
      const value = paramValue(s.network, selected);
      if (value !== undefined) course.push({ epoch: s.epoch, value });
    }
  }
  return (
    <div className="edu-nn-charts">
      <NnLineChart
        title={t('NN_CHART_LOSS', undefined, locale)}
        points={losses}
        format={(value) => formatNnValue(value, LOSS_DECIMALS, locale)}
        fromZero
      />
      {selected ? (
        <NnLineChart
          title={paramTitle(selected, locale)}
          points={course}
          format={(value) => formatNnValue(value, precision, locale)}
        />
      ) : (
        <p className="edu-help-text">{t('NN_CHART_PICK', undefined, locale)}</p>
      )}
    </div>
  );
}
