/** The sounds that robots play by name, as their runtimes store them. */
import type { Melody, NumberedSound, SoundExpression, ThymioSound } from '@edulab/protocol';
import type { SimTone } from './sounds.js';

/**
 * The melodies of MicroPython's `music` module, from its `modmusictunes.c`: notes with their
 * octave and, after a colon, their duration in ticks. Both hold for the following notes as well.
 */
export const MELODIES: Readonly<Record<Melody, string>> = {
  DADADADUM: 'r4:2 g g g eb:8 r:2 f f f d:8',
  ENTERTAINER: 'd4:1 d# e c5:2 e4:1 c5:2 e4:1 c5:3 c:1 d d# e c d e:2 b4:1 d5:2 c:4',
  PRELUDE: [
    'c4:1 e g c5 e g4 c5 e c4 e g c5 e g4 c5 e c4 d g d5 f g4 d5 f c4 d g d5 f g4 d5 f b3 d4',
    'g d5 f g4 d5 f b3 d4 g d5 f g4 d5 f c4 e g c5 e g4 c5 e c4 e g c5 e g4 c5 e',
  ].join(' '),
  ODE: 'e4 e f g g f e d c c d e e:6 d:2 d:8 e:4 e f g g f e d c c d e d:6 c:2 c:8',
  NYAN: [
    'f#5:2 g# c#:1 d#:2 b4:1 d5:1 c# b4:2 b c#5 d d:1 c# b4:1 c#5:1 d# f# g# d# f# c# d b4',
    'c#5 b4 d#5:2 f# g#:1 d# f# c# d# b4 d5 d# d c# b4 c#5 d:2 b4:1 c#5 d# f# c# d c# b4',
    'c#5:2 b4 c#5 b4 f#:1 g# b:2 f#:1 g# b c#5 d# b4 e5 d# e f# b4:2 b f#:1 g# b f# e5 d# c#',
    'b4 f# d# e f# b:2 f#:1 g# b:2 f#:1 g# b b c#5 d# b4 f# g# f# b:2 b:1 a# b f# g# b e5 d#',
    'e f# b4:2 c#5',
  ].join(' '),
  RINGTONE: 'c4:1 d e:2 g d:1 e f:2 a e:1 f g:2 b c5:4',
  FUNK: 'c2:2 c d# c:1 f:2 c:1 f:2 f# g c c g c:1 f#:2 c:1 f#:2 f d#',
  BLUES: [
    'c2:2 e g a a# a g e c2:2 e g a a# a g e f a c3 d d# d c a2 c2:2 e g a a# a g e g b d3 f',
    'f2 a c3 d# c2:2 e g e g f e d',
  ].join(' '),
  BIRTHDAY:
    'c4:3 c:1 d:4 c:4 f e:8 c:3 c:1 d:4 c:4 g f:8 c:3 c:1 c5:4 a4 f e d a#:3 a#:1 a:4 f g f:8',
  WEDDING: 'c4:4 f:3 f:1 f:8 c:4 g:3 e:1 f:8 c:4 f:3 a:1 c5:4 a4:3 f:1 f:4 e:3 f:1 g:8',
  FUNERAL: 'c3:4 c:3 c:1 c:4 d#:3 d:1 d:3 c:1 c:3 b2:1 c3:4',
  PUNCHLINE: 'c4:3 g3:1 f# g g#:3 g r b c4',
  PYTHON: [
    'd5:1 b4 r b b a# b g5 r d d r b4 c5 r c c r d e:5 c:1 a4 r a a g# a f#5 r e e r c b4 r b',
    'b r c5 d:5 d:1 b4 r b b a# b b5 r g g r d c# r a a r a a:5 g:1 f#:2 a:1 a g# a e:2 a:1 a',
    'g# a d r c# d r c# d:2 r:3',
  ].join(' '),
  BADDY: 'c3:3 r d:2 d# r c r f#:8',
  CHASE: [
    'a4:1 b c5 b4 a:2 r a:1 b c5 b4 a:2 r a:2 e5 d# e f e d# e b4:1 c5 d c b4:2 r b:1 c5 d c',
    'b4:2 r b:2 e5 d# e f e d# e',
  ].join(' '),
  BA_DING: 'b5:1 e6:3',
  WAWAWAWAA: 'e3:3 r:1 d#:3 r:1 d:4 r:1 c#:8',
  JUMP_UP: 'c5:1 d e f g',
  JUMP_DOWN: 'g5:1 f e d c',
  POWER_UP: 'g4:1 c5 e g:2 e:1 g:3',
  POWER_DOWN: 'g5:1 d# c g4:2 b:1 c5:3',
};

