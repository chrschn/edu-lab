/*
 * Based on the TensorFlow Playground (https://github.com/tensorflow/playground),
 * Copyright 2016 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.
 * Changed by EDU Lab: rewritten in TypeScript, from the Open Roberta Lab's port.
 */
/** Where the network view draws the neurons and connections, in SVG user units. */
import { neuralNetworkLayers } from '@edulab/core-ast';
import type { NeuralNetwork } from '@edulab/protocol';

/** Horizontal distance between the centres of two layers. */
const LAYER_GAP = 190;
/** Vertical distance between the centres of two neurons of a layer. */
const NEURON_GAP = 78;
/** Room above the neurons for the layer headings, their buttons and Explore's values. */
const HEADER_HEIGHT = 84;
/** Where the layer headings meet their buttons. */
const HEADER_Y = 32;
const MARGIN = 56;

export const NEURON_RADIUS = 24;

export interface NnNodeLayout {
  name: string;
  layer: number;
  x: number;
  y: number;
  /** The neuron's bias, or undefined for inputs, which have none. */
  bias: number | undefined;
}

export interface NnLinkLayout {
  from: NnNodeLayout;
  to: NnNodeLayout;
  weight: number;
}

export interface NnLayout {
  width: number;
  height: number;
  /** The x of each layer's centre, from the inputs to the outputs. */
  layerX: number[];
  headerY: number;
  nodes: NnNodeLayout[];
  links: NnLinkLayout[];
  /** The largest absolute weight, at least 1, which the thickest connection stands for. */
  maxWeight: number;
}

/** The layout of `nn`: layers side by side, each centred vertically. */
export function nnLayout(nn: NeuralNetwork): NnLayout {
  const layers = neuralNetworkLayers(nn);
  const tallest = Math.max(1, ...layers.map((layer) => layer.length));
  const bodyHeight = tallest * NEURON_GAP;
  const width = 2 * MARGIN + (layers.length - 1) * LAYER_GAP;
  const height = HEADER_HEIGHT + bodyHeight + MARGIN;
  const layerX = layers.map((_, l) => MARGIN + l * LAYER_GAP);
  const nodesByLayer = layers.map((names, l) =>
    names.map((name, i): NnNodeLayout => {
      const top = HEADER_HEIGHT + (bodyHeight - names.length * NEURON_GAP) / 2;
      return {
        name,
        layer: l,
        x: layerX[l] ?? 0,
        y: top + (i + 0.5) * NEURON_GAP,
        bias: l === 0 ? undefined : (nn.biases[l - 1]?.[i] ?? 0),
      };
    }),
  );
  const links = nodesByLayer
    .slice(1)
    .flatMap((targets, l) =>
      targets.flatMap((to, t) =>
        (nodesByLayer[l] ?? []).map(
          (from, s): NnLinkLayout => ({ from, to, weight: nn.weights[l]?.[s]?.[t] ?? 0 }),
        ),
      ),
    );
  const maxWeight = Math.max(1, ...links.map((link) => Math.abs(link.weight)));
  return {
    width,
    height,
    layerX,
    headerY: HEADER_Y,
    nodes: nodesByLayer.flat(),
    links,
    maxWeight,
  };
}

/** `value` with at most `precision` decimals, written as in `locale`. */
export function formatNnValue(value: number, precision: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: precision,
    useGrouping: false,
  }).format(value);
}
