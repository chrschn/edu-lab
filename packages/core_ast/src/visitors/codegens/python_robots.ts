/** Robot-specific parts of the Python generator: block support, constants, and helpers. */
import type {
  CodegenProfile,
  CodegenRuntime,
  ConfigurationModel,
  Melody,
  NumberedSound,
  SoundExpression,
} from '@edulab/protocol';
import { C, isOfType, MelodySchema, soundFiles, SoundExpressionSchema } from '@edulab/protocol';
import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { CallibotConnector } from './callibot.js';
import { ADDON_SENSOR_TYPES } from './calliope_addons.js';
import { pyString, safePinToken } from './safe_codegen.js';
import {
  EV3_COLOURS,
  MOVE_HUB_COLOURS,
  PYBRICKS_COLOURS,
  PYBRICKS_EV3_COLOURS,
  SPIKE_COLOURS,
} from './colour_names.js';
import { EV3DEV_SENSOR_TYPES } from './ev3dev_python.js';
import { needsDecimals } from './integers.js';
import { moveHubSupportsSensor } from './pybricks_movehub_python.js';
import { PYBRICKS_EV3_SENSOR_TYPES, pybricksEv3Button } from './pybricks_ev3_python.js';
import { PYBRICKS_SENSOR_TYPES } from './pybricks_python.js';
import { spikeSupportsSensor } from './spike_python.js';

/** Edison sound files: note count and tune string per file. */
export const EDISON_TUNES: Readonly<Record<NumberedSound, readonly [number, string]>> = {
  '0': [7, 'c8e8g8z'],
  '1': [7, 'g8e8c8z'],
  '2': [13, 'g4c4g4c4g4c4z'],
  '3': [21, 'c8e8f4g4o4g4b4g8e4n2z'],
  '4': [55, 'c4d4e4f4g2g2a4a4a4a4g2R2a4a4a4a4g2f4f4f4e2e2g4g4g4g4c1z'],
};