/** The sound expressions of micro:bit V2, from CODAL's `SoundExpressions.cpp`. */
export const SOUND_EXPRESSIONS: Readonly<Record<SoundExpression, readonly string[]>> = {
  GIGGLE: [
    '010230988019008440044008881023001601003300240000000000000000000000000000',
    '110232570087411440044008880352005901003300010000000000000000010000000000',
    '310232729021105440288908880091006300000000240700020000000000003000000000',
    '310232729010205440288908880091006300000000240700020000000000003000000000',
    '310232729011405440288908880091006300000000240700020000000000003000000000',
  ],
  HAPPY: [
    '010231992066911440044008880262002800001800020500000000000000010000000000',
    '002322129029508440240408880000000400022400110000000000000000007500000000',
    '000002129029509440240408880145000400022400110000000000000000007500000000',
  ],
  HELLO: [
    '310230673019702440118708881023012800000000240000000000000000000000000000',
    '300001064001602440098108880000012800000100040000000000000000000000000000',
    '310231064029302440098108881023012800000100040000000000000000000000000000',
  ],
  MYSTERIOUS: [
    '400002390033100440240408880477000400022400110400000000000000008000000000',
    '405512845385000440044008880000012803010500160000000000000000085000500015',
  ],
  SAD: [
    '310232226070801440162408881023012800000100240000000000000000000000000000',
    '310231623093602440093908880000012800000100240000000000000000000000000000',
  ],
  SLIDE: [
    '105202325022302440240408881023012801020000110400000000000000010000000000',
    '010232520091002440044008881023012801022400110400000000000000010000000000',
  ],
  SOARING: [
    '210234009530905440599908881023002202000400020250000000000000020000000000',
    '402233727273014440044008880000003101024400030000000000000000000000000000',
  ],
  SPRING: [
    '306590037116312440058708880807003400000000240000000000000000050000000000',
    '010230037116313440058708881023003100000000240000000000000000050000000000',
  ],
  TWINKLE: ['010180007672209440075608880855012800000000240000000000000000000000000000'],
  YAWN: [
    '200002281133202440150008881023012801024100240400030000000000010000000000',
    '005312520091002440044008880636012801022400110300000000000000010000000000',
    '008220784019008440044008880681001600005500240000000000000000005000000000',
    '004790784019008440044008880298001600000000240000000000000000005000000000',
    '003210784019008440044008880108001600003300080000000000000000005000000000',
  ],
};

const tone = (frequencyHz: number, durationMs: number): SimTone => ({ frequencyHz, durationMs });

/** C5 as the EV3 connector rounds it. */
const EV3_C5_HZ = 523;

const EV3_BEEP = [tone(600, 150), tone(0, 50)];

const ev3Arpeggio = (...steps: number[]) =>
  steps.flatMap((step) => [tone((EV3_C5_HZ * step) / 4, 50), tone(0, 50)]);

/** The system sounds of the EV3, as the EV3 connector plays them. */
export const EV3_SOUNDS: Readonly<Record<NumberedSound, readonly SimTone[]>> = {
  '0': [tone(600, 200)],
  '1': [...EV3_BEEP, ...EV3_BEEP],
  '2': ev3Arpeggio(4, 5, 6),
  '3': ev3Arpeggio(7, 6, 5),
  '4': [tone(100, 500)],
};

/** The Edison's tunes as the generated code gives them: notes with their fraction of a whole. */
export const EDISON_SOUNDS: Readonly<Record<NumberedSound, string>> = {
  '0': 'c8e8g8z',
  '1': 'g8e8c8z',
  '2': 'g4c4g4c4g4c4z',
  '3': 'c8e8f4g4o4g4b4g8e4n2z',
  '4': 'c4d4e4f4g2g2a4a4a4a4g2R2a4a4a4a4g2f4f4f4e2e2g4g4g4g4c1z',
};

/** Stand-ins for the sounds in the Thymio's firmware, which are similar, but not the same. */
export const THYMIO_SOUNDS: Readonly<Record<ThymioSound, readonly SimTone[]>> = {
  '0': [tone(440, 120), tone(554, 120), tone(659, 120), tone(880, 240)],
  '1': [tone(880, 120), tone(659, 120), tone(554, 120), tone(440, 240)],
  '2': [tone(880, 80)],
  '3': [tone(660, 80), tone(990, 120)],
  '4': [tone(1200, 100), tone(1000, 100), tone(800, 100), tone(600, 100), tone(400, 200)],
  '5': [tone(150, 250)],
  '6': [tone(660, 120), tone(0, 40), tone(660, 120), tone(880, 200)],
  '7': [tone(990, 80), tone(0, 40), tone(990, 80)],
};
