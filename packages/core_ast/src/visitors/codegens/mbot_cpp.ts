import type { ConfigurationModel, MatrixSize } from '@edulab/protocol';
import { fittedImage } from '@edulab/platforms';
import { isOfType } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoProgram } from '../../ast/nodes.js';
import { componentConnector } from './callibot.js';
import { safePinToken } from './safe_codegen.js';

/** The mCore's two RGB LEDs, numbered as the board's LED strip numbers them. */
const MBOT_LED_INDICES: Readonly<Record<string, number>> = { RGB_L: 2, RGB_R: 1 };

/** The index of the mCore's RGB LED `name` on the board's LED strip; 0 lights both. */
export function mbotLedIndex(name: string): number {
  return Object.hasOwn(MBOT_LED_INDICES, name) ? MBOT_LED_INDICES[name] : 0;
}

/** The port number of the configured component `name`, e.g. `3` of port 3 and `1` of `M1`. */
function portNumber(config: ConfigurationModel, name: string): string {
  return safePinToken((componentConnector(config, name) ?? name).replace(/^M/, ''), '1');
}

/** The number of the port of the LED matrix `name`, or of the first one if it has none. */
export function mbotMatrixPort(
  config: ConfigurationModel,
  name: string | undefined,
): string | undefined {
  const matrices = Object.values(config.components).filter((c) => isOfType(c, ['LEDMATRIX']));
  const matrix = matrices.find((c) => c.name === name) ?? matrices[0];
  return matrix && portNumber(config, matrix.name);
}

/** The LED matrix object of the C++ code on the port. */
export function mbotMatrix(port: string): string {
  return `__meLEDMatrix_${port}`;
}

/** The motor object of the C++ code of the configured motor `name`. */
export function mbotMotor(config: ConfigurationModel, name: string): string {
  return `_meDCmotor${portNumber(config, name)}`;
}

/** Whether the configured motor `name` is the right motor of the drive, which runs forwards. */
export function isMbotRightMotor(config: ConfigurationModel, name: string): boolean {
  const comp =
    (Object.hasOwn(config.components, name) ? config.components[name] : undefined) ??
    Object.values(config.components).find((c) => c.name === name);
  return comp?.properties.MOTOR_DRIVE === 'RIGHT';
}

/** The motor port of the drive's motor on the side, or the default one. */
function driveMotorPort(config: ConfigurationModel, side: 'LEFT' | 'RIGHT'): string {
  const motor = Object.values(config.components).find(
    (c) => isOfType(c, ['MOTOR']) && c.properties.MOTOR_DRIVE === side,
  );
  return motor ? portNumber(config, motor.name) : side === 'LEFT' ? '1' : '2';
}

/** The motor objects of the C++ code of the drive's left and right motor. */
function driveMotors(config: ConfigurationModel): [string, string] {
  return [
    `_meDCmotor${driveMotorPort(config, 'LEFT')}`,
    `_meDCmotor${driveMotorPort(config, 'RIGHT')}`,
  ];
}

/** Whether the program reads or sets pixels of the LED matrix, which then remembers what it shows. */
export function usesMbotPixels(program: NepoProgram): boolean {
  let found = false;
  forEachNode(program, (node) => {
    if (node.kind === 'DisplaySetPixelActionStmt' || node.kind === 'DisplayGetPixelExpr') {
      found = true;
    }
  });
  return found;
}