/** Helper functions the generated code calls, with the helpers each one calls in turn. */
export const PYTHON_HELPERS: Record<string, { code: string; uses?: string[] }> = {
  // Same results as the simulation and C++: non-integers and numbers below 2 are not prime.
  _isPrime: {
    code: `def _isPrime(number):
    if number != int(number) or number < 2:
        return False
    if number == 2:
        return True
    if number % 2 == 0:
        return False
    i = 3
    while i * i <= number:
        if number % i == 0:
            return False
        i += 2
    return True`,
  },
  // Connections are indices of `hal.bt_connections`; a failed connection is -1, a lost one None.
  _isConnected: {
    code: `def _isConnected(connection):
    return (connection is not None and 0 <= connection < len(hal.bt_connections)
            and hal.bt_connections[connection] is not None)`,
  },
  // The last radio message as `type`, or 0, False or '' if none arrived; it keeps the message's
  // signal strength in `_rssi`. MicroPython's `send` puts 3 header bytes in front of the text,
  // which `receive_full` keeps.
  _receiveMessage: {
    code: `def _receiveMessage(type):
    global _rssi
    details = radio.receive_full()
    if details:
        _rssi = details[1]
    msg = details[0].decode('utf-8')[3:] if details else None
    if type == "NUMBER":
        try:
            return float(msg)
        except (TypeError, ValueError):
            return 0
    if type == "BOOLEAN":
        return msg == 'True' or msg == '1'
    return msg or ''`,
  },
  // Matrix display of the micro:bit and Calliope, brightness 0 to 9: LEDs outside the display are
  // ignored and read as off, halves round up (Python's `round` rounds to even), as in the simulation.
  // `{columns}`, `{rows}` and `{shift}` stand for the matrix's size (`sizedMatrixCode`).
  _setPixel: {
    code: `def _setPixel(x, y, brightness):
    x, y = int(x), int(y)
    if 0 <= x < {columns} and 0 <= y < {rows}:
        display.set_pixel(x, y, int(min(max(brightness, 0), 9) + 0.5))`,
  },
  _getPixel: {
    code: `def _getPixel(x, y):
    x, y = int(x), int(y)
    return display.get_pixel(x, y) if 0 <= x < {columns} and 0 <= y < {rows} else 0`,
  },
  // Images shift by at most their size; halves round up, as in the simulation.
  _shiftCount: {
    code: `def _shiftCount(count):
    return math.floor(min(max(count, -{shift}), {shift}) + 0.5)`,
  },
  // Robotino View helpers
  setSpeedOmnidrivePercent: {
    code: `def setSpeedOmnidrivePercent(x, y, z):
    global currentSpeed
    max = MAXSPEED
    for index, speed in enumerate([x, y, z]):
        if (index == 2):
            max = MAXROTATION
        if (speed > 100):
            currentSpeed[index] = max
        elif (speed < -100):
            currentSpeed[index] = -max
        else:
            currentSpeed[index] = speed / 100 * max`,
  },
  setDigitalPin: {
    code: `def setDigitalPin(pos, value):
    global _digitalPinValues
    _digitalPinValues[pos-1] = int(value)
    DIGITALPIN_URL = "http://" + ROBOTINOIP + "/data/digitaloutputarray"
    r = requests.post(url = DIGITALPIN_URL, params = PARAMS, json = _digitalPinValues )`,
  },
  resetOdometry: {
    code: `def resetOdometry(RV, x, y, z):
    RV.writeFloatVector(1, [x, y, z, 1])
    time.sleep(0.1)
    RV.writeFloatVector(1, [])`,
  },
  isBumped: {
    code: `def isBumped():
    BUMPER_URL = "http://" + ROBOTINOIP + "/data/bumper"
    r = requests.get(url = BUMPER_URL, params = PARAMS)
    if r.status_code == requests.codes.ok:
        data = r.json()
        return data["value"]
    else:
        return -1`,
  },
  driveToPosition: {
    uses: ['isBumped'],
    code: `def driveToPosition(RV, x, y, speed):
    global currentSpeed
    speed = abs(speed)
    RV.writeFloatVector(2, [x * 10, y * 10, RV.readFloatVector(1)[2], 1])
    time.sleep(0.5)
    while RV.readFloatVector(2)[3] != 1 and not isBumped():
        returnedSpeedX = RV.readFloatVector(2)[0] * 10
        returnedSpeedY = RV.readFloatVector(2)[1] * 10
        speedX = (returnedSpeedX * speed / 100)
        speedY = (returnedSpeedY * speed / 100)
        if abs(speedX) < 0.005:
            speedX = toSlowCheck(returnedSpeedX, speedX)
        if abs(speedY) < 0.005:
            speedY = toSlowCheck(returnedSpeedY, speedY)

        currentSpeed = [speedX, speedY, 0]
        time.sleep(0.05)
    currentSpeed = [0, 0, 0]

def toSlowCheck(rawSpeed, percentSpeed):
    if abs(rawSpeed) < 0.005:
        return rawSpeed
    elif percentSpeed < 0:
        return -0.005
    else:
        return 0.005`,
  },
  driveForDistance: {
    uses: ['driveToPosition'],
    code: `def driveForDistance(RV, x, y, distance):
    angle = math.atan2(y, x)
    angle += RV.readFloatVector(1)[2] * math.pi / 180
    targetX = RV.readFloatVector(1)[0] / 10 + distance * math.cos(angle)
    targetY = RV.readFloatVector(1)[1] / 10 + distance * math.sin(angle)
    resultingSpeed = math.sqrt(math.pow(x, 2) + math.pow(y, 2))
    driveToPosition(RV, targetX, targetY, resultingSpeed)`,
  },
  // The motors A and B of the Calliope mini V3 run at -100 to 100 %.
  _setMotor: {
    code: `def _setMotor(port, speed):
    direction = 1 if speed < 0 else 0
    speed = int(min(abs(speed), 100) * 10.23)
    pin_M_MODE.write_digital(1)
    if port == "A":
        pin_M0_DIR.write_digital(direction)
        pin_M0_SPEED.write_analog(speed)
    else:
        pin_M1_DIR.write_digital(direction)
        pin_M1_SPEED.write_analog(speed)`,
  },
  _setBothMotors: {
    code: `def _setBothMotors(speed_a, speed_b):
    _setMotor("A", speed_a)
    _setMotor("B", speed_b)`,
    uses: ['_setMotor'],
  },
  // Servos on a pin take 0 to 180 degrees as a pulse of 0.5 to 2.5 ms in each 20 ms.
  _servoAngle: {
    code: `def _servoAngle(angle):
    return round(0.55 * min(max(angle, 0), 180)) + 25`,
  },
  // The LED bar's MY9221 driver takes 16 bits per LED, clocked by toggling A1 TX, then a latch.
  _setLedBar: {
    code: `def _setLedBar(led, brightness):
    di = pin_A1_RX
    dcki = pin_A1_TX
    def write16(data):
        state = dcki.read_digital()
        for i in range(15, -1, -1):
            di.write_digital((data >> i) & 1)
            state = not state
            dcki.write_digital(state)
    di.write_digital(0)
    dcki.write_digital(0)
    if led < 0 or led >= 10:
        raise ValueError("The LED must be 0 to 9")
    write16(0)
    for i in range(10):
        write16(brightness if i == led else 0)
    write16(0)
    write16(0)
    di.write_digital(0)
    sleep(1)
    for i in range(4):
        di.write_digital(1)
        di.write_digital(0)
    sleep(1)`,
  },
  // The board's tilt in degrees from its acceleration: pitch about the x axis, roll about the y axis.
  _getRotation: {
    code: `def _getRotation(dim):
    x = -accelerometer.get_y()
    y = accelerometer.get_x()
    z = -accelerometer.get_z()
    roll = math.atan2(y, z)
    if dim == "roll":
        return math.floor((-360 * roll) / (2 * math.pi))
    factor = y * math.sin(roll) + z * math.cos(roll)
    if factor == 0:
        return 0
    return math.floor((360 * math.atan(-x / factor)) / (2 * math.pi))`,
  },
  // An ultrasonic sensor on a Grove socket triggers and echoes on one pin; the result is in cm.
  _ultrasonicDistance: {
    code: `def _ultrasonicDistance(pin):
    pin.write_digital(1)
    pin.write_digital(0)
    return machine.time_pulse_us(pin, 1) / 1000000 / 2 * 34300`,
  },
};

