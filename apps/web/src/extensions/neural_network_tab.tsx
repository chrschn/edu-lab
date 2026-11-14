import type { ReactElement } from 'react';
import './neural_network_tab.css';

/** xNN tab: placeholder view of the neural network extension. */
export function NeuralNetworkTab(): ReactElement {
  return (
    <div className="edu-nn-tab">
      <div className="edu-card">
        <h3 className="edu-card-title">Interactive Neural Network (xNN) Topology</h3>
        <p className="edu-help-text">
          Define input neurons, hidden layers, output neurons, weights, and biases. Use{' '}
          <code>make 1 NNStep</code>, <code>set input neuron</code>, and{' '}
          <code>get output neuron</code> blocks in the Neural Network toolbox category.
        </p>
      </div>
    </div>
  );
}
