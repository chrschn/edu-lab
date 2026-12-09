/** What the generic sensor block offers: the sensors of the robot's own sensor blocks. */
import type { NepoDataType } from '@edulab/core-ast';
import { expressionType, filterToolboxPlacements, parseExprBlock } from '@edulab/core-ast';
import { closestColour } from '@edulab/platforms';
import type { ConfigurationModel, RobotPluginManifest } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { FEATURE_BLOCKS, FEATURE_VARIANTS, SENSOR_BLOCKS } from '@edulab/blocks';
import type { NepoBlockJson } from '@edulab/blocks';
import type { ComponentPortOptions } from './sensor_ports.js';

/** A field of a sensor block: fixed options, or the components of a port dropdown. */
export interface SensorArg extends ComponentPortOptions {
  type: string;
  name: string;
  options?: ReadonlyArray<readonly [label: string, value: string]>;
}

/** The fields of a sensor block that select which sensor, or which of its values, it reads. */
export type SensorArgName = 'SENSORPORT' | 'SLOT';

/** A sensor in one of its modes. */
export interface SensorChoice {
  /** `<sensor>_<mode>`, as the generic sensor block stores it. Built from the block definitions. */
  id: string;
  /** The sensor and the mode, with message references. */
  message: string;
  args: Partial<Record<SensorArgName, SensorArg>>;
}

type CompareOp = 'EQ' | 'LT' | 'GT';

/** What a sensor value is compared with at first. */
export interface SensorComparison {
  op: CompareOp;
  value: Blockly.serialization.blocks.State;
}

const GENERIC_SENSOR_BLOCK = 'robSensors_getSample';

/** The sensors that a new condition prefers, in this order, by the prefix of their choices. */
const PREFERRED_SENSORS = ['TOUCH_', 'KEY_'] as const;

const number = (op: CompareOp, value: number): SensorComparison => ({
  op,
  value: { type: 'math_number', fields: { NUM: value } },
});

const TRUE: SensorComparison = {
  op: 'EQ',
  value: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } },
};

/** Comparisons by choice, or by sensor for all its number modes. */
// Keyed by string, as the choices are built at runtime.
const COMPARISONS: Partial<Record<string, SensorComparison>> = {
  // Runtimes differ in whether a line is a number or a Boolean, and 1 equals both.
  INFRARED_LINE: number('EQ', 1),
  ULTRASONIC_PRESENCE: TRUE,
  IRREMOTE: TRUE,
  COLOUR: number('LT', 50),
  HTCOLOUR: number('LT', 50),
  COLOURTCS3472: number('LT', 50),
  LIGHT: number('LT', 50),
  SOUND: number('GT', 50),
  GYRO: number('GT', 90),
  ENCODER: number('GT', 30),
  ENCODER_DEGREE: number('GT', 180),
  ENCODER_ROTATIONS: number('GT', 2),
  TEMPERATURE: number('LT', 20),
  HUMIDITY_TEMPERATURE: number('LT', 20),
  TIMER: number('GT', 500),
  ACCELEROMETER: number('GT', 0),
  TOUCH: number('GT', 30),
  RSSI: number('GT', -60),
  PIN_ANALOG: number('GT', 100),
  PIN_DIGITAL: number('EQ', 1),
};

const DEFAULT_COMPARISON = number('LT', 30);
const DEFAULT_COLOUR = '#b30006';

function isSensorArg(arg: unknown): arg is SensorArg {
  return typeof arg === 'object' && arg !== null && 'type' in arg && 'name' in arg;
}

/** The sensor part of the choices of a sensor block, or `undefined` for other blocks. */
function sensorName(blockType: string): string | undefined {
  return /^robSensors_([a-z0-9]+)_getSample$/.exec(blockType)?.[1].toUpperCase();
}

/** The definitions of the sensor blocks on the robot, by block type. */
function sensorBlocks(manifest: RobotPluginManifest | undefined): Map<string, NepoBlockJson> {
  const blocks = new Map<string, NepoBlockJson>();
  for (const block of [...SENSOR_BLOCKS, ...FEATURE_BLOCKS]) {
    if (sensorName(block.type) === undefined) continue;
    const variant = FEATURE_VARIANTS.find(
      (v) => v.block.type === block.type && manifest?.codegen.features?.includes(v.feature),
    );
    blocks.set(block.type, variant?.block ?? block);
  }
  return blocks;
}

/** The mode of a sensor block without a mode field. */
function defaultMode(blockType: string): string {
  const expr = parseExprBlock({ type: blockType, id: '' });
  return expr.kind === 'SensorExpr' ? expr.mode : 'VALUE';
}

