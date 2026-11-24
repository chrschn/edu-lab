import { z } from 'zod';
import type { CodegenRuntime } from './manifest.js';

/** The system sounds of the EV3 and the tunes of the Edison, by number. */
export const NumberedSoundSchema = z.enum(['0', '1', '2', '3', '4']);
export type NumberedSound = z.infer<typeof NumberedSoundSchema>;

/** The system sounds of the Thymio, by number. */
export const ThymioSoundSchema = z.enum(['0', '1', '2', '3', '4', '5', '6', '7']);
export type ThymioSound = z.infer<typeof ThymioSoundSchema>;

/** The melodies of the MicroPython `music` module. */
export const MelodySchema = z.enum([
  'DADADADUM',
  'ENTERTAINER',
  'PRELUDE',
  'ODE',
  'NYAN',
  'RINGTONE',
  'FUNK',
  'BLUES',
  'BIRTHDAY',
  'WEDDING',
  'FUNERAL',
  'PUNCHLINE',
  'PYTHON',
  'BADDY',
  'CHASE',
  'BA_DING',
  'WAWAWAWAA',
  'JUMP_UP',
  'JUMP_DOWN',
  'POWER_UP',
  'POWER_DOWN',
]);
export type Melody = z.infer<typeof MelodySchema>;

/** The sound expressions of micro:bit V2 and Calliope mini V3. */
export const SoundExpressionSchema = z.enum([
  'GIGGLE',
  'HAPPY',
  'HELLO',
  'MYSTERIOUS',
  'SAD',
  'SLIDE',
  'SOARING',
  'SPRING',
  'TWINKLE',
  'YAWN',
]);
export type SoundExpression = z.infer<typeof SoundExpressionSchema>;

/** The sound files of the TXT 4.0 controller, without `.wav`. */
export const Txt4SoundSchema = z.enum([
  '01_Airplane',
  '02_Alarm',
  '03_Bell',
  '04_Braking',
  '05_Car_horn_long',
  '06_Car_horn_short',
  '07_Crackling_wood',
  '08_Excavator',
  '09_Fantasy_1',
  '10_Fantasy_2',
  '11_Fantasy_3',
  '12_Fantasy_4',
  '13_Farm',
  '14_Fire_department',
  '15_Fire_noises',
  '16_Formula1',
  '17_Helicopter',
  '18_Hydraulic',
  '19_Motor_sound',
  '20_Motor_starting',
  '21_Propeller_airplane',
  '22_Roller_coaster',
  '23_Ships_horn',
  '24_Tractor',
  '25_Truck',
  '26_Augenzwinkern',
  '27_Fahrgeraeusch',
  '28_Kopf_heben',
  '29_Kopf_neigen',
]);
export type Txt4Sound = z.infer<typeof Txt4SoundSchema>;

/** A sound that the "play file" block of some robot plays. */
export type SoundFile = NumberedSound | ThymioSound | Melody | Txt4Sound;

const SOUND_FILES: Partial<Record<CodegenRuntime, readonly SoundFile[]>> = {
  ev3dev: NumberedSoundSchema.options,
  lejos: NumberedSoundSchema.options,
  edison: NumberedSoundSchema.options,
  aseba: ThymioSoundSchema.options,
  'micropython-mbed': MelodySchema.options,
  txt4: Txt4SoundSchema.options,
};

/** The sounds the "play file" block offers on robots with the runtime. */
export function soundFiles(runtime: CodegenRuntime): readonly SoundFile[] {
  return SOUND_FILES[runtime] ?? [];
}
