import type { ComponentType, ConfigComponentInstance, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import type { NepoExpr } from '../../ast/nodes.js';
import { safeI2cAddress, safeIdentifier, safePinToken } from './safe_codegen.js';

type SensorExpr = Extract<NepoExpr, { kind: 'SensorExpr' }>;
type PinReadExpr = Extract<NepoExpr, { kind: 'PinReadExpr' }>;

/** The parts wired to the board, in the order of the configuration. */
function parts(config: ConfigurationModel): ConfigComponentInstance[] {
  return Object.values(config.components);
}

function hasPart(config: ConfigurationModel, types: readonly ComponentType[]): boolean {
  return parts(config).some((c) => isOfType(c, types));
}

/** The pin of the part's connection `key`; slots of one pin are `PORT`. */
function pinOf(part: ConfigComponentInstance, key = 'PORT'): string {
  const raw = Object.entries(part.connections).find(([k]) => k === key)?.[1] ?? '';
  return safePinToken(raw, '0');
}

/** The I2C address of a display, or the usual address of its type. */
function displayAddress(part: ConfigComponentInstance, fallback: string): string {
  return safeI2cAddress(part.properties.ADDRESS, fallback);
}

/** The OLED's height: 64 rows at its usual address 0x3D, 32 at 0x3C. */
function oledHeight(address: string): number {
  return address.toLowerCase() === '0x3c' ? 32 : 64;
}

/** The library headers of the configured parts, between the core's and NEPODefs.h. */
function includes(config: ConfigurationModel): string[] {
  const lines: string[] = [];
  if (hasPart(config, ['SERVO'])) lines.push('#include <Servo.h>');
  if (hasPart(config, ['STEPMOTOR'])) lines.push('#include <Stepper.h>');
  if (hasPart(config, ['LCD'])) lines.push('#include <LiquidCrystal.h>');
  if (hasPart(config, ['LCDI2C'])) lines.push('#include <lcd_i2c.h>');
  if (hasPart(config, ['OLEDSSD1306I2C'])) lines.push('#include <Adafruit_SSD1306.h>');
  if (hasPart(config, ['HUMIDITY'])) lines.push('#include <DHT.h>');
  if (hasPart(config, ['INFRARED'])) {
    // tone() takes the AVR's timer 2, which the IR receiver would use; the validator reports a
    // servo besides, which takes timer 1.
    if (hasPart(config, ['BUZZER'])) lines.push('#define IR_USE_AVR_TIMER1');
    lines.push('#include <IRremote.hpp>');
  }
  if (hasPart(config, ['RFID'])) lines.push('#include <MFRC522.h>');
  return lines;
}

/** The global variables and library objects of each configured part. */
function partDeclarations(part: ConfigComponentInstance): string[] {
  const n = safeIdentifier(part.name);
  const pin = pinOf(part);
  switch (part.componentType) {
    case 'LED':
      return [`int _led_${n} = ${pin};`];
    case 'RGBLED':
      return [
        `int _led_red_${n} = ${pinOf(part, 'RED')};`,
        `int _led_green_${n} = ${pinOf(part, 'GREEN')};`,
        `int _led_blue_${n} = ${pinOf(part, 'BLUE')};`,
      ];
    case 'BUZZER':
      return [`int _buzzer_${n} = ${pin};`];
    case 'RELAY':
      return [`int _relay_${n} = ${pin};`];
    case 'SERVO':
      return [`Servo _servo_${n};`];
    case 'STEPMOTOR': {
      // The library energises the coils in the order of its pins 1, 3, 2, 4.
      const coils = ['IN1', 'IN3', 'IN2', 'IN4'].map((key) => pinOf(part, key)).join(', ');
      return [`int _SPU_${n} = 2048;`, `Stepper _stepper_${n}(_SPU_${n}, ${coils});`];
    }
    case 'LCD': {
      const pins = ['RS', 'E', 'D4', 'D5', 'D6', 'D7'].map((key) => pinOf(part, key)).join(', ');
      return [`LiquidCrystal _lcd_${n}(${pins});`];
    }
    case 'LCDI2C':
      return [`LiquidCrystal_I2C _lcd_${n}(${displayAddress(part, '0x27')}, 16, 2);`];
    case 'OLEDSSD1306I2C': {
      // Reset pin 4, as the library's examples have it; boards without one ignore it.
      const height = oledHeight(displayAddress(part, '0x3D'));
      return [`Adafruit_SSD1306 _lcd_${n}(128, ${height}, &Wire, 4);`];
    }
    case 'HUMIDITY':
      return [`DHT _dht_${n}(${pin}, DHT11);`];
    case 'RFID':
      return [`MFRC522 _mfrc522_${n}(${pinOf(part, 'SDA')}, ${pinOf(part, 'RST')});`];
    case 'ULTRASONIC':
      return [
        `int _trigger_${n} = ${pinOf(part, 'TRIG')};`,
        `int _echo_${n} = ${pinOf(part, 'ECHO')};`,
      ];
    case 'LIGHT':
    case 'POTENTIOMETER':
    case 'MOTION':
    case 'DIGITALIN':
    case 'ANALOGIN':
      return [`int _output_${n} = ${pin};`];
    case 'TEMPERATURE':
      return [`int _TMP36_${n} = ${pin};`];
    case 'DROP':
      return [`int _S_${n} = ${pin};`];
    case 'PULSE':
      return [`int _SensorPin_${n} = ${pin};`];
    case 'MOISTURE':
      return [`int _moisturePin_${n} = ${pin};`];
    case 'KEYS':
      return [`int _taster_${n} = ${pin};`];
    case 'DIGITALOUT':
    case 'ANALOGOUT':
      return [`int _input_${n} = ${pin};`];
    default:
      return [];
  }
}

/** The header lines of an Arduino program: includes, and the parts of the configuration. */
export function arduinoPrefix(config: ConfigurationModel): string[] {
  const lines = ['#include <Arduino.h>', ...includes(config), '#include <NEPODefs.h>', ''];
  for (const part of parts(config)) lines.push(...partDeclarations(part));
  // A colour that is no variable is split into its channels from here; colours have 32 bits.
  if (hasPart(config, ['RGBLED'])) lines.push('uint32_t _v_colour_temp;');
  return lines;
}

/** The lines of `setup()` that set up each configured part. */
export function arduinoSetup(config: ConfigurationModel): string[] {
  const lines: string[] = [];
  for (const part of parts(config)) {
    const n = safeIdentifier(part.name);
    switch (part.componentType) {
      case 'LED':
        lines.push(`pinMode(_led_${n}, OUTPUT);`);
        break;
      case 'RGBLED':
        for (const colour of ['red', 'green', 'blue']) {
          lines.push(`pinMode(_led_${colour}_${n}, OUTPUT);`);
        }
        break;
      case 'RELAY':
        lines.push(`pinMode(_relay_${n}, OUTPUT);`);
        break;
      case 'DIGITALIN':
      case 'ANALOGIN':
        lines.push(`pinMode(_output_${n}, OUTPUT);`);
        break;
      case 'SERVO':
        lines.push(`_servo_${n}.attach(${pinOf(part)});`);
        break;
      case 'LCD':
        lines.push(`_lcd_${n}.begin(16, 2);`);
        break;
      case 'LCDI2C':
        lines.push(`_lcd_${n}.begin();`);
        break;
      case 'OLEDSSD1306I2C':
        lines.push(
          `_lcd_${n}.begin(SSD1306_SWITCHCAPVCC, ${displayAddress(part, '0x3D')});`,
          `_lcd_${n}.clearDisplay();`,
          `_lcd_${n}.setTextColor(SSD1306_WHITE);`,
        );
        break;
      case 'HUMIDITY':
        lines.push(`_dht_${n}.begin();`);
        break;
      case 'INFRARED':
        // The receiver flashes the built-in LED on pin 13 when it gets a code.
        lines.push(
          'pinMode(13, OUTPUT);',
          `IrReceiver.begin(${pinOf(part)}, ENABLE_LED_FEEDBACK);`,
        );
        break;
      case 'RFID':
        lines.push('SPI.begin();', `_mfrc522_${n}.PCD_Init();`);
        break;
      case 'ULTRASONIC':
        lines.push(`pinMode(_trigger_${n}, OUTPUT);`, `pinMode(_echo_${n}, INPUT);`);
        break;
      case 'MOTION':
        lines.push(`pinMode(_output_${n}, INPUT);`);
        break;
      case 'KEYS':
        lines.push(`pinMode(_taster_${n}, INPUT);`);
        break;
      case 'DIGITALOUT': {
        const pullUp = part.properties.PIN_PULL === 'PIN_PULL_UP';
        lines.push(`pinMode(_input_${n}, ${pullUp ? 'INPUT_PULLUP' : 'INPUT'});`);
        break;
      }
      case 'ANALOGOUT':
        lines.push(`pinMode(_input_${n}, INPUT);`);
        break;
      default:
        break;
    }
  }
  return lines;
}

/** `_getUltrasonicDistance` helper: the distance in cm from the echo's time at 343 m/s. */
const ULTRASONIC_HELPER = `double _getUltrasonicDistance(int trigger, int echo)
{
    digitalWrite(trigger, LOW);
    delay(5);
    digitalWrite(trigger, HIGH);
    delay(10);
    digitalWrite(trigger, LOW);
    return pulseIn(echo, HIGH) * 0.03432/2;
}`;

/** `_getIRPresence` helper. */
const IR_PRESENCE_HELPER = `bool _getIRPresence() {
    if (IrReceiver.decode()) {
        IrReceiver.resume();
        return true;
    } else {
        return false;
    }
}`;

/** `_getIRValue` helper: the code of the last button, or 0. */
const IR_VALUE_HELPER = `long int _getIRValue() {
    if (IrReceiver.decode()) {
        long int tmpValue = IrReceiver.decodedIRData.decodedRawData;
        IrReceiver.resume();
        return tmpValue;
    } else {
        return 0;
    }
}`;

/** `_readRFIDData` helper: the first 4 bytes of the card's ID in hex, "N/A" without a card. */
// The legacy helper's comma operator printed the number 16 instead of the ID.
const RFID_HELPER = `String _readRFIDData(MFRC522 &mfrc522) {
    if (!mfrc522.PICC_IsNewCardPresent()) {
        return "N/A";
    }
    if (!mfrc522.PICC_ReadCardSerial()) {
        return "N/D";
    }
    return String(((unsigned long)(mfrc522.uid.uidByte[0])<<24)
        | ((unsigned long)(mfrc522.uid.uidByte[1])<<16)
        | ((unsigned long)(mfrc522.uid.uidByte[2])<<8)
        | ((unsigned long)(mfrc522.uid.uidByte[3])), HEX);
}`;

/**
 * The C++ code that reads the sensor wired to the board, or undefined for sensors the common code
 * reads. `declare` adds a helper that the code calls.
 */
export function arduinoSensor(
  expr: SensorExpr,
  declare: (helper: string) => void,
): string | undefined {
  const n = safeIdentifier(expr.port);
  switch (expr.sensorType) {
    case 'ULTRASONIC':
      declare(ULTRASONIC_HELPER);
      return `_getUltrasonicDistance(_trigger_${n}, _echo_${n})`;
    // Analog values are 0 to 1023 at 0 to 5 V.
    case 'LIGHT':
      return `analogRead(_output_${n})/10.24`;
    case 'POTENTIOMETER':
      return `((double)analogRead(_output_${n}))*5/1024`;
    // The TMP36 gives 10 mV per °C from 0.5 V at 0 °C.
    case 'TEMPERATURE':
      return `map(analogRead(_TMP36_${n}), 0, 410, -50, 150)`;
    case 'DROP':
      return `analogRead(_S_${n})/10.24`;
    case 'PULSE':
      return `analogRead(_SensorPin_${n})`;
    case 'MOISTURE':
      return `analogRead(_moisturePin_${n})/10.24`;
    case 'MOTION':
      return `digitalRead(_output_${n})`;
    case 'HUMIDITY':
      return expr.mode === 'TEMPERATURE'
        ? `_dht_${n}.readTemperature()`
        : `_dht_${n}.readHumidity()`;
    case 'INFRARED':
      if (expr.mode === 'PRESENCE') {
        declare(IR_PRESENCE_HELPER);
        return '_getIRPresence()';
      }
      declare(IR_VALUE_HELPER);
      return '_getIRValue()';
    case 'RFID':
      if (expr.mode === 'PRESENCE') return `_mfrc522_${n}.PICC_IsNewCardPresent()`;
      declare(RFID_HELPER);
      return `_readRFIDData(_mfrc522_${n})`;
    default:
      return undefined;
  }
}

/** The C++ code that reads the pin that the program configured as an input. */
export function arduinoPinRead(expr: PinReadExpr): string {
  const pin = `_input_${safeIdentifier(expr.pin)}`;
  switch (expr.mode) {
    case 'ANALOG':
      return `analogRead(${pin})`;
    case 'PULSEHIGH':
      return `pulseIn(${pin}, HIGH)`;
    case 'PULSELOW':
      return `pulseIn(${pin}, LOW)`;
    default:
      return `digitalRead(${pin})`;
  }
}

/** Whether the configured part `name` is an RGB LED. */
export function isArduinoRgbLed(config: ConfigurationModel, name: string): boolean {
  return parts(config).some((c) => c.name === name && isOfType(c, ['RGBLED']));
}

/** The kind of display that the configured part `name` is, if it is one. */
export function arduinoDisplay(
  config: ConfigurationModel,
  name: string | undefined,
): 'LCD' | 'OLED' | undefined {
  const displays = parts(config).filter((c) => isOfType(c, ['LCD', 'LCDI2C', 'OLEDSSD1306I2C']));
  const display = displays.find((c) => c.name === name);
  if (!display) return undefined;
  return isOfType(display, ['OLEDSSD1306I2C']) ? 'OLED' : 'LCD';
}