/** The includes and the objects of the mCore's parts and modules that the program uses. */
export function mbotPrefix(program: NepoProgram, config: ConfigurationModel): string[] {
  const sensors = new Set<string>();
  const actors = new Set<string>();
  const matrix = (name: string | undefined) => {
    const port = mbotMatrixPort(config, name);
    if (port !== undefined) actors.add(`MeLEDMatrix ${mbotMatrix(port)}(${port});`);
  };
  forEachNode(program, (node) => {
    switch (node.kind) {
      case 'SensorExpr': {
        const port = portNumber(config, node.port);
        if (node.sensorType === 'ULTRASONIC') {
          sensors.add(`MeUltrasonicSensor _meUltraSensor${port}(PORT_${port});`);
        } else if (node.sensorType === 'LIGHT') {
          sensors.add(`MeLightSensor _meLight${port}(PORT_${port});`);
        } else if (node.sensorType === 'INFRARED') {
          sensors.add(`MeLineFollower __meLineFollower${port}(PORT_${port});`);
        }
        break;
      }
      case 'DriveActionStmt':
      case 'CurveActionStmt':
      case 'TurnActionStmt':
      case 'StopDriveStmt':
        for (const side of ['LEFT', 'RIGHT'] as const) {
          const port = driveMotorPort(config, side);
          actors.add(`MeDCMotor _meDCmotor${port}(M${port});`);
        }
        break;
      case 'MotorOnActionStmt':
      case 'MotorStopActionStmt': {
        const port = portNumber(config, node.port);
        actors.add(`MeDCMotor _meDCmotor${port}(M${port});`);
        break;
      }
      case 'DisplayTextActionStmt':
      case 'DisplayImageActionStmt':
      case 'ClearDisplayActionStmt':
      case 'DisplaySetBrightnessActionStmt':
        matrix(node.port);
        break;
      case 'DisplaySetPixelActionStmt':
        matrix(undefined);
        break;
      case 'ToneActionStmt':
      case 'PlayNoteActionStmt':
        actors.add('MeBuzzer _meBuzzer;');
        break;
      case 'LedOnActionStmt':
      case 'LedOffActionStmt':
        actors.add('MeRGBLed _meRgbLed(7, 2);');
        actors.add('int _v_colour_temp;');
        break;
      case 'IrSendStmt':
      case 'IrReceiveExpr':
        actors.add('MeIR _meIr;');
        break;
      default:
        break;
    }
  });
  return [
    '#define ANALOG2PERCENT 0.0978',
    '',
    '#include <MeMCore.h>',
    '#include <NEPODefs.h>',
    '',
    ...sensors,
    ...actors,
  ];
}

/**
 * The image as the LED matrix's bitmap: a byte per column, from the left, whose bit 7 is the top
 * row, as in the matrix's font.
 */
export function mbotImageBytes(grid: number[][], size: MatrixSize): string {
  const rows = fittedImage(grid, size);
  const columns = Array.from({ length: size.columns }, (_, column) =>
    rows.reduce((bits, row, y) => ((row[column] ?? 0) > 0 ? bits | (0x80 >> y) : bits), 0),
  );
  return `{${columns.map((bits) => `0x${bits.toString(16)}`).join(', ')}}`;
}

/** What the LED matrix shows, for the pixel blocks; sized by `sizedMatrixCode`. */
export const MBOT_SCREEN = 'std::vector<uint8_t> _matrixScreen({columns}, 0);';

/** Shows an image and remembers it. */
export const MBOT_SHOW_IMAGE_HELPER = `inline void _showImage(MeLEDMatrix &matrix, std::vector<uint8_t> image) {
    _matrixScreen = image;
    matrix.drawBitmap(0, 0, {columns}, &_matrixScreen[0]);
}`;

/** Shows the images one after another and remembers the last one. */
export const MBOT_SHOW_ANIMATION_HELPER = `inline void _showAnimation(MeLEDMatrix &matrix, std::list<std::vector<uint8_t>> images) {
    drawAnimationLEDMatrix(&matrix, images, 200);
    if (!images.empty()) _matrixScreen = images.back();
}`;

/** Clears the LED matrix and what it remembers. */
export const MBOT_CLEAR_HELPER = `inline void _clearImage(MeLEDMatrix &matrix) {
    _matrixScreen.assign({columns}, 0);
    matrix.clearScreen();
}`;

/** LEDs outside the matrix are ignored, as in the simulation; any brightness above 0 lights one. */
export const MBOT_SET_PIXEL_HELPER = `inline void _setPixel(MeLEDMatrix &matrix, double x, double y, double brightness) {
    if (x >= 0 && x < {columns} && y >= 0 && y < {rows}) {
        uint8_t bit = 0x80 >> (int)y;
        if (brightness > 0) {
            _matrixScreen[(int)x] |= bit;
        } else {
            _matrixScreen[(int)x] &= ~bit;
        }
        matrix.drawBitmap(0, 0, {columns}, &_matrixScreen[0]);
    }
}`;

