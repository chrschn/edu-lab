import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/**
 * Which neurons a neuron dropdown offers: inputs, outputs, those with a bias (hidden and output
 * neurons), or any.
 */
export type NeuronRole = 'input' | 'output' | 'bias' | 'any';

const NEURON_ROLES: readonly NeuronRole[] = ['input', 'output', 'bias', 'any'];

/** Whether `value` is a {@link NeuronRole}. */
export function isNeuronRole(value: unknown): value is NeuronRole {
  return NEURON_ROLES.some((role) => role === value);
}

/** Blockly JSON definitions of the blocks for the neural network (xNN). */
export const NN_BLOCKS: NepoBlockJson[] = [
  // Neural Network (xNN) blocks
  {
    type: 'robActions_nnstep',
    message0: '%{BKY_NN_STEP}',
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robActions_set_inputneuron_val',
    message0: '%{BKY_NN_SET_INPUT_NEURON_VALUE} %1 %2',
    args0: [
      { type: 'field_neuron', name: 'NAME', role: 'input' },
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robSensors_get_outputneuron_val',
    message0: '%{BKY_NN_GET_OUTPUT_NEURON_VALUE} %1',
    args0: [{ type: 'field_neuron', name: 'NAME', role: 'output' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robActions_set_weight',
    message0: '%{BKY_NN_SET_WEIGHT} %1 %{BKY_NN_TARGET} %2 %3',
    args0: [
      { type: 'field_neuron', name: 'FROM', role: 'any' },
      { type: 'field_neuron', name: 'TO', role: 'any' },
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robActions_set_bias',
    message0: '%{BKY_NN_SET_BIAS} %1 %2',
    args0: [
      { type: 'field_neuron', name: 'NAME', role: 'bias' },
      { type: 'input_value', name: 'VALUE', check: 'Number' },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robSensors_get_weight',
    message0: '%{BKY_NN_GET_WEIGHT} %1 %{BKY_NN_TARGET} %2',
    args0: [
      { type: 'field_neuron', name: 'FROM', role: 'any' },
      { type: 'field_neuron', name: 'TO', role: 'any' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
  {
    type: 'robSensors_get_bias',
    message0: '%{BKY_NN_GET_BIAS} %1',
    args0: [{ type: 'field_neuron', name: 'NAME', role: 'bias' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.NN,
  },
];
