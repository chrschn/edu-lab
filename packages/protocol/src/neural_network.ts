import { z } from 'zod';

/** Most neurons in one layer of a neural network. */
export const NN_MAX_LAYER_SIZE = 9;

/** Most hidden layers of a neural network. */
export const NN_MAX_HIDDEN_LAYERS = 6;

/** Activation functions that a neural network applies to its hidden and output neurons. */
export const NnActivationSchema = z.enum(['linear', 'relu', 'tanh', 'sigmoid', 'bool']);
export type NnActivation = z.infer<typeof NnActivationSchema>;

// Names aren't restricted here: imported networks may break the naming rules, which the
// validator reports instead of rejecting the program.
const LayerSchema = z.array(z.string().max(80)).max(NN_MAX_LAYER_SIZE);
/** The values of one layer's neurons. */
const ValuesSchema = z.array(z.number().finite()).max(NN_MAX_LAYER_SIZE);

/** A fully connected feed-forward neural network (xNN) of a program. */
export const NeuralNetworkSchema = z.object({
  inputs: LayerSchema,
  /** Names of the hidden neurons, per hidden layer. */
  hiddenNeurons: z.array(LayerSchema).max(NN_MAX_HIDDEN_LAYERS),
  outputs: LayerSchema,
  /** `weights[l][s][t]` connects neuron `s` of layer `l` to neuron `t` of layer `l + 1`. */
  weights: z.array(z.array(ValuesSchema).max(NN_MAX_LAYER_SIZE)).max(NN_MAX_HIDDEN_LAYERS + 1),
  /** `biases[l][t]` is the bias of neuron `t` of layer `l + 1`; the input layer has none. */
  biases: z.array(ValuesSchema).max(NN_MAX_HIDDEN_LAYERS + 1),
  activation: NnActivationSchema,
  learningRate: z.number().finite().positive(),
  /** Decimals the editor shows for weights, biases and values. */
  precision: z.number().int().min(0).max(6).optional(),
});
export type NeuralNetwork = z.infer<typeof NeuralNetworkSchema>;
