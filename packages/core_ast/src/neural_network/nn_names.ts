import type { NeuralNetwork } from '@edulab/protocol';
import { neuronNames } from './nn_model.js';

/** Neuron names become variable names in the generated code. */
const NEURON_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/** Whether `name` is a well-formed neuron name. */
export function isNeuronName(name: string): boolean {
  return NEURON_NAME.test(name);
}

/** Whether neuron `oldName` of `nn` may be renamed to `newName`: well-formed and unused. */
export function canRenameNeuron(nn: NeuralNetwork, oldName: string, newName: string): boolean {
  if (newName === oldName) return true;
  return isNeuronName(newName) && !neuronNames(nn).includes(newName);
}

/** Names of `nn` that are malformed or used for more than one neuron. */
export function invalidNeuronNames(nn: NeuralNetwork): string[] {
  const names = neuronNames(nn);
  return [...new Set(names.filter((n, i) => !isNeuronName(n) || names.indexOf(n) !== i))];
}
