import { NN_BLOCKS } from '@edulab/blocks';
import { ALL_ROBOT_PLATFORMS, pixelFieldName } from '@edulab/platforms';
import type {
  ComponentTypeDef,
  ConfigComponentInstance,
  ConfigurationModel,
  ConnectionSlot,
  HardwareCatalogue,
  NeuralNetwork,
  RobotId,
} from '@edulab/protocol';
import {
  connectorFits,
  DEFAULT_ROBOT_ID,
  defaultProperties,
  isRobotId,
  NN_MAX_HIDDEN_LAYERS,
  NN_MAX_LAYER_SIZE,
  NnActivationSchema,
} from '@edulab/protocol';
import { clampCount, MAX_TREE_DEPTH } from '../parser/block_state.js';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../parser/blockly_json_to_ast.js';
import { parseNnNumber } from '../neural_network/nn_number.js';
import { mapBlocks } from '../program/block_ids.js';

/** An XML element, parsed without the DOM, so it works in Node.js and the browser. */
interface SimpleXmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: SimpleXmlElement[];
  text: string;
}

function decodeXmlEntities(text: string): string {
  return (
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
      // The pattern only matches hex digits, so parseInt cannot silently drop trailing garbage.
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&amp;/g, '&')
  );
}

/** Removes all `open ... close` spans linearly without regex backtracking. */
function stripDelimited(source: string, open: string, close: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const start = source.indexOf(open, pos);
    if (start < 0) return out + source.slice(pos);
    out += source.slice(pos, start);
    const end = source.indexOf(close, start + open.length);
    if (end < 0) return out;
    pos = end + close.length;
  }
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /\s*([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  let pos = 0;
  const len = attrString.length;
  while (pos < len) {
    attrRegex.lastIndex = pos;
    const match = attrRegex.exec(attrString);
    if (!match) {
      // Advance past malformed text without quadratic backtracking.
      const nextSpace = attrString.indexOf(' ', pos + 1);
      if (nextSpace < 0) break;
      pos = nextSpace + 1;
      continue;
    }
    const val = match[2] !== undefined ? match[2] : match[3];
    const key = match[1];
    if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      attrs[key] = decodeXmlEntities(val);
    }
    pos = attrRegex.lastIndex;
  }
  return attrs;
}

const TAG_NAME_RE = /^([a-zA-Z0-9_:-]+)/;

const isSafeObjectKey = (key: string): boolean =>
  key !== '' && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