/** The text of a sensor block without its "get", its question mark, and its port and slot. */
function choiceMessage(block: NepoBlockJson, args: readonly SensorArg[], modeLabel: string) {
  return block.message0
    .replace('%{BKY_SENSOR_GET}', '')
    .replace(/%(\d+)/g, (_, n: string) => (args[Number(n) - 1]?.name === 'MODE' ? modeLabel : ''));
}

function choicesOf(block: NepoBlockJson): SensorChoice[] {
  const args = (block.args0 ?? []).filter(isSensorArg);
  const arg = (name: string) => args.find((a) => a.name === name);
  const modes = arg('MODE')?.options ?? [['', defaultMode(block.type)]];
  const [port, slot] = [arg('SENSORPORT'), arg('SLOT')];
  return modes.map(([modeLabel, mode]) => ({
    id: `${sensorName(block.type)}_${mode}`,
    message: choiceMessage(block, args, modeLabel),
    args: { ...(port && { SENSORPORT: port }), ...(slot && { SLOT: slot }) },
  }));
}

/** The type of the sensor values of a choice on the robot. */
function choiceType(id: string, manifest: RobotPluginManifest | undefined): NepoDataType {
  const expr = parseExprBlock({ type: GENERIC_SENSOR_BLOCK, id: '', fields: { SENSORTYPE: id } });
  const features = manifest?.codegen.features;
  return expressionType(expr, { variables: new Map(), methods: new Map(), features });
}

/** The sensors that the robot has in the configuration, in toolbox order, with all their modes. */
export function sensorChoices(
  manifest: RobotPluginManifest | undefined,
  config: ConfigurationModel | undefined,
): SensorChoice[] {
  if (!manifest || !config) return [];
  const blocks = sensorBlocks(manifest);
  const types = new Set(
    filterToolboxPlacements(manifest, config, 'expert').map((p) => p.blockType),
  );
  return (
    [...types]
      .flatMap((type) => blocks.get(type) ?? [])
      .flatMap(choicesOf)
      // Lists can't be compared.
      .filter(({ id }) => !choiceType(id, manifest).startsWith('ARRAY'))
  );
}

/** The choice with the ID, whether or not the robot has the sensor in its configuration. */
export function findSensorChoice(
  id: string,
  manifest: RobotPluginManifest | undefined,
): SensorChoice | undefined {
  return [...sensorBlocks(manifest).values()].flatMap(choicesOf).find((c) => c.id === id);
}

/** The choice of a new block: something to press if there is any, else the first sensor. */
export function defaultSensorChoice(choices: readonly SensorChoice[]): SensorChoice | undefined {
  for (const prefix of PREFERRED_SENSORS) {
    const preferred = choices.find(({ id }) => id.startsWith(prefix));
    if (preferred) return preferred;
  }
  return choices[0];
}

/** The text of a choice in the UI language. */
export function sensorChoiceLabel(choice: SensorChoice): string {
  return Blockly.utils.parsing
    .replaceMessageReferences(choice.message)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*\?$/, '');
}

/** The colour of the robot's palette that colour sensors are compared with at first. */
function comparedColour(manifest: RobotPluginManifest | undefined): string {
  const palette = (manifest?.programmingBlocks ?? []).flatMap(({ blockType, defaultFields }) => {
    const colour = blockType === 'robColour_picker' ? defaultFields?.['COLOUR'] : undefined;
    return typeof colour === 'string' ? [colour] : [];
  });
  return palette.length > 0 ? closestColour(DEFAULT_COLOUR, palette) : DEFAULT_COLOUR;
}

/** The comparison that fits the values of a choice. */
export function sensorComparison(
  id: string,
  manifest: RobotPluginManifest | undefined,
): SensorComparison {
  const type = choiceType(id, manifest);
  if (type === 'BOOLEAN') return TRUE;
  if (type === 'COLOUR') {
    const colour = comparedColour(manifest);
    return { op: 'EQ', value: { type: 'robColour_picker', fields: { COLOUR: colour } } };
  }
  return COMPARISONS[id] ?? COMPARISONS[id.split('_')[0]] ?? DEFAULT_COMPARISON;
}

/** A condition on one of the robot's sensors, or `undefined` if it has none. */
export function sensorCondition(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
): Blockly.serialization.blocks.State | undefined {
  const choice = defaultSensorChoice(sensorChoices(manifest, config));
  if (!choice) return undefined;
  const { op, value } = sensorComparison(choice.id, manifest);
  return {
    type: 'logic_compare',
    fields: { OP: op },
    inputs: {
      A: { block: { type: GENERIC_SENSOR_BLOCK, fields: { SENSORTYPE: choice.id } } },
      B: { shadow: value },
    },
  };
}
