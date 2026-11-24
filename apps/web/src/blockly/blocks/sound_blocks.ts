import type { MessageKey } from '@edulab/i18n';
import type {
  CodegenRuntime,
  Melody,
  SoundExpression,
  ThymioSound,
  Txt4Sound,
} from '@edulab/protocol';
import { soundFiles, SoundExpressionSchema } from '@edulab/protocol';
import { STANDARD_CATEGORY_COLORS } from '../category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** A dropdown label that refers to a message. */
const label = (key: MessageKey) => `%{BKY_${key}}`;

const MELODY_LABELS: Readonly<Record<Melody | SoundExpression, string>> = {
  DADADADUM: label('SOUND_DADADADUM'),
  ENTERTAINER: label('SOUND_ENTERTAINER'),
  PRELUDE: label('SOUND_PRELUDE'),
  ODE: label('SOUND_ODE'),
  NYAN: label('SOUND_NYAN'),
  RINGTONE: label('SOUND_RINGTONE'),
  FUNK: label('SOUND_FUNK'),
  BLUES: label('SOUND_BLUES'),
  BIRTHDAY: label('SOUND_BIRTHDAY'),
  WEDDING: label('SOUND_WEDDING'),
  FUNERAL: label('SOUND_FUNERAL'),
  PUNCHLINE: label('SOUND_PUNCHLINE'),
  PYTHON: label('SOUND_PYTHON'),
  BADDY: label('SOUND_BADDY'),
  CHASE: label('SOUND_CHASE'),
  BA_DING: label('SOUND_BA_DING'),
  WAWAWAWAA: label('SOUND_WAWAWAWAA'),
  JUMP_UP: label('SOUND_JUMP_UP'),
  JUMP_DOWN: label('SOUND_JUMP_DOWN'),
  POWER_UP: label('SOUND_POWER_UP'),
  POWER_DOWN: label('SOUND_POWER_DOWN'),
  GIGGLE: label('SOUND_GIGGLE'),
  HAPPY: label('SOUND_HAPPY'),
  HELLO: label('SOUND_HELLO'),
  MYSTERIOUS: label('SOUND_MYSTERIOUS'),
  SAD: label('SOUND_SAD'),
  SLIDE: label('SOUND_SLIDE'),
  SOARING: label('SOUND_SOARING'),
  SPRING: label('SOUND_SPRING'),
  TWINKLE: label('SOUND_TWINKLE'),
  YAWN: label('SOUND_YAWN'),
};

const THYMIO_LABELS: Readonly<Record<ThymioSound, string>> = {
  '0': label('SOUND_STARTUP'),
  '1': label('SOUND_SHUTDOWN'),
  '2': label('SOUND_ARROW'),
  '3': label('SOUND_CENTRAL'),
  '4': label('SOUND_SCARY'),
  '5': label('SOUND_COLLISION'),
  '6': label('SOUND_TARGET_FRIENDLY'),
  '7': label('SOUND_TARGET_DETECTED'),
};

const TXT4_LABELS: Readonly<Record<Txt4Sound, string>> = {
  '01_Airplane': label('SOUND_AIRPLANE'),
  '02_Alarm': label('SOUND_ALARM'),
  '03_Bell': label('SOUND_BELL'),
  '04_Braking': label('SOUND_BRAKING'),
  '05_Car_horn_long': label('SOUND_CARHORN_LONG'),
  '06_Car_horn_short': label('SOUND_CARHORN_SHORT'),
  '07_Crackling_wood': label('SOUND_CRACKLING_WOOD'),
  '08_Excavator': label('SOUND_EXCAVATOR'),
  '09_Fantasy_1': `${label('SOUND_FANTASY')} 1`,
  '10_Fantasy_2': `${label('SOUND_FANTASY')} 2`,
  '11_Fantasy_3': `${label('SOUND_FANTASY')} 3`,
  '12_Fantasy_4': `${label('SOUND_FANTASY')} 4`,
  '13_Farm': label('SOUND_FARM'),
  '14_Fire_department': label('SOUND_FIRE_DEPARTMENT'),
  '15_Fire_noises': label('SOUND_FIRE'),
  '16_Formula1': label('SOUND_FORMULAONE'),
  '17_Helicopter': label('SOUND_HELICOPTER'),
  '18_Hydraulic': label('SOUND_HYDRAULIC'),
  '19_Motor_sound': label('SOUND_MOTOR'),
  '20_Motor_starting': label('SOUND_MOTOR_STARTING'),
  '21_Propeller_airplane': label('SOUND_PROPELLER'),
  '22_Roller_coaster': label('SOUND_ROLLER_COASTER'),
  '23_Ships_horn': label('SOUND_HORN_SHIP'),
  '24_Tractor': label('SOUND_TRACTOR'),
  '25_Truck': label('SOUND_TRUCK'),
  '26_Augenzwinkern': label('SOUND_WINK'),
  '27_Fahrgeraeusch': label('SOUND_DRIVING'),
  '28_Kopf_heben': label('SOUND_RAISE_HEAD'),
  '29_Kopf_neigen': label('SOUND_TILT_HEAD'),
};

/** The label of a sound; those of the EV3 and Edison are numbered from 1. */
function soundLabel(runtime: CodegenRuntime, file: string): string {
  const labels: Partial<Record<string, string>> =
    runtime === 'aseba' ? THYMIO_LABELS : { ...MELODY_LABELS, ...TXT4_LABELS };
  return labels[file] ?? String(Number(file) + 1);
}

/** The block that plays one of the sounds of robots with the runtime. */
export function playFileBlock(runtime: CodegenRuntime | undefined): NepoBlockJson {
  const files = runtime ? soundFiles(runtime) : [];
  // Other robots don't offer the block, but keep the ones of a program that uses it.
  const shown = runtime && files.length > 0 ? files : soundFiles('ev3dev');
  return {
    type: 'robActions_play_file',
    message0: '%{BKY_PLAY} %{BKY_PLAY_FILE} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'FILE',
        options: shown.map((file) => [soundLabel(runtime ?? 'ev3dev', file), file]),
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_PLAY_FILE_TOOLTIP}',
  };
}

export const SOUND_BLOCKS: NepoBlockJson[] = [
  {
    type: 'robActions_play_expression',
    message0: '%{BKY_PLAY} %{BKY_PLAY_SOUND} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'FILE',
        options: SoundExpressionSchema.options.map((name) => [MELODY_LABELS[name], name]),
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.ACTION,
    tooltip: '%{BKY_PLAY_EXPRESSION_TOOLTIP}',
  },
];