/** The runtimes that can reset each kind of sensor. */
const SENSOR_RESET_RUNTIMES: Record<string, readonly CodegenRuntime[]> = {
  TIMER: [
    'micropython-mbed',
    'spike',
    'pybricks',
    'pybricks-ev3',
    'pybricks-movehub',
    'mbot2',
    'ev3dev',
    'txt4',
    'robotino',
  ],
  ENCODER: ['spike', 'pybricks', 'pybricks-ev3', 'pybricks-movehub', 'mbot2', 'ev3dev', 'txt4'],
  GYRO: ['spike', 'pybricks', 'pybricks-ev3', 'mbot2', 'ev3dev'],
  ODOMETRY: ['robotino'],
};

/** How the Python code of a robot reads its built-in buttons, by configured name and pin. */
interface PythonButtons {
  read: (name: string, pin: string) => string;
  /** Platform call for any button; otherwise all buttons are or-ed. */
  any?: string;
}

/** How the Calli:bot's MicroPython module numbers its parts, by their connectors. */
export const CALLIBOT_IDS: Record<Exclude<CallibotConnector, 'U'>, number> = {
  MOTOR_L: 1,
  MOTOR_R: 2,
  IR_L: 1,
  IR_R: 2,
  RGBLED_LF: 1,
  RGBLED_RF: 4,
  RGBLED_LR: 2,
  RGBLED_RR: 3,
  LED_L: 1,
  LED_R: 2,
  KEY_FL: 1,
  KEY_FR: 2,
  SERVO_S1: 1,
  SERVO_S2: 2,
};

/** The board's buttons A and B, and the Calli:bot's bumpers. */
const MBED_BUTTONS: PythonButtons = {
  read: (_name, pin) =>
    pin === 'KEY_FL' || pin === 'KEY_FR'
      ? `callibot.get_bumper_sensor(${CALLIBOT_IDS[pin]})`
      : `button_${safePinToken(pin, 'a').toLowerCase()}.is_pressed()`,
};

const EDISON_KEYPAD: Readonly<Record<string, string>> = { PLAY: 'TRIANGLE', REC: 'ROUND' };

const EDISON_BUTTONS: PythonButtons = {
  read: (name) =>
    `(Ed.ReadKeypad() == Ed.KEYPAD_${safePinToken(EDISON_KEYPAD[name] ?? name, 'TRIANGLE')})`,
  // Reading the keypad clears it, so any button is read with a single call.
  any: '(Ed.ReadKeypad() != Ed.KEYPAD_NONE)',
};

