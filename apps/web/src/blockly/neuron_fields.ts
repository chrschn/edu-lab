/** Dropdowns of the neurons of the program's neural network. */
import { neuronNames } from '@edulab/core-ast';
import type { NeuronRole } from '@edulab/blocks';
import { isNeuronRole } from '@edulab/blocks';
import type { NeuralNetwork } from '@edulab/protocol';
import * as Blockly from 'blockly';

let networkSource: () => NeuralNetwork | undefined = () => undefined;

/** Sets the neural network that neuron dropdowns offer their neurons from. */
export function setBlocklyNeuralNetworkSource(source: () => NeuralNetwork | undefined): void {
  networkSource = source;
}

/** The neurons of `nn` that a dropdown of `role` offers. */
export function neuronsOfRole(nn: NeuralNetwork, role: NeuronRole): string[] {
  switch (role) {
    case 'input':
      return [...nn.inputs];
    case 'output':
      return [...nn.outputs];
    case 'bias':
      return [...nn.hiddenNeurons.flat(), ...nn.outputs];
    case 'any':
      return neuronNames(nn);
  }
}

/** Dropdown of the neurons of the neural network that a block can use. */
export class FieldNeuron extends Blockly.FieldDropdown {
  // Unset while the dropdown's constructor already asks for the options.
  private readonly role: NeuronRole | undefined;

  constructor(role: NeuronRole) {
    super(function (this: Blockly.FieldDropdown) {
      return (this as FieldNeuron).neuronOptions();
    });
    this.role = role;
  }

  static override fromJson(options: Blockly.FieldDropdownFromJsonConfig & { role?: unknown }) {
    return new FieldNeuron(isNeuronRole(options.role) ? options.role : 'any');
  }

  /** The neurons the field offers. */
  neurons(): string[] {
    const nn = networkSource();
    return nn && this.role ? neuronsOfRole(nn, this.role) : [];
  }

  private neuronOptions(): Blockly.MenuOption[] {
    const neurons = this.neurons();
    const value = this.getValue();
    // Keep a neuron the network no longer has, so changing the network never alters a program.
    if (value && !neurons.includes(value)) neurons.push(value);
    // A dropdown needs an option; a network has at least one neuron of each role but `bias`.
    return neurons.length > 0 ? neurons.map((n) => [n, n]) : [['-', '']];
  }

  override setSourceBlock(block: Blockly.Block): void {
    super.setSourceBlock(block);
    // Default to the first neuron; deserialization overrides it afterwards.
    Blockly.Events.disable();
    try {
      this.setValue(this.neurons()[0] ?? '');
    } finally {
      Blockly.Events.enable();
    }
  }

  override getOptions(): Blockly.MenuOption[] {
    // Never cached: options depend on the network and the current value.
    return super.getOptions(false);
  }

  protected override doClassValidation_(newValue?: string): string | null {
    return newValue ?? null;
  }
}
