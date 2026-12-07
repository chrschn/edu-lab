import {
  canRenameNeuron,
  neuronBias,
  neuronWeight,
  parseNnNumber,
  withNeuronBias,
  withNeuronWeight,
} from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import { useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { useLabStore } from '../../store/use_lab_store.js';
import { formatNnValue } from './nn_layout.js';

/** What the popover edits, and where it opens, in pixels from the network view's corner. */
export type NnEdit =
  | { kind: 'weight'; from: string; to: string; x: number; y: number }
  | { kind: 'bias'; name: string; x: number; y: number }
  | { kind: 'name'; name: string; x: number; y: number };

/** The text the input starts with: the name, or the value as the network view shows it. */
function initialText(nn: NeuralNetwork, edit: NnEdit, locale: string): string {
  const precision = nn.precision ?? 2;
  switch (edit.kind) {
    case 'weight':
      return formatNnValue(neuronWeight(nn, edit.from, edit.to) ?? 0, precision, locale);
    case 'bias':
      return formatNnValue(neuronBias(nn, edit.name) ?? 0, precision, locale);
    case 'name':
      return edit.name;
  }
}

/** A small input over the network view that edits one weight, bias or neuron name. */
export function NnEditPopover({
  edit,
  onClose,
}: {
  edit: NnEdit;
  onClose: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  const [initial] = useState(() => initialText(nn, edit, locale));
  const [text, setText] = useState(initial);
  const isName = edit.kind === 'name';
  const valid = isName
    ? canRenameNeuron(nn, edit.name, text.trim())
    : parseNnNumber(text) !== undefined;

  const label =
    edit.kind === 'weight'
      ? t('NN_EDIT_WEIGHT', { from: edit.from, to: edit.to }, locale)
      : edit.kind === 'bias'
        ? t('NN_EDIT_BIAS', { name: edit.name }, locale)
        : t('NN_EDIT_NAME', { name: edit.name }, locale);

  /** Applies a valid input and closes; an invalid one is dropped on leaving, kept on Enter. */
  const commit = (leaving: boolean) => {
    // Unchanged text keeps the exact value, which the input shows rounded.
    if (text === initial) {
      onClose();
      return;
    }
    if (!valid) {
      if (leaving) onClose();
      return;
    }
    const store = useLabStore.getState();
    const value = parseNnNumber(text) ?? 0;
    if (edit.kind === 'name') store.renameNeuron(edit.name, text.trim());
    else if (edit.kind === 'bias') store.setNeuralNetwork(withNeuronBias(nn, edit.name, value));
    else store.setNeuralNetwork(withNeuronWeight(nn, edit.from, edit.to, value));
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit(false);
    else if (event.key === 'Escape') onClose();
    else if (!isName && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const step = event.key === 'ArrowUp' ? 1 : -1;
      setText(String((parseNnNumber(text) ?? 0) + step));
    }
  };

  return (
    <div
      className="edu-nn-popover"
      style={{ '--edu-nn-x': `${edit.x}px`, '--edu-nn-y': `${edit.y}px` }}
    >
      <label className="edu-field">
        <span className="edu-meta-text">{label}</span>
        <input
          className={`edu-input ${valid ? '' : 'invalid'}`}
          value={text}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => commit(true)}
          aria-invalid={!valid}
        />
      </label>
      {!valid && (
        <p className="edu-nn-popover-error">
          {t(isName ? 'NN_INVALID_NAME' : 'NN_INVALID_NUMBER', undefined, locale)}
        </p>
      )}
    </div>
  );
}
