import {
  canRenameNeuron,
  neuronBias,
  neuronWeight,
  parseNnNumber,
  steppedNnText,
  withNeuronBias,
  withNeuronWeight,
} from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type { NeuralNetwork } from '@edulab/protocol';
import { useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, ReactElement, ReactNode } from 'react';
import { Icon } from '../../icons/icon.js';
import { useLabStore } from '../../store/use_lab_store.js';
import { formatNnValue } from './nn_layout.js';

/** What the popover edits, and where it opens, in pixels from the network view's corner. */
export type NnEdit =
  | { kind: 'weight'; from: string; to: string; x: number; y: number }
  | { kind: 'bias'; name: string; x: number; y: number }
  | { kind: 'name'; name: string; x: number; y: number };

/** The value a weight or bias edit changes, or undefined for a name. */
function editedValue(nn: NeuralNetwork, edit: NnEdit): number | undefined {
  switch (edit.kind) {
    case 'weight':
      return neuronWeight(nn, edit.from, edit.to) ?? 0;
    case 'bias':
      return neuronBias(nn, edit.name) ?? 0;
    case 'name':
      return undefined;
  }
}

/** The network with the edited weight or bias set to `value`. */
function withValue(nn: NeuralNetwork, edit: NnEdit, value: number): NeuralNetwork {
  if (edit.kind === 'weight') return withNeuronWeight(nn, edit.from, edit.to, value);
  if (edit.kind === 'bias') return withNeuronBias(nn, edit.name, value);
  return nn;
}

/** Decimals a stepped value keeps, so that float errors such as 0.30000000000000004 don't show. */
const STEP_DECIMALS = 10;

/**
 * A small editor over the network view for one weight, bias or neuron name.
 *
 * A value changes the network while it's typed or stepped, so the view shows it at once; abort
 * restores the value from before. A name changes only on confirm, since it renames blocks too.
 */
export function NnEditPopover({
  edit,
  onClose,
}: {
  edit: NnEdit;
  onClose: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const nn = useLabStore((s) => s.neuralNetwork);
  const [original] = useState(() => editedValue(nn, edit));
  const [initial] = useState(() =>
    edit.kind === 'name' ? edit.name : formatNnValue(original ?? 0, nn.precision ?? 2, locale),
  );
  const [text, setText] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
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

  /** Puts a value into the network; the unchanged text keeps the exact value it shows rounded. */
  const apply = (changed: string) => {
    if (original === undefined) return;
    const value = changed === initial ? original : parseNnNumber(changed);
    if (value === undefined) return;
    const store = useLabStore.getState();
    if (editedValue(store.neuralNetwork, edit) !== value) {
      store.setNeuralNetwork(withValue(store.neuralNetwork, edit, value));
    }
  };

  const change = (changed: string) => {
    setText(changed);
    apply(changed);
  };

  const step = (by: number) => {
    const stepped = steppedNnText(text, by, (value) => formatNnValue(value, STEP_DECIMALS, locale));
    if (stepped !== undefined) change(stepped);
    inputRef.current?.focus();
  };

  const abort = () => {
    if (original !== undefined) apply(initial);
    onClose();
  };

  /** Keeps a valid input and closes; an invalid one is dropped on leaving, kept on confirm. */
  const confirm = (leaving: boolean) => {
    if (!valid) {
      if (leaving) abort();
      return;
    }
    if (edit.kind === 'name' && text !== initial) {
      useLabStore.getState().renameNeuron(edit.name, text.trim());
    }
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') confirm(false);
    else if (event.key === 'Escape') abort();
    else if (!isName && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      step(event.key === 'ArrowUp' ? 1 : -1);
    }
  };

  /** Confirms when focus leaves the editor, not when it moves to one of its buttons. */
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) confirm(true);
  };

  /** A button that keeps the focus in the input, so that a click doesn't count as leaving. */
  const button = (title: string, onClick: () => void, content: ReactNode, disabled = false) => (
    <button
      type="button"
      className="edu-tier-btn"
      title={title}
      aria-label={title}
      disabled={disabled}
      onPointerDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {content}
    </button>
  );

  return (
    <div
      className="edu-nn-popover"
      style={{ '--edu-nn-x': `${edit.x}px`, '--edu-nn-y': `${edit.y}px` }}
      onBlur={onBlur}
    >
      <label className="edu-field">
        <span className="edu-meta-text">{label}</span>
        <input
          ref={inputRef}
          className={`edu-input ${valid ? '' : 'invalid'}`}
          value={text}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => (isName ? setText(event.target.value) : change(event.target.value))}
          onKeyDown={onKeyDown}
          aria-invalid={!valid}
        />
      </label>
      {!valid && (
        <p className="edu-nn-popover-error">
          {t(isName ? 'NN_INVALID_NAME' : 'NN_INVALID_NUMBER', undefined, locale)}
        </p>
      )}
      <div className="edu-nn-popover-buttons">
        {!isName && (
          <>
            {button(t('NN_EDIT_DECREASE', undefined, locale), () => step(-1), '−', !valid)}
            {button(t('NN_EDIT_INCREASE', undefined, locale), () => step(1), '+', !valid)}
          </>
        )}
        <span className="edu-nn-popover-spacer" />
        {button(
          t('NN_EDIT_CONFIRM', undefined, locale),
          () => confirm(false),
          <Icon name="check" />,
          !valid,
        )}
        {button(t('NN_EDIT_ABORT', undefined, locale), abort, <Icon name="close" />)}
      </div>
    </div>
  );
}
