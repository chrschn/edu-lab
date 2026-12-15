/*
 * Based on the TensorFlow Playground (https://github.com/tensorflow/playground),
 * Copyright 2016 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.
 * Changed by EDU Lab: rewritten in TypeScript, from the Open Roberta Lab's port.
 */
import type { NnActivation } from '@edulab/protocol';

/** An activation function and its derivative. */
export interface NnActivationFunction {
  output(x: number): number;
  derivative(x: number): number;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/** The activation functions of neural networks, by key. */
export const NN_ACTIVATIONS: Readonly<Record<NnActivation, NnActivationFunction>> = {
  linear: { output: (x) => x, derivative: () => 1 },
  relu: { output: (x) => Math.max(0, x), derivative: (x) => (x <= 0 ? 0 : 1) },
  tanh: { output: (x) => Math.tanh(x), derivative: (x) => 1 - Math.tanh(x) ** 2 },
  sigmoid: { output: sigmoid, derivative: (x) => sigmoid(x) * (1 - sigmoid(x)) },
  // A step has no useful derivative; training treats it as linear.
  bool: { output: (x) => (x < 1 ? 0 : 1), derivative: () => 1 },
};