/** The runtimes whose Python code reads the built-in buttons. */
const PYTHON_BUTTONS: Partial<Record<CodegenRuntime, PythonButtons>> = {
  'micropython-mbed': MBED_BUTTONS,
  ev3dev: {
    read: (name) => `hal.isKeyPressed(${pyString(name.toLowerCase())})`,
    any: "hal.isKeyPressed('any')",
  },
  pybricks: {
    read: (_name, pin) => `(Button.${safePinToken(pin, 'CENTER')} in hub.buttons.pressed())`,
  },
  'pybricks-movehub': {
    read: (_name, pin) => `(Button.${safePinToken(pin, 'CENTER')} in hub.buttons.pressed())`,
  },
  'pybricks-ev3': {
    read: (name) => `(${pybricksEv3Button(name)} in ev3.buttons.pressed())`,
    any: '(len(ev3.buttons.pressed()) > 0)',
  },
  // For how many milliseconds the button has been pressed.
  spike: { read: (_name, pin) => `(button.pressed(button.${safePinToken(pin, 'LEFT')}) > 0)` },
  mbot2: {
    read: (name) =>
      `cyberpi.controller.is_press(${pyString(name === 'CENTER' ? 'middle' : name.toLowerCase(), '"')})`,
  },
  edison: EDISON_BUTTONS,
  txt4: {
    read: (name) => `display.get_attr("button${name === 'LEFT' ? 'Left' : 'Right'}.pressed")`,
  },
};

/** Code that is true while the button `port` (or any for `ANY`) is pressed. */
export function pythonButtonPressed(
  runtime: CodegenRuntime,
  port: string,
  config: ConfigurationModel,
): string | undefined {
  const buttons = PYTHON_BUTTONS[runtime];
  if (!buttons) return undefined;
  const keys = Object.values(config.components).filter((c) => isOfType(c, ['KEYS']));
  const read = (name: string) =>
    buttons.read(name, keys.find((c) => c.name === name)?.connections.PORT ?? name);
  if (port !== C.ANY) return read(port);
  return buttons.any ?? `(${keys.map((c) => read(c.name)).join(' or ')})`;
}

/** The melody or sound expression of the mbed boards that `name` is. */
export function mbedSound(name: string): Melody | SoundExpression | undefined {
  const upper = name.toUpperCase();
  return MelodySchema.safeParse(upper).data ?? SoundExpressionSchema.safeParse(upper).data;
}

/** Whether the robot plays the sound file, melody or sound expression `name`. */
function playsSound(name: string, { runtime, features }: CodegenProfile): boolean {
  if (runtime !== 'micropython-mbed') return soundFiles(runtime).some((file) => file === name);
  const sound = mbedSound(name);
  if (!sound) return false;
  return (
    MelodySchema.safeParse(sound).success || (features?.includes('sound-expressions') ?? false)
  );
}

/** The runtimes of robots that play tones. */
const TONE_RUNTIMES: readonly CodegenRuntime[] = [
  'micropython-mbed',
  'pybricks',
  'pybricks-ev3',
  'spike',
  'ev3dev',
  'edison',
  'mbot2',
];

/** The colours, by upper-case hex, that the robot's Python code can name, or `undefined` for any. */
export function pythonColours(
  codegen: CodegenProfile,
): Readonly<Record<string, string>> | undefined {
  switch (codegen.runtime) {
    case 'pybricks':
      return PYBRICKS_COLOURS;
    case 'pybricks-ev3':
      return PYBRICKS_EV3_COLOURS;
    case 'pybricks-movehub':
      return MOVE_HUB_COLOURS;
    case 'spike':
      return SPIKE_COLOURS;
    case 'ev3dev':
      return EV3_COLOURS;
    default:
      return undefined;
  }
}

/** The runtimes of robots with an LED matrix display. */
const MATRIX_RUNTIMES: readonly CodegenRuntime[] = ['micropython-mbed', 'spike', 'pybricks'];

