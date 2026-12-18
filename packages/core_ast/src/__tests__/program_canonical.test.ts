import { getPresetConfiguration } from '@edulab/platforms';
import type { ExtensionId, RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../index.js';
import {
  START_STACK_POSITION,
  canonicalJson,
  canonicalProgramDocument,
  canonicalWorkspace,
  countBlocks,
  defaultNeuralNetwork,
  withLayerSize,
  workspaceFromCanonical,
} from '../index.js';

/** A square drive: start, then a wait and a loose `x := 1` stack; IDs and places vary. */
function program(opts: {
  idPrefix: string;
  startAt: [number, number];
  looseAt: [number, number];
  looseFirst?: boolean;
  variable?: string;
  waitMs?: number;
}): BlocklyWorkspaceState {
  const varId = `${opts.idPrefix}-var`;
  const start: BlocklyBlockState = {
    type: 'robControls_start',
    id: `${opts.idPrefix}-start`,
    x: opts.startAt[0],
    y: opts.startAt[1],
    next: {
      block: {
        type: 'robControls_wait_time',
        id: `${opts.idPrefix}-wait`,
        inputs: {
          WAIT: {
            shadow: {
              type: 'math_number',
              id: `${opts.idPrefix}-num`,
              fields: { NUM: opts.waitMs ?? 500 },
            },
          },
        },
      },
    },
  };
  const loose: BlocklyBlockState = {
    type: 'variables_set',
    id: `${opts.idPrefix}-set`,
    x: opts.looseAt[0],
    y: opts.looseAt[1],
    fields: { VAR: { id: varId } },
  };
  return {
    blocks: { languageVersion: 0, blocks: opts.looseFirst ? [loose, start] : [start, loose] },
    variables: [{ name: opts.variable ?? 'x', id: varId, type: 'Number' }],
  };
}

const hashOf = (ws: BlocklyWorkspaceState) => canonicalJson(canonicalWorkspace(ws));

describe('canonical programs', () => {
  const a = program({ idPrefix: 'a', startAt: [370, 70], looseAt: [800, 300] });

  it('ignores block IDs, variable IDs, positions and stack order', () => {
    const b = program({ idPrefix: 'bb', startAt: [10, 900], looseAt: [5, 5], looseFirst: true });
    expect(hashOf(b)).toBe(hashOf(a));
    const json = hashOf(a);
    expect(json).not.toContain('a-start');
    expect(json).not.toContain('a-var');
    expect(json).not.toContain('"x":370');
  });

  it('tells apart renamed variables, changed fields and added loose blocks', () => {
    expect(
      hashOf(program({ idPrefix: 'a', startAt: [0, 0], looseAt: [0, 0], variable: 'speed' })),
    ).not.toBe(hashOf(a));
    expect(
      hashOf(program({ idPrefix: 'a', startAt: [0, 0], looseAt: [0, 0], waitMs: 1000 })),
    ).not.toBe(hashOf(a));
    const more = program({ idPrefix: 'a', startAt: [0, 0], looseAt: [0, 0] });
    more.blocks.blocks.push({ type: 'robActions_display_clear', id: 'extra' });
    expect(hashOf(more)).not.toBe(hashOf(a));
  });

  it('restores every block with new IDs and the start stack at its usual place', () => {
    const restored = workspaceFromCanonical(canonicalWorkspace(a));
    const [start, loose] = restored.blocks.blocks;
    expect(start?.type).toBe('robControls_start');
    expect({ x: start?.x, y: start?.y }).toEqual(START_STACK_POSITION);
    expect(loose?.type).toBe('variables_set');
    expect(loose?.x).toBeUndefined();
    expect(restored.variables).toEqual([{ name: 'x', id: 'v1', type: 'Number' }]);
    expect(loose?.fields?.['VAR']).toEqual({ id: 'v1' });
    expect(countBlocks(canonicalWorkspace(a))).toBe(4);
  });

  it('keeps a configuration only if it differs from the preset, and sorts extensions', () => {
    const doc = canonicalProgramDocument({
      v: 1,
      robot: 'calliope2017NoBlue',
      program: canonicalWorkspace(a),
      configuration: getPresetConfiguration('calliope2017NoBlue').configuration,
      extensions: ['pxt', 'nn'],
      sim: { background: 'x' },
    });
    expect(doc.extensions).toEqual(['nn', 'pxt']);
    expect(doc.configuration).toBeUndefined();
    expect('sim' in doc).toBe(false);

    const changed = structuredClone(getPresetConfiguration('calliope2017NoBlue').configuration);
    changed.components = {};
    expect(
      canonicalProgramDocument({
        v: 1,
        robot: 'calliope2017NoBlue',
        program: {},
        configuration: changed,
      }).configuration,
    ).toEqual(changed);
  });

  it('keeps the neural network only while the nn extension is active', () => {
    const neuralNetwork = withLayerSize(defaultNeuralNetwork(), 0, 2);
    const doc = (robot: RobotId, extensions?: ExtensionId[]) =>
      canonicalProgramDocument({
        v: 1,
        robot,
        program: {},
        neuralNetwork,
        ...(extensions ? { extensions } : {}),
      });
    expect(doc('calliope2017NoBlue', ['nn']).neuralNetwork).toEqual(neuralNetwork);
    expect(doc('calliope2017NoBlue').neuralNetwork).toBeUndefined();
    // The xNN robot has the extension built in.
    expect(doc('xNN').neuralNetwork).toEqual(neuralNetwork);
  });

  it('sorts object keys', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [{ f: 1, e: 2 }] } })).toBe(
      '{"a":{"c":[{"e":2,"f":1}],"d":2},"b":1}',
    );
  });

  it('sorts keys across flat sequential stacks longer than 64 blocks and truncates deep trees safely', () => {
    const buildChain = (reverseLeafFields: boolean) => {
      let current: Record<string, unknown> = reverseLeafFields
        ? { type: 'leaf', fields: { Z: 2, A: 1 } }
        : { fields: { A: 1, Z: 2 }, type: 'leaf' };
      for (let i = 0; i < 150; i++) {
        current = { type: 'step', next: { block: current } };
      }
      return current;
    };
    expect(canonicalJson(buildChain(true))).toBe(canonicalJson(buildChain(false)));

    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 5_000; i++) {
      deep = { child: deep };
    }
    expect(() => canonicalJson(deep)).not.toThrow();
  });
});