/** Parses an XML string linearly into a tree of {@link SimpleXmlElement}s. */
function parseSimpleXml(xmlSource: string): SimpleXmlElement {
  // Strip preprocessor directives like `#ifdef nn ... #end`, XML declarations and comments.
  const withoutPreproc = xmlSource.replace(/^\s*#(ifdef|end).*$/gm, '');
  const withoutPi = stripDelimited(withoutPreproc, '<?xml', '?>');
  const cleaned = stripDelimited(withoutPi, '<!--', '-->').trim();

  const root: SimpleXmlElement = { tag: 'root', attrs: {}, children: [], text: '' };
  const stack: SimpleXmlElement[] = [root];

  let pos = 0;
  const len = cleaned.length;
  while (pos < len) {
    const lt = cleaned.indexOf('<', pos);
    const current = stack[stack.length - 1];
    if (lt < 0 || lt > pos) {
      const textContent = lt < 0 ? cleaned.slice(pos) : cleaned.slice(pos, lt);
      const trimmed = decodeXmlEntities(textContent);
      if (trimmed.trim().length > 0 || current.tag === 'field' || current.tag === 'comment') {
        current.text += trimmed;
      }
      if (lt < 0) break;
      pos = lt;
    }

    const gt = cleaned.indexOf('>', pos + 1);
    if (gt < 0) break;
    const inner = cleaned.slice(pos + 1, gt);
    pos = gt + 1;

    const isClosing = inner.startsWith('/');
    const body = isClosing ? inner.slice(1) : inner;
    const tagMatch = TAG_NAME_RE.exec(body);
    if (!tagMatch) continue;
    const tag = tagMatch[1];
    const rest = body.slice(tag.length);
    const isSelfClosing = !isClosing && rest.trimEnd().endsWith('/');
    const attrStr = isSelfClosing ? rest.trimEnd().slice(0, -1) : rest;

    if (isClosing) {
      if (stack.length > 1 && stack[stack.length - 1].tag === tag) {
        stack.pop();
      }
    } else if (stack.length <= MAX_TREE_DEPTH) {
      const el: SimpleXmlElement = {
        tag,
        attrs: parseAttributes(attrStr),
        children: [],
        text: '',
      };
      current.children.push(el);
      if (!isSelfClosing) {
        stack.push(el);
      }
    }
  }

  return root.children[0] ?? root;
}

function findChild(el: SimpleXmlElement, tag: string): SimpleXmlElement | undefined {
  return el.children.find((c) => c.tag === tag);
}

function findChildren(el: SimpleXmlElement, tag: string): SimpleXmlElement[] {
  return el.children.filter((c) => c.tag === tag);
}

let fallbackBlockCounter = 1;

function convertXmlBlockChainToBlocklyState(
  blockElements: SimpleXmlElement[],
  instanceX?: number,
  instanceY?: number,
): BlocklyBlockState | undefined {
  if (blockElements.length === 0) {
    return undefined;
  }

  let firstState: BlocklyBlockState | undefined;
  let prevState: BlocklyBlockState | undefined;

  for (let i = 0; i < blockElements.length; i++) {
    const el = blockElements[i];
    if (el.tag !== 'block' && el.tag !== 'shadow') {
      continue;
    }
    const state = convertSingleXmlBlock(
      el,
      i === 0 ? instanceX : undefined,
      i === 0 ? instanceY : undefined,
    );
    if (!firstState) {
      firstState = state;
    }
    if (prevState) {
      prevState.next = { block: state };
    }
    prevState = state;
  }

  return firstState;
}

function convertSingleXmlBlock(el: SimpleXmlElement, x?: number, y?: number): BlocklyBlockState {
  const id = el.attrs.id || `migrated_${fallbackBlockCounter++}`;
  const type = el.attrs.type || 'unknown';
  const disabled = el.attrs.disabled === 'true';
  const collapsed = el.attrs.collapsed === 'true';
  const inline =
    el.attrs.inline === 'true' ? true : el.attrs.inline === 'false' ? false : undefined;

  const fields: Record<string, unknown> = {};
  const inputs: Record<string, { block?: BlocklyBlockState; shadow?: BlocklyBlockState }> = {};
  const extraState: Record<string, unknown> = {};

  for (const fieldEl of findChildren(el, 'field')) {
    const name = fieldEl.attrs.name;
    // The legacy start block's DEBUG checkbox is not supported.
    if (name === 'DEBUG' && type.startsWith('robControls_start')) continue;
    if (name && isSafeObjectKey(name)) {
      fields[name] = fieldEl.text;
    }
  }

  // Handle `<mutation>` attributes and child `<arg>` elements
  const mutationEl = findChild(el, 'mutation');
  if (mutationEl) {
    for (const [k, v] of Object.entries(mutationEl.attrs)) {
      if (!isSafeObjectKey(k)) continue;
      const numVal = Number(v);
      extraState[k] = !Number.isNaN(numVal) && v.trim() !== '' ? numVal : v;
    }
    if (mutationEl.attrs.elseif !== undefined) {
      extraState.elseIfCount = Number(mutationEl.attrs.elseif) || 0;
    }
    if (mutationEl.attrs.else !== undefined) {
      extraState.hasElse = mutationEl.attrs.else === '1' || mutationEl.attrs.else === 'true';
    }
    if (mutationEl.attrs.wait !== undefined) {
      extraState.waitCount = Number(mutationEl.attrs.wait) || 0;
    }
    if (mutationEl.attrs.items !== undefined) {
      extraState.itemCount = Number(mutationEl.attrs.items) || 0;
    }
    if (mutationEl.attrs.type !== undefined) {
      extraState.listType = mutationEl.attrs.type;
    }
    const argEls = findChildren(mutationEl, 'arg');
    if (argEls.length > 0) {
      extraState.args = argEls.map((a) => ({
        name: a.attrs.name,
        type: a.attrs.type,
      }));
    }
  }

  // Handle `<value>` and `<statement>` children directly on `<block>` OR inside `<repetitions>`
  const valueAndStatementSources = [el, ...findChildren(el, 'repetitions')];
  for (const sourceEl of valueAndStatementSources) {
    for (const valEl of findChildren(sourceEl, 'value')) {
      const inputName = valEl.attrs.name;
      if (!inputName || !isSafeObjectKey(inputName)) continue;
      const childBlockEl = findChild(valEl, 'block');
      const childShadowEl = findChild(valEl, 'shadow');
      inputs[inputName] = {
        block: childBlockEl ? convertSingleXmlBlock(childBlockEl) : undefined,
        shadow: childShadowEl ? convertSingleXmlBlock(childShadowEl) : undefined,
      };
    }

    for (const stmtEl of findChildren(sourceEl, 'statement')) {
      const stmtName = stmtEl.attrs.name;
      if (!stmtName || !isSafeObjectKey(stmtName)) continue;
      const chainBlocks = stmtEl.children.filter((c) => c.tag === 'block');
      const firstInChain = convertXmlBlockChainToBlocklyState(chainBlocks);
      if (firstInChain) {
        inputs[stmtName] = { block: firstInChain };
      }
    }
  }

  const commentEl = findChild(el, 'comment');
  const dataEl = findChild(el, 'data');

  const blockState: BlocklyBlockState = {
    type,
    id,
    ...(x !== undefined ? { x } : {}),
    ...(y !== undefined ? { y } : {}),
    ...(disabled ? { enabled: false } : {}),
    ...(collapsed ? { collapsed: true } : {}),
    ...(inline !== undefined ? { inline } : {}),
    ...(dataEl?.text ? { data: dataEl.text.trim() } : {}),
    ...(Object.keys(extraState).length > 0 ? { extraState } : {}),
    ...(commentEl
      ? {
          icons: {
            comment: {
              text: commentEl.text,
              pinned: commentEl.attrs.pinned === 'true',
              height: Number(commentEl.attrs.h) || 80,
              width: Number(commentEl.attrs.w) || 160,
            },
          },
        }
      : {}),
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
  };

  // The EV3 block that chooses a predefined picture is `robActions_display_picture` here.
  if (type === 'robActions_display_picture_new' && fields.PICTURE !== undefined) {
    return { ...blockState, type: 'robActions_display_picture' };
  }
  if (type === 'robSensors_getSample') return specificSensorBlock(blockState);
  if (type === 'actions_led') return ledOnOrOffBlock(blockState);
  if (type === 'actions_led_nibo') return { ...blockState, type: 'robActions_led_switch' };
  const renamed = own(LEGACY_BLOCKS, type);
  if (renamed) return withPixelFieldNames(renameLegacyBlock(blockState, renamed));
  const variableFieldType = own(VARIABLE_INPUT_BLOCKS, type);
  if (variableFieldType) return withVariableField(blockState, variableFieldType);
  return withPixelFieldNames(blockState);
}

/** Looks up `key` as an own property so `Object.prototype` keys like `constructor` never match. */
function own<T>(record: Partial<Record<string, T>> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** An image block with the decimal column and row of its legacy pixel names in hex. */
function withPixelFieldNames(block: BlocklyBlockState): BlocklyBlockState {
  if (block.type !== 'mbedImage_image' || !block.fields) return block;
  const fields = Object.fromEntries(
    Object.entries(block.fields).map(([name, value]) => {
      const match = /^P(\d+)(\d)$/.exec(name);
      return [match ? pixelFieldName(Number(match[1]), Number(match[2])) : name, value];
    }),
  );
  return { ...block, fields };
}

/**
 * The blocks of the sensors that legacy `robSensors_getSample` blocks read, by the sensor's part of
 * their `SENSORTYPE` (`<sensor>_<mode>`), and whether the block has no `MODE` field.
 */
// Keyed by string, since it is looked up with values from legacy XML.
const SENSOR_BLOCKS: Partial<Record<string, { type: string; modeless?: boolean }>> = {
  TOUCH: { type: 'robSensors_touch_getSample' },
  ULTRASONIC: { type: 'robSensors_ultrasonic_getSample' },
  COLOUR: { type: 'robSensors_colour_getSample' },
  INFRARED: { type: 'robSensors_infrared_getSample' },
  GYRO: { type: 'robSensors_gyro_getSample' },
  ENCODER: { type: 'robSensors_encoder_getSample' },
  GESTURE: { type: 'robSensors_gesture_getSample' },
  HTCOLOUR: { type: 'robSensors_htcolour_getSample' },
  IRSEEKER: { type: 'robSensors_irseeker_getSample' },
  KEY: { type: 'robSensors_key_getSample', modeless: true },
  // The bumpers of the Calli:bot are keys.
  KEYC: { type: 'robSensors_key_getSample', modeless: true },
  TIMER: { type: 'robSensors_timer_getSample', modeless: true },
  LIGHT: { type: 'robSensors_light_getSample', modeless: true },
  COMPASS: { type: 'robSensors_compass_getSample', modeless: true },
  SOUND: { type: 'robSensors_sound_getSample', modeless: true },
  TEMPERATURE: { type: 'robSensors_temperature_getSample', modeless: true },
  // The parts wired to an Arduino board; its programs read pins as `OUT` sensors.
  OUT: { type: 'robSensors_pin_getSample' },
  HUMIDITY: { type: 'robSensors_humidity_getSample' },
  MOISTURE: { type: 'robSensors_moisture_getSample', modeless: true },
  DROP: { type: 'robSensors_drop_getSample', modeless: true },
  MOTION: { type: 'robSensors_motion_getSample', modeless: true },
  PULSE: { type: 'robSensors_pulse_getSample', modeless: true },
  POTENTIOMETER: { type: 'robSensors_potentiometer_getSample', modeless: true },
  RFID: { type: 'robSensors_rfid_getSample' },
};

/**
 * The block of the sensor that a legacy generic sensor block reads, whose `SENSORTYPE` the lab's
 * generic block may not offer; sensors without their own block stay generic.
 */
function specificSensorBlock(legacy: BlocklyBlockState): BlocklyBlockState {
  const { SENSORTYPE: sensorType, ...fields } = legacy.fields ?? {};
  if (typeof sensorType !== 'string') return legacy;
  const [sensor, ...mode] = sensorType.split('_');
  const target = own(SENSOR_BLOCKS, sensor);
  if (!target || mode.length === 0) return legacy;
  const encoderRotation = sensor === 'ENCODER' && mode.join('_') === 'ROTATION';
  return {
    ...legacy,
    type: target.type,
    fields: {
      ...fields,
      ...(target.modeless ? {} : { MODE: encoderRotation ? 'ROTATIONS' : mode.join('_') }),
    },
  };
}

/**
 * The block that turns a single-colour LED on or off, as the legacy block's `MODE` says. Turning
 * it on gets the colour input of the lab's block, which such an LED ignores.
 */
function ledOnOrOffBlock(legacy: BlocklyBlockState): BlocklyBlockState {
  const { MODE: mode, ...fields } = legacy.fields ?? {};
  if (mode === 'OFF') return { ...legacy, type: 'robActions_led_off', fields };
  return {
    ...legacy,
    type: 'robActions_led_on',
    fields,
    inputs: {
      ...legacy.inputs,
      COLOR: {
        shadow: {
          id: `${legacy.id}_colour`,
          type: 'robColour_picker',
          fields: { COLOUR: '#ff0000' },
        },
      },
    },
  };
}

/** How a legacy block becomes a block of the lab: its type, and renamed fields, values and inputs. */
interface LegacyBlockRename {
  type: string;
  /** New names of fields, by their legacy name. */
  fields?: Readonly<Record<string, string>>;
  /** New values of fields (by their new name), by the legacy value. */
  values?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** New names of inputs, by their legacy name. */
  inputs?: Readonly<Record<string, string>>;
  /** Fields the lab's block has that the legacy one leaves implicit. */
  addFields?: Readonly<Record<string, string>>;
}

const FORWARD: Readonly<Record<string, string>> = { FORWARD: 'FOREWARD' };
/** Legacy stop controls as the lab's stop modes. */
const STOP_CONTROL = {
  fields: { CONTROL: 'MODE' },
  values: { MODE: { BRAKE: 'NONFLOAT', COAST: 'FLOAT' } },
};

/** The built-in RGB LEDs of the Calliope mini, which the configuration calls `_R`. */
const CALLIOPE_LED_ON: LegacyBlockRename = {
  type: 'robActions_led_on',
  inputs: { COLOUR: 'COLOR' },
  addFields: { ACTORPORT: '_R' },
};
const CALLIOPE_LED_OFF: LegacyBlockRename = {
  type: 'robActions_led_off',
  addFields: { ACTORPORT: '_R' },
};

/** The mBot's RGB LEDs, by the legacy ports of the left and the right one. */
const MBOT_LEDS = { ACTORPORT: { '1': 'RGB_R', '2': 'RGB_L' } };

/** The SPIKE blocks of the legacy lab, which have their own names for the common blocks. */
// Keyed by string, since it is looked up with block types from legacy XML.
const LEGACY_BLOCKS: Partial<Record<string, LegacyBlockRename>> = {
  actions_motorDiff_on: { type: 'robActions_motorDiff_on', values: { DIRECTION: FORWARD } },
  actions_motorDiff_on_for: { type: 'robActions_motorDiff_on_for', values: { DIRECTION: FORWARD } },
  actions_motorDiff_turn: { type: 'robActions_motorDiff_turn' },
  actions_motorDiff_turn_for: {
    type: 'robActions_motorDiff_turn_for',
    inputs: { DEGREES: 'DEGREE' },
  },
  actions_motorDiff_curve: { type: 'robActions_motorDiff_curve', values: { DIRECTION: FORWARD } },
  actions_motorDiff_curve_for: {
    type: 'robActions_motorDiff_curve_for',
    values: { DIRECTION: FORWARD },
  },
  actions_motorDiff_stop: { type: 'robActions_motorDiff_stop', ...STOP_CONTROL },
  actions_motor_on: { type: 'robActions_motor_on', fields: { ACTORPORT: 'MOTORPORT' } },
  actions_motor_on_for: {
    type: 'robActions_motor_on_for',
    fields: { ACTORPORT: 'MOTORPORT', UNIT: 'MOTORROTATION' },
    values: { MOTORROTATION: { DEGREES: 'DEGREE' } },
  },
  actions_motor_stop: {
    type: 'robActions_motor_stop',
    fields: { ACTORPORT: 'MOTORPORT', ...STOP_CONTROL.fields },
    values: STOP_CONTROL.values,
  },
  actions_display_text: { type: 'robActions_display_text', inputs: { TEXT: 'OUT' } },
  actions_display_image: { type: 'robActions_display_picture_new' },
  actions_display_clear: { type: 'robActions_display_clear' },
  // The hub light, which the SPIKE configuration calls `_R`.
  actions_rgbLed_hidden_on: {
    type: 'robActions_led_on',
    inputs: { COLOUR: 'COLOR' },
    addFields: { ACTORPORT: '_R' },
  },
  actions_rgbLed_hidden_off: { type: 'robActions_led_off', addFields: { ACTORPORT: '_R' } },
  actions_play_tone: { type: 'robActions_play_tone', inputs: { FREQUENCY: 'FREQUENCE' } },
  actions_play_note: { type: 'robActions_play_note', fields: { FREQUENCY: 'FREQUENCE' } },
  actions_play_setVolume: { type: 'robActions_play_setVolume' },
  actions_play_getVolume: { type: 'robActions_play_getVolume' },
  mbedActions_play_setVolume: { type: 'robActions_play_setVolume' },
  mbedActions_play_getVolume: { type: 'robActions_play_getVolume' },
  // The melodies of the mbed boards and the files of the TXT 4.0.
  actions_play_file: { type: 'robActions_play_file' },
  actions_play_file_port: { type: 'robActions_play_file' },
  actions_play_file_txt4: { type: 'robActions_play_file' },
  actions_play_expression: { type: 'robActions_play_expression' },
  actions_sound_toggle: { type: 'robActions_sound_toggle' },
  image_get_image: { type: 'mbedImage_get_image' },
  image_image: { type: 'mbedImage_image' },
  colour_picker_spike: { type: 'robColour_picker' },
  // Debug output is printed, as on the serial line.
  robActions_debug: { type: 'robActions_serial_print' },
  // The RGB LED of the Calliope mini, and the three of the V3, which keep their `SLOT`.
  actions_rgbLed_hidden_on_calliope: CALLIOPE_LED_ON,
  actions_rgbLed_hidden_off_calliope: CALLIOPE_LED_OFF,
  actions_rgbLeds_hidden_on_calliopev3: CALLIOPE_LED_ON,
  actions_rgbLeds_hidden_off_calliopev3: CALLIOPE_LED_OFF,
  mbedSensors_timer_reset: { type: 'robSensors_timer_reset', addFields: { SENSORPORT: '1' } },
  mbedSensors_getRssi: { type: 'robSensors_rssi_getSample' },
  robActions_NNstep: { type: 'robActions_nnstep' },
  // The micro:bit and Calliope blocks, which have the fields of the common blocks.
  mbedActions_display_text: { type: 'robActions_display_text' },
  mbedActions_display_image: { type: 'robActions_display_picture_new' },
  mbedActions_display_clear: { type: 'robActions_display_clear' },
  mbedActions_motor_on: { type: 'robActions_motor_on' },
  mbedActions_motor_stop: { type: 'robActions_motor_stop' },
  mbedActions_play_tone: { type: 'robActions_play_tone' },
  mbedActions_play_note: { type: 'robActions_play_note' },
  mbedActions_write_to_pin: { type: 'robActions_write_pin' },
  mbedActions_servo_set: {
    type: 'robActions_servo_on_for_ardu',
    fields: { PIN_PORT: 'MOTORPORT' },
    inputs: { VALUE: 'POWER' },
  },
  // The mBot blocks, whose LED matrix the configuration has at most once.
  actions_rgbLed_on_mbot: {
    type: 'robActions_led_on',
    inputs: { COLOUR: 'COLOR' },
    values: MBOT_LEDS,
  },
  actions_rgbLed_off_mbot: { type: 'robActions_led_off', values: MBOT_LEDS },
  mBotActions_display_text: { type: 'robActions_display_text' },
  mBotActions_display_image: { type: 'robActions_display_picture_new' },
  mBotActions_display_clear: { type: 'robActions_display_clear' },
  mBotActions_display_setBrightness: { type: 'mbedActions_display_setBrightness' },
  mBotImage_image: { type: 'mbedImage_image' },
  mBotImage_shift: { type: 'mbedImage_shift' },
  mBotImage_invert: { type: 'mbedImage_invert' },
  // The LEDs of the Calli:bot, which are LEDs and RGB LEDs of the configuration.
  actions_rgbLed_on: { type: 'robActions_led_on', inputs: { COLOUR: 'COLOR' } },
  actions_rgbLed_off: { type: 'robActions_led_off' },
  // The RGB LEDs of BOB3 and ROB3RTA, which the configuration calls `EYE_1` and `EYE_2`.
  actions_rgbLed_on_nibo: { type: 'robActions_led_on', inputs: { COLOUR: 'COLOR' } },
  actions_rgbLed_off_nibo: { type: 'robActions_led_off' },
  mbedColour_picker: { type: 'robColour_picker' },
  mbedColour_rgb: { type: 'robColour_rgb' },
  // The Arduino blocks. The start block's loop runs in the lab's main program, after the
  // declarations.
  robControls_start_ardu: { type: 'robControls_start' },
  robControls_loopForever_ardu: { type: 'robControls_loopForever' },
  robActions_motor_on_for_ardu: { type: 'robActions_servo_on_for_ardu' },
  robActions_display_text_i2c: { type: 'robActions_display_text' },
  robActions_display_text_oledssd1306i2c: { type: 'robActions_display_text' },
  robActions_display_clear_i2c: { type: 'robActions_display_clear' },
  robActions_display_clear_oledssd1306i2c: { type: 'robActions_display_clear' },
  robActions_write_pin: {
    type: 'robActions_write_pin',
    fields: { MODE: 'VALUETYPE', ACTORPORT: 'PIN' },
  },
  // The legacy relay block labels its states the wrong way round: `OFF` reads "on".
  robActions_set_relay: {
    type: 'robActions_set_relay',
    values: { RELAYSTATE: { OFF: 'ON', ON: 'OFF' } },
  },
  robSensors_out_getSample: { type: 'robSensors_pin_getSample' },
  naoColour_rgb: { type: 'robColour_rgb' },
  // Legacy encoders count `ROTATION`s.
  robSensors_encoder_getSample: {
    type: 'robSensors_encoder_getSample',
    values: { MODE: { ROTATION: 'ROTATIONS' } },
  },
};

/** `legacy` renamed as `rename` says. */
function renameLegacyBlock(
  legacy: BlocklyBlockState,
  rename: LegacyBlockRename,
): BlocklyBlockState {
  const fields: Record<string, unknown> = { ...rename.addFields };
  for (const [name, value] of Object.entries(legacy.fields ?? {})) {
    const newName = own(rename.fields, name) ?? name;
    if (!isSafeObjectKey(newName)) continue;
    const newValue =
      typeof value === 'string' ? own(own(rename.values, newName), value) : undefined;
    fields[newName] = newValue ?? value;
  }
  const inputs: NonNullable<BlocklyBlockState['inputs']> = {};
  for (const [name, input] of Object.entries(legacy.inputs ?? {})) {
    const mapped = own(rename.inputs, name) ?? name;
    if (isSafeObjectKey(mapped)) inputs[mapped] = input;
  }
  return {
    ...legacy,
    type: rename.type,
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
  };
}

/** Blocks that name their variable in a `VAR` field, where legacy ones have a getter input. */
type VariableFieldBlock = 'math_change' | 'robText_append';

/** Legacy blocks with a variable getter in their `VAR` input, and the type naming it instead. */
// Keyed by string, since it is looked up with block types from legacy XML.
const VARIABLE_INPUT_BLOCKS: Partial<Record<string, VariableFieldBlock>> = {
  robMath_change: 'math_change',
  robText_append: 'robText_append',
};

/** `legacy` as a block of `type`, which names the variable of its `VAR` input in a field. */
function withVariableField(legacy: BlocklyBlockState, type: VariableFieldBlock): BlocklyBlockState {
  const { VAR: variable, ...inputs } = legacy.inputs ?? {};
  const getter = variable?.block?.type === 'variables_get' ? variable.block : undefined;
  const name: unknown = getter?.fields?.VAR;
  return {
    ...legacy,
    type,
    ...(name !== undefined ? { fields: { ...legacy.fields, VAR: name } } : {}),
    inputs,
  };
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

/** A legacy weight or bias, kept as the user typed it, e.g. `-1,5` or `/3`; 0 if malformed. */
function legacyNnNumber(value: unknown): number {
  return typeof value === 'number' ? value : (parseNnNumber(String(value)) ?? 0);
}

/** Converts the network JSON that the legacy start block keeps in `<data>`. */
function parseNeuralNetworkData(rawJson: string | undefined): NeuralNetwork | undefined {
  if (!rawJson) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined;
  const nn = parsed as Record<string, unknown>;
  const inputs = asArray(nn['inputs']).slice(0, NN_MAX_LAYER_SIZE).map(String);
  const outputs = asArray(nn['outputs']).slice(0, NN_MAX_LAYER_SIZE).map(String);
  const shape = asArray(nn['networkShape'])
    .slice(0, NN_MAX_HIDDEN_LAYERS)
    .map((n) => clampCount(n, NN_MAX_LAYER_SIZE));
  const storedHidden = asArray(nn['hiddenNeurons'])
    .slice(0, NN_MAX_HIDDEN_LAYERS)
    .map((layer) => asArray(layer).slice(0, NN_MAX_LAYER_SIZE).map(String));
  // Networks saved before hidden neurons had names use the editor's default names.
  const hiddenNeurons =
    storedHidden.length === shape.length
      ? storedHidden
      : shape.map((size, l) => Array.from({ length: size }, (_, j) => `h${l + 1}n${j + 1}`));
  const connections = hiddenNeurons.length + 1;
  const activation = NnActivationSchema.safeParse(nn['activationKey']);
  const precision = Number(nn['precision'] ?? NaN);
  return {
    inputs,
    hiddenNeurons,
    outputs,
    // Legacy weights end with an empty layer for the outputs, and legacy biases start with one
    // for the inputs.
    weights: asArray(nn['weights'])
      .slice(0, connections)
      .map((layer) =>
        asArray(layer)
          .slice(0, NN_MAX_LAYER_SIZE)
          .map((node) => asArray(node).slice(0, NN_MAX_LAYER_SIZE).map(legacyNnNumber)),
      ),
    biases: asArray(nn['biases'])
      .slice(1, connections + 1)
      .map((layer) => asArray(layer).slice(0, NN_MAX_LAYER_SIZE).map(legacyNnNumber)),
    activation: activation.success ? activation.data : 'linear',
    learningRate: Number(nn['learningRate'] ?? 0.03) || 0.03,
    ...(Number.isInteger(precision) && precision >= 0 && precision <= 6 ? { precision } : {}),
  };
}

/** New values of fields, by legacy value, field name and block type. */
// Keyed by string, since it is looked up with block types and values from legacy XML.
type LegacyFieldValues = Partial<
  Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>
>;

/** Drive directions that the legacy blocks for a distance save as `BACKWARDS`. */
const BACKWARDS = { DIRECTION: { BACKWARDS: 'BACKWARD' } };

/** Field values of the legacy programs of every robot that the lab's blocks name otherwise. */
const LEGACY_PROGRAM_VALUES: LegacyFieldValues = {
  robActions_motorDiff_on_for: BACKWARDS,
  robActions_motorDiff_curve_for: BACKWARDS,
};

/** The mBot's motor ports M1 and M2, which legacy programs call 1 and 2. */
const MBOT_MOTORS = { '1': 'M1', '2': 'M2' };

/** Ports that a robot's legacy programs name otherwise than its configuration does. */
const LEGACY_PROGRAM_PORTS: Partial<Record<RobotId, LegacyFieldValues>> = {
  // The mBot's built-in light sensor, which legacy programs read on port 6, and its motors.
  mbot: {
    robSensors_light_getSample: { SENSORPORT: { '6': 'INTERNAL' } },
    robActions_motor_on: { MOTORPORT: MBOT_MOTORS },
    robActions_motor_on_for: { MOTORPORT: MBOT_MOTORS },
    robActions_motor_stop: { MOTORPORT: MBOT_MOTORS },
  },
};

/**
 * A robot's touch pad blocks as touch sensor blocks of its configuration, which names each pad by
 * `port`, from the legacy port and slot.
 */
function touchPadBlocks(
  port: (legacyPort: string, slot: string) => string,
): (block: BlocklyBlockState) => BlocklyBlockState {
  return (block) => {
    const {
      SENSORTYPE: sensorType,
      SENSORPORT: legacyPort,
      SLOT: slot,
      ...fields
    } = block.fields ?? {};
    const pinTouch =
      block.type === 'robSensors_pintouch_getSample' ||
      (block.type === 'robSensors_getSample' && sensorType === 'PINTOUCH_PRESSED');
    if (!pinTouch || typeof legacyPort !== 'string' || typeof slot !== 'string') return block;
    return {
      ...block,
      type: 'robSensors_touch_getSample',
      fields: { ...fields, MODE: 'PRESSED', SENSORPORT: port(legacyPort, slot) },
    };
  };
}

/** The zones of a BOB3 arm by their legacy slot; slot 0 is anywhere on the arm. */
const BOB3_ARM_ZONES: Record<string, string> = { '1': '_TOP', '2': '_MIDDLE', '3': '_BOTTOM' };

/** Legacy blocks that become other blocks only in the programs of one robot. */
const LEGACY_ROBOT_BLOCKS: Partial<
  Record<RobotId, (block: BlocklyBlockState) => BlocklyBlockState>
> = {
  // The ROB3RTA's pads by their part and number, e.g. `EAR_2` and `WHEEL_A`.
  rob3rta: touchPadBlocks((part, slot) => `${part}_${slot}`),
  // The BOB3's arms 1 and 2, e.g. `ARM_1` and `ARM_2_TOP`.
  bob3: touchPadBlocks((arm, slot) => `ARM_${arm}${own(BOB3_ARM_ZONES, slot) ?? ''}`),
};

/** `block` and the blocks it holds, each changed by `fn`, iterating `.next` chains without recursion. */
function mapBlockTree(
  first: BlocklyBlockState,
  fn: (block: BlocklyBlockState) => BlocklyBlockState,
  depth = 0,
): BlocklyBlockState {
  if (depth > MAX_TREE_DEPTH) return first;
  const chain: BlocklyBlockState[] = [];
  for (let current: BlocklyBlockState | undefined = first; current; current = current.next?.block) {
    const changed = fn(current);
    const inputs = changed.inputs
      ? Object.fromEntries(
          Object.entries(changed.inputs).map(([name, input]) => [
            name,
            {
              ...input,
              ...(input.block ? { block: mapBlockTree(input.block, fn, depth + 1) } : {}),
              ...(input.shadow ? { shadow: mapBlockTree(input.shadow, fn, depth + 1) } : {}),
            },
          ]),
        )
      : undefined;
    const { next: _next, ...withoutNext } = changed;
    chain.push({
      ...withoutNext,
      ...(inputs ? { inputs } : {}),
    });
  }
  for (let i = chain.length - 2; i >= 0; i--) {
    chain[i] = { ...chain[i], next: { block: chain[i + 1] } };
  }
  return chain[0];
}

/** `block` and the blocks it holds, with their fields' legacy values replaced. */
function withFieldValues(block: BlocklyBlockState, values: LegacyFieldValues): BlocklyBlockState {
  return mapBlockTree(block, (current) => {
    const byField = own(values, current.type);
    if (!byField) return current;
    const fields = Object.fromEntries(
      Object.entries(current.fields ?? {}).map(([name, value]) => [
        name,
        (typeof value === 'string' ? own(own(byField, name), value) : undefined) ?? value,
      ]),
    );
    return { ...current, fields };
  });
}

/** A converted legacy program: its workspace and the network its start block defined. */
interface ConvertedProgram {
  programWorkspace: BlocklyWorkspaceState;
  neuralNetwork?: NeuralNetwork;
}

/** Converts a legacy program `<block_set>` into a Blockly workspace state. */
function convertProgramBlockSetXml(blockSetEl: SimpleXmlElement): ConvertedProgram {
  const topBlocks: BlocklyBlockState[] = [];
  let neuralNetwork: NeuralNetwork | undefined;

  for (const instanceEl of findChildren(blockSetEl, 'instance')) {
    const x = instanceEl.attrs.x !== undefined ? Number(instanceEl.attrs.x) : undefined;
    const y = instanceEl.attrs.y !== undefined ? Number(instanceEl.attrs.y) : undefined;
    const chainBlocks = instanceEl.children.filter((c) => c.tag === 'block');
    const firstBlock = convertXmlBlockChainToBlocklyState(chainBlocks, x, y);
    if (firstBlock) {
      // The network moves out of the start block into the program.
      const { data, ...block } = firstBlock;
      neuralNetwork ??= parseNeuralNetworkData(data);
      topBlocks.push(block);
    }
  }

  const robot = blockSetEl.attrs.robottype;
  const values = {
    ...LEGACY_PROGRAM_VALUES,
    ...(isRobotId(robot) ? LEGACY_PROGRAM_PORTS[robot] : undefined),
  };
  const robotBlocks = isRobotId(robot) ? LEGACY_ROBOT_BLOCKS[robot] : undefined;
  const programWorkspace: BlocklyWorkspaceState = {
    blocks: {
      languageVersion: 0,
      blocks: topBlocks.map((block) => {
        const converted = robotBlocks ? mapBlockTree(block, robotBlocks) : block;
        return withFieldValues(converted, values);
      }),
    },
    edulabMeta: {
      robot,
      xmlVersion: blockSetEl.attrs.xmlversion ?? '3.1',
      description: blockSetEl.attrs.description ?? '',
      tags: blockSetEl.attrs.tags ?? '',
    },
  };
  return neuralNetwork ? { programWorkspace, neuralNetwork } : { programWorkspace };
}

/** Types of the blocks of the neural network extension. */
const NN_BLOCK_TYPES: ReadonlySet<string> = new Set(NN_BLOCKS.map((block) => block.type));

/** The network the legacy server added to every program without one. */
const LEGACY_DEFAULT_NETWORK = {
  inputs: ['n1'],
  hiddenNeurons: [],
  outputs: ['n2'],
  weights: [[[1]]],
  biases: [[0]],
};

/**
 * Whether a legacy program uses a neural network: it has NN blocks, or a network other than the
 * one the legacy server added to every program.
 */
function usesNeuralNetwork(converted: ConvertedProgram): boolean {
  let hasBlocks = false;
  mapBlocks({ ...converted.programWorkspace }, (block) => {
    if (typeof block['type'] === 'string' && NN_BLOCK_TYPES.has(block['type'])) hasBlocks = true;
    return block;
  });
  const nn = converted.neuralNetwork;
  if (hasBlocks || !nn) return hasBlocks;
  const { inputs, hiddenNeurons, outputs, weights, biases } = nn;
  return (
    JSON.stringify({ inputs, hiddenNeurons, outputs, weights, biases }) !==
    JSON.stringify(LEGACY_DEFAULT_NETWORK)
  );
}

/** Imported programs may name retired robots, which fall back to the given robot. */
function importedRobotId(robot: string | undefined, fallback: RobotId): RobotId {
  return isRobotId(robot) ? robot : fallback;
}

/** The hardware catalogue of a robot, also of robots the deployment hides. */
function hardwareOf(robot: RobotId): HardwareCatalogue | undefined {
  return ALL_ROBOT_PLATFORMS.find((manifest) => manifest.id === robot)?.hardware;
}

/** The `MOTOR_TYPE` of the legacy EV3 motor blocks and of other power consumers. */
const LEGACY_MOTOR_TYPES: Readonly<Record<string, 'LARGE' | 'MEDIUM' | 'OTHER'>> = {
  robBrick_motor_big: 'LARGE',
  robBrick_motor_middle: 'MEDIUM',
  robBrick_actor: 'OTHER',
};

/** Connections of legacy configuration blocks that have no field for them, by block type. */
// Keyed by string, since it is looked up with block types from legacy XML.
const LEGACY_IMPLIED_CONNECTIONS: Partial<Record<string, ConfigComponentInstance['connections']>> =
  {
    // The Calli:bot has a single ultrasonic sensor.
    robConf_ultrasonicc: { PORT: 'U' },
  };

/** The component type of a legacy configuration block. */
function legacyTypeDef(
  hardware: HardwareCatalogue | undefined,
  blockType: string,
): ComponentTypeDef | undefined {
  return hardware?.componentTypes.find((def) => def.legacyBlockTypes?.includes(blockType));
}

/** The connector ID of a legacy value: a fitting connector with that ID or legacy name. */
function legacyConnectorId(
  hardware: HardwareCatalogue,
  slot: ConnectionSlot,
  value: string,
): string {
  const fitting = slot.references
    ? hardware.connectors
    : hardware.connectors.filter((connector) => connectorFits(slot, connector));
  return (
    fitting.find((connector) => connector.id === value)?.id ??
    fitting.find((connector) => connector.legacyIds?.includes(value))?.id ??
    value
  );
}

/** Converts a legacy configuration `<block_set>` (`robConf_*` or `robBrick_*` blocks). */
function convertConfigBlockSetXml(
  blockSetEl: SimpleXmlElement,
  fallbackRobot: RobotId = DEFAULT_ROBOT_ID,
): ConfigurationModel {
  const robot = importedRobotId(blockSetEl.attrs.robottype, fallbackRobot);
  const hardware = hardwareOf(robot);
  const components: Record<string, ConfigComponentInstance> = {};
  let wheelDiameterCm: number | undefined;
  let trackWidthCm: number | undefined;

  for (const instanceEl of findChildren(blockSetEl, 'instance')) {
    const x = Number(instanceEl.attrs.x ?? 0);
    const y = Number(instanceEl.attrs.y ?? 0);

    for (const blockEl of findChildren(instanceEl, 'block')) {
      const bType = blockEl.attrs.type || '';
      const bId = blockEl.attrs.id || `conf_${fallbackBlockCounter++}`;
      const isBuiltin = blockEl.attrs.deletable === 'false';

      if (bType === 'robConf_robot') {
        continue;
      }

      // Case 1: Port-based Brick block (e.g., `robBrick_EV3-Brick`, `robBrick_mBot-Brick`)
      if (bType.startsWith('robBrick_')) {
        for (const f of findChildren(blockEl, 'field')) {
          if (f.attrs.name === 'WHEEL_DIAMETER') {
            wheelDiameterCm = Number(f.text) || undefined;
          } else if (f.attrs.name === 'TRACK_WIDTH') {
            trackWidthCm = Number(f.text) || undefined;
          }
        }
        for (const valEl of findChildren(blockEl, 'value')) {
          const portRaw = valEl.attrs.name || '';
          const connector = hardware?.connectors.find((c) => c.legacyIds?.includes(portRaw));
          const normalizedPort = connector?.id ?? portRaw;

          const subBlock = findChild(valEl, 'block');
          if (!subBlock) continue;

          const def = legacyTypeDef(hardware, subBlock.attrs.type || '');
          const normalizedType =
            def?.type ?? (subBlock.attrs.type || '').replace(/^robBrick_/, '').toUpperCase();
          const slotKey = def?.slots.find((slot) => !slot.references)?.key ?? 'PORT';

          // Settings the block lacks, e.g. the drive side of a medium motor, get their default.
          const props: Record<string, string | number | boolean> = def
            ? defaultProperties(def)
            : {};
          for (const f of findChildren(subBlock, 'field')) {
            if (f.attrs.name && isSafeObjectKey(f.attrs.name)) {
              props[f.attrs.name] = f.text;
            }
          }
          // Both EV3 motor sizes are `MOTOR` components; the code needs to know which it is.
          const motorType = own(LEGACY_MOTOR_TYPES, subBlock.attrs.type || '');
          if (motorType) props.MOTOR_TYPE = motorType;

          if (!isSafeObjectKey(normalizedPort)) continue;
          components[normalizedPort] = {
            id: subBlock.attrs.id || `port_${normalizedPort}`,
            name: normalizedPort,
            componentType: normalizedType,
            isBuiltin: false,
            connections: { [slotKey]: normalizedPort },
            properties: props,
          };
        }
        continue;
      }

      // Case 2: `robConf_*` block (including composite `robConf_callibot2`)
      const position = { x, y };
      extractRobConfComponent(
        blockEl,
        bId,
        bType,
        isBuiltin,
        position,
        components,
        hardware,
        (wd, tw) => {
          if (wd !== undefined) wheelDiameterCm = wd;
          if (tw !== undefined) trackWidthCm = tw;
        },
      );
    }
  }

  addBuiltinComponents(robot, components);
  return {
    robot,
    wheelDiameterCm,
    trackWidthCm,
    components,
  };
}

/** The connectors of a component, in a comparable form. */
function connectorKey(component: ConfigComponentInstance): string {
  return Object.values(component.connections).sort().join(',');
}

/**
 * Adds the built-in components of the robot's standard preset that a legacy configuration leaves
 * out, e.g. the buzzer, unless it has one of the same type on the same connectors.
 */
function addBuiltinComponents(
  robot: RobotId,
  components: Record<string, ConfigComponentInstance>,
): void {
  const manifest = ALL_ROBOT_PLATFORMS.find((m) => m.id === robot);
  const preset =
    manifest?.presetConfigurations.find((p) => p.isDefault) ?? manifest?.presetConfigurations[0];
  const legacy = Object.values(components);
  const names = new Set(legacy.map((c) => c.name));
  for (const [key, builtin] of Object.entries(preset?.configuration.components ?? {})) {
    if (!builtin.isBuiltin || key in components || names.has(builtin.name)) continue;
    // A legacy configuration that has a built-in of a type has all of them on those connectors.
    const connectors = connectorKey(builtin);
    const present = legacy.some(
      (c) => c.componentType === builtin.componentType && connectorKey(c) === connectors,
    );
    if (!present) components[key] = structuredClone(builtin);
  }
}

function extractRobConfComponent(
  blockEl: SimpleXmlElement,
  bId: string,
  bType: string,
  isBuiltin: boolean,
  position: { x: number; y: number },
  components: Record<string, ConfigComponentInstance>,
  hardware: HardwareCatalogue | undefined,
  onDriveGeometry: (wheelDiam?: number, trackW?: number) => void,
): void {
  const def = legacyTypeDef(hardware, bType);
  // Unknown types are kept, and the validator reports them.
  const componentType = def?.type ?? bType.replace(/^(robConf_|mbedConf_)/, '').toUpperCase();

  let name = bId;
  const connections: ConfigComponentInstance['connections'] = {};
  const properties: Record<string, string | number | boolean> = def ? defaultProperties(def) : {};

  for (const f of findChildren(blockEl, 'field')) {
    const fName = f.attrs.name;
    if (!fName || !isSafeObjectKey(fName)) continue;
    if (fName === 'NAME') {
      name = f.text.trim() || bId;
    } else if (fName === 'BRICK_WHEEL_DIAMETER' || fName === 'BRICK_TRACK_WIDTH') {
      // The SPIKE drive's dimensions are the robot's; the properties keep their legacy text.
      const value = Number(f.text);
      if (Number.isFinite(value)) {
        if (fName === 'BRICK_WHEEL_DIAMETER') onDriveGeometry(value, undefined);
        else onDriveGeometry(undefined, value);
      }
      properties[fName] = f.text.trim();
    } else if (fName === 'WHEEL_DIAMETER') {
      const wd = Number(f.text);
      if (Number.isFinite(wd)) onDriveGeometry(wd, undefined);
      properties[fName] = wd;
    } else if (fName === 'TRACK_WIDTH') {
      const tw = Number(f.text);
      if (Number.isFinite(tw)) onDriveGeometry(undefined, tw);
      properties[fName] = tw;
    } else {
      // Every field that is no connection of the type, or of an unknown type, is a property.
      const slot = def?.slots.find((sl) => sl.key === fName || sl.legacyKeys?.includes(fName));
      if (slot && hardware)
        connections[slot.key] = legacyConnectorId(hardware, slot, f.text.trim());
      else properties[fName] = f.text.trim();
    }
  }

  Object.assign(connections, own(LEGACY_IMPLIED_CONNECTIONS, bType));
  // Connections fixed by the hardware take their connector, whatever the legacy XML says.
  for (const slot of def?.slots ?? []) {
    if (slot.hidden && slot.default !== undefined) connections[slot.key] = slot.default;
  }

  if (isSafeObjectKey(name)) {
    components[name] = {
      id: bId,
      name,
      componentType,
      isBuiltin,
      connections,
      properties,
      position,
    };
  }

  // Handle nested `<statement name="BUS">` children (e.g., inside `robConf_callibot2`)
  for (const stmtEl of findChildren(blockEl, 'statement')) {
    for (const childBlock of findChildren(stmtEl, 'block')) {
      let curr: SimpleXmlElement | undefined = childBlock;
      while (curr) {
        extractRobConfComponent(
          curr,
          curr.attrs.id || `bus_${fallbackBlockCounter++}`,
          curr.attrs.type || '',
          false,
          position,
          components,
          hardware,
          onDriveGeometry,
        );
        // Blocks chained below it are in its `<next>`.
        const next = findChild(curr, 'next');
        curr = next ? findChild(next, 'block') : undefined;
      }
    }
  }
}

export interface MigratedLegacyProject {
  programWorkspace: BlocklyWorkspaceState;
  configuration: ConfigurationModel;
  neuralNetwork?: NeuralNetwork;
  /** Whether the program needs the neural network extension. */
  usesNeuralNetwork: boolean;
}

/** Migrates a legacy `<export>` (program and configuration) or a single `<block_set>`. */
export function migrateLegacyXml(
  xmlSource: string,
  fallbackRobot: RobotId = DEFAULT_ROBOT_ID,
): MigratedLegacyProject {
  // IDs for blocks without one count from 1 in each migration.
  fallbackBlockCounter = 1;
  const root = parseSimpleXml(xmlSource);

  if (root.tag === 'export') {
    const progEl = findChild(root, 'program');
    const confEl = findChild(root, 'config');
    const progBlockSet = progEl ? findChild(progEl, 'block_set') : undefined;
    const confBlockSet = confEl ? findChild(confEl, 'block_set') : undefined;

    const program: ConvertedProgram = progBlockSet
      ? convertProgramBlockSetXml(progBlockSet)
      : { programWorkspace: { blocks: { languageVersion: 0, blocks: [] } } };
    const configuration = confBlockSet
      ? convertConfigBlockSetXml(
          confBlockSet,
          importedRobotId(program.programWorkspace.edulabMeta?.robot, fallbackRobot),
        )
      : { robot: fallbackRobot, components: {} };

    return { ...program, configuration, usesNeuralNetwork: usesNeuralNetwork(program) };
  }

  if (root.tag === 'block_set') {
    // Determine if this `<block_set>` is a configuration or a program
    const firstInstance = findChild(root, 'instance');
    const firstBlock = firstInstance ? findChild(firstInstance, 'block') : undefined;
    const firstType = firstBlock?.attrs.type ?? '';

    if (firstType.startsWith('robConf_') || firstType.startsWith('robBrick_')) {
      return {
        programWorkspace: { blocks: { languageVersion: 0, blocks: [] } },
        configuration: convertConfigBlockSetXml(root, fallbackRobot),
        usesNeuralNetwork: false,
      };
    }

    const program = convertProgramBlockSetXml(root);
    return {
      ...program,
      configuration: {
        robot: importedRobotId(root.attrs.robottype, fallbackRobot),
        components: {},
      },
      usesNeuralNetwork: usesNeuralNetwork(program),
    };
  }

  return {
    programWorkspace: { blocks: { languageVersion: 0, blocks: [] } },
    configuration: { robot: fallbackRobot, components: {} },
    usesNeuralNetwork: false,
  };
}