/** LEDs outside the matrix read as off, as in the simulation. */
export const MBOT_GET_PIXEL_HELPER = `inline double _getPixel(double x, double y) {
    if (x >= 0 && x < {columns} && y >= 0 && y < {rows}) {
        return (_matrixScreen[(int)x] & (0x80 >> (int)y)) ? 9 : 0;
    }
    return 0;
}`;

/** The brightness that the blocks set last, 0 to 9. */
export const MBOT_BRIGHTNESS = 'int _matrixBrightness = 9;';

/** The blocks use brightness 0 to 9, the matrix 0 (off) to 8. */
export const MBOT_BRIGHTNESS_HELPER = `inline void _setBrightness(MeLEDMatrix &matrix, double brightness) {
    if (brightness < 0) brightness = 0;
    if (brightness > 9) brightness = 9;
    _matrixBrightness = (int)round(brightness);
    matrix.setBrightness((uint8_t)round(_matrixBrightness * 8 / 9.0));
}`;

/** Shifts an image right by `dx` and up by `dy` columns and rows; sized by `sizedMatrixCode`. */
export const MBOT_SHIFT_HELPER = `inline std::vector<uint8_t> _shiftImage(std::vector<uint8_t> image, double dx, double dy) {
    int x0 = (int)round(fmin(fmax(dx, -{columns}), {columns}));
    int y0 = (int)round(fmin(fmax(dy, -{rows}), {rows}));
    std::vector<uint8_t> shifted({columns}, 0);
    for (int x = 0; x < {columns}; x++) {
        int from = x - x0;
        if (from < 0 || from >= {columns}) continue;
        unsigned int column = image[from];
        shifted[x] = (uint8_t)(y0 >= 0 ? column << y0 : column >> -y0);
    }
    return shifted;
}`;

/**
 * The motor power of a speed in percent: 0 stops the motor, and 1 to 100 % run it between the
 * least power that turns the mBot's motors and full power, backwards for negative speeds.
 */
export const MBOT_MOTOR_POWER_HELPER = `inline int _motorPower(double percent) {
    if (percent == 0) return 0;
    int power = (int)round(70 + 185 * fmin(fabs(percent), 100) / 100);
    return percent < 0 ? -power : power;
}`;

/** Runs a motor; with a time in ms, until it has passed, and then stops it. */
export const MBOT_RUN_MOTOR_HELPER = `inline void _runMotor(MeDCMotor &motor, double percent, double ms) {
    motor.run(_motorPower(percent));
    if (ms > 0) delay((unsigned long)ms);
    motor.stop();
}`;

/**
 * Runs the drive's wheels forwards at positive speeds; with a time in ms, until it has passed, and
 * then stops them. The left motor is mounted mirrored, so it turns the other way.
 */
export function mbotDriveHelper(config: ConfigurationModel): string {
  const [left, right] = driveMotors(config);
  return `inline void _drive(double left, double right) {
    ${left}.run(-_motorPower(left));
    ${right}.run(_motorPower(right));
}

inline void _drive(double left, double right, double ms) {
    _drive(left, right);
    if (ms > 0) delay((unsigned long)ms);
    ${left}.stop();
    ${right}.stop();
}`;
}

/** Runs both wheels at one speed, each in the direction of its sign, for driving and turning. */
export const MBOT_MOVE_HELPER = `inline void _move(double speed, int left, int right) {
    _drive(left * speed, right * speed);
}

inline void _move(double speed, int left, int right, double ms) {
    _drive(left * speed, right * speed, ms);
}`;

/** Stops the drive's wheels. */
export function mbotStopDrive(config: ConfigurationModel): string {
  const [left, right] = driveMotors(config);
  return `${left}.stop(); ${right}.stop();`;
}