/** Whether the Python generator can translate the node for the robot. */
export function pythonSupports(node: NepoExpr | NepoStmt, codegen: CodegenProfile): boolean {
  const runtime = codegen.runtime;
  if (codegen.integersOnly && needsDecimals(node)) return false;
  switch (node.kind) {
    case 'SensorResetStmt':
      return SENSOR_RESET_RUNTIMES[node.sensorType]?.includes(runtime) ?? false;
    case 'ToneActionStmt':
    case 'PlayNoteActionStmt':
      return TONE_RUNTIMES.includes(runtime);
    case 'PlayFileActionStmt':
      return playsSound(node.fileName, codegen);
    case 'SetVolumeActionStmt':
      return codegen.features?.includes('volume') ?? false;
    case 'GetVolumeExpr':
      return codegen.features?.includes('volume-reading') ?? false;
    case 'SpeakerSwitchActionStmt':
      return codegen.features?.includes('speaker-switch') ?? false;
    case 'MotorSetPowerActionStmt':
    case 'MotorGetPowerExpr':
    case 'ShowPictureActionStmt':
    case 'StatusLightActionStmt':
      return runtime === 'ev3dev' || runtime === 'pybricks-ev3';
    case 'BluetoothConnectExpr':
    case 'BluetoothWaitForConnectionExpr':
    case 'BluetoothReceiveExpr':
    case 'BluetoothCheckConnectExpr':
    case 'BluetoothSendStmt':
      return codegen.features?.includes('bluetooth') ?? false;
    case 'RadioSendStmt':
    case 'RadioReceiveExpr':
    case 'RadioRssiExpr':
    case 'RadioSetChannelStmt':
      return runtime === 'micropython-mbed' && (codegen.features?.includes('radio') ?? false);
    case 'SayTextActionStmt':
    case 'SetLanguageActionStmt':
      return runtime === 'ev3dev';
    case 'PinWriteActionStmt':
      return runtime === 'micropython-mbed' || runtime === 'robotino';
    case 'MotorPairOnActionStmt':
    case 'MotorPairStopActionStmt':
      return runtime === 'micropython-mbed' && (codegen.features?.includes('motor-pair') ?? false);
    case 'MotionKitActionStmt':
    case 'FourDigitDisplayShowActionStmt':
    case 'FourDigitDisplayClearActionStmt':
    case 'LedBarSetActionStmt':
      return (
        runtime === 'micropython-mbed' && (codegen.features?.includes('calliope-addons') ?? false)
      );
    case 'SwitchLedMatrixActionStmt':
      return (
        runtime === 'micropython-mbed' && (codegen.features?.includes('display-switch') ?? false)
      );
    case 'OmniDriveActionStmt':
      return runtime === 'robotino';
    case 'SensorExpr':
      if (node.sensorType === 'KEYS') return runtime in PYTHON_BUTTONS;
      // Only the BOOST Color & Distance sensor measures a distance.
      if (node.sensorType === 'COLOR' && node.mode === 'DISTANCE') {
        return runtime === 'pybricks-movehub';
      }
      if (ADDON_SENSOR_TYPES.includes(node.sensorType)) {
        return (
          runtime === 'micropython-mbed' && (codegen.features?.includes('calliope-addons') ?? false)
        );
      }
      if (runtime === 'pybricks') return PYBRICKS_SENSOR_TYPES.includes(node.sensorType);
      if (runtime === 'pybricks-ev3') return PYBRICKS_EV3_SENSOR_TYPES.includes(node.sensorType);
      if (runtime === 'pybricks-movehub') return moveHubSupportsSensor(node);
      if (runtime === 'spike') return spikeSupportsSensor(node);
      return runtime !== 'ev3dev' || EV3DEV_SENSOR_TYPES.includes(node.sensorType);
    case 'ColorConst': {
      const colours = pythonColours(codegen);
      return !colours || node.hexValue.toUpperCase() in colours;
    }
    // Pybricks and SPIKE motors turn for an angle or a time, but not a distance.
    case 'MotorOnActionStmt':
      return (
        !['pybricks', 'pybricks-ev3', 'pybricks-movehub', 'spike'].includes(runtime) ||
        node.durationMode !== 'DISTANCE'
      );
    case 'DisplaySetPixelActionStmt':
    case 'DisplayGetPixelExpr':
    case 'ImageInvertExpr':
    case 'ImageShiftExpr':
      return MATRIX_RUNTIMES.includes(runtime);
    // The EV3 has no LEDs besides the brick light, and shows its own pictures instead of images.
    case 'DisplayImageActionStmt':
    case 'LedOnActionStmt':
    case 'LedOffActionStmt':
      if (runtime === 'pybricks-movehub') return node.kind !== 'DisplayImageActionStmt';
      return runtime !== 'ev3dev' && runtime !== 'pybricks-ev3';
    // The Move hub has no display.
    case 'DisplayTextActionStmt':
    case 'ClearDisplayActionStmt':
      return runtime !== 'pybricks-movehub';
    default:
      return true;
  }
}
