import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoProgram } from '../index.js';
import {
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const manifest = getRequiredPlatformManifest('uno');

const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/ardu');

/** Reads the legacy program `file` and migrates it to the Uno. */
function migrate(file: string): ReturnType<typeof migrateLegacyXml> {
  return migrateLegacyXml(fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8'), manifest.id);
}

describe('the configurations of the legacy Arduino programs', () => {
  it('keeps the pins of every component', () => {
    const components = Object.values(migrate('sensors_1.xml').configuration.components);
    const pins = Object.fromEntries(
      components.map((c) => [c.name, [c.componentType, c.connections]]),
    );
    expect(pins).toMatchObject({
      S_UP: ['DIGITALOUT', { PORT: '1' }],
      P2: ['POTENTIOMETER', { PORT: 'A2' }],
      L3: ['HUMIDITY', { PORT: '2' }],
      R: ['RFID', { RST: '9', SDA: '10' }],
      T: ['KEYS', { PORT: '3' }],
      U: ['ULTRASONIC', { TRIG: '12', ECHO: '6' }],
      T3: ['DROP', { PORT: 'A4' }],
    });
    expect(components.find((c) => c.name === 'S_UP')?.properties.PIN_PULL).toBe('PIN_PULL_UP');
  });

  it('keeps the addresses of the I2C displays', () => {
    const components = Object.values(migrate('action.xml').configuration.components);
    const address = (type: string) => components.find((c) => c.componentType === type)?.properties;
    expect(address('LCDI2C')).toEqual({ ADDRESS: '0x27' });
    expect(address('OLEDSSD1306I2C')).toEqual({ ADDRESS: '0x3D' });
  });
});

describe('the legacy Arduino programs', () => {
  const files = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));
  it.each(files)('validates every block of %s', (file) => {
    const migrated = migrate(file);
    const configuration = { ...migrated.configuration, robot: manifest.id };
    const program = parseBlocklyWorkspaceToAst(migrated.programWorkspace, manifest.id);
    const { diagnostics } = validateProgramAgainstConfiguration(program, configuration, manifest);
    expect(diagnostics).toEqual([]);
  });

  it.each(files)('translates %s as the legacy lab', (file) => {
    const migrated = migrate(file);
    const configuration = { ...migrated.configuration, robot: manifest.id };
    const program = parseBlocklyWorkspaceToAst(migrated.programWorkspace, manifest.id);
    const code = generateTargetSourceCode(program, configuration, manifest);
    for (const line of LEGACY_LINES[file] ?? []) expect(code).toContain(line);
  });
});

/**
 * Lines of the legacy lab's C++ code of its Arduino test programs, which the lab's code has too.
 * The lab includes the libraries by their headers' names, with its own I2C LCD library, declares
 * the OLED and the DHT sensor without macros, and keeps colours in 32 bits.
 */
const LEGACY_LINES: Readonly<Record<string, readonly string[]>> = {
  'action.xml': [
    '#include <Servo.h>',
    '#include <lcd_i2c.h>',
    '#include <Adafruit_SSD1306.h>',
    '#include <Stepper.h>',
    'int _led_red_R2 = 5;',
    'int _buzzer_S3 = 11;',
    'int _output_A = 0;',
    'int _relay_R = 6;',
    'Servo _servo_S;',
    'LiquidCrystal_I2C _lcd_L3(0x27, 16, 2);',
    'int _led_L = LED_BUILTIN;',
    'Adafruit_SSD1306 _lcd_O(128, 64, &Wire, 4);',
    'Stepper _stepper_S2(_SPU_S2, 1, 4, 2, 12);',
    '_servo_S.write(___n);',
    '_stepper_S2.setSpeed(___n);',
    '_stepper_S2.step(_SPU_S2*(___n));',
    'digitalWrite(_relay_R, LOW);',
    'digitalWrite(_relay_R, HIGH);',
    '_lcd_L3.setCursor(___n,___n);',
    '_printToDisplay(_lcd_L3, ___s);',
    '_lcd_L3.clear();',
    '_lcd_O.setCursor(0,1);',
    '_lcd_O.clearDisplay();',
    '_lcd_O.display();',
    'tone(_buzzer_S3, ___n, ___n);',
    'digitalWrite(_led_L, HIGH);',
    'analogWrite(_led_red_R2, RCHANNEL(___c));',
    'analogWrite(_led_blue_R2, 0);',
    'digitalWrite(_output_A, (int)___n);',
    'analogWrite(_output_A2, (int)___n);',
    'pinMode(_led_red_R2, OUTPUT);',
    'pinMode(_relay_R, OUTPUT);',
    '_servo_S.attach(7);',
    '_lcd_L3.begin();',
    '_lcd_O.begin(SSD1306_SWITCHCAPVCC, 0x3D);',
    '_lcd_O.setTextColor(SSD1306_WHITE);',
  ],
  'action_display.xml': [
    'LiquidCrystal _lcd_lcd1602(12, 11, 5, 4, 3, 2);',
    'pinMode(_led_L, OUTPUT);',
    '_lcd_lcd1602.begin(16, 2);',
    '_lcd_lcd1602.setCursor(0,0);',
    '_printToDisplay(_lcd_lcd1602, ___s);',
    '_lcd_lcd1602.clear();',
  ],
  'sensors_1.xml': [
    '#include <DHT.h>',
    '#include <IRremote.hpp>',
    '#include <MFRC522.h>',
    'int _input_S_UP = 1;',
    'int _output_P2 = A2;',
    'DHT _dht_L3(2, DHT11);',
    'MFRC522 _mfrc522_R(10, 9);',
    'int _taster_T = 3;',
    'int _TMP36_T2 = A1;',
    'int _S_T3 = A4;',
    'Serial.println(analogRead(_input_S2));',
    'Serial.println(digitalRead(_input_S_UP));',
    'Serial.println(digitalRead(_taster_T));',
    'Serial.println(digitalRead(_output_B));',
    'Serial.println(analogRead(_output_L2)/10.24);',
    'Serial.println(_getIRValue());',
    'Serial.println(_dht_L3.readHumidity());',
    'Serial.println(map(analogRead(_TMP36_T2), 0, 410, -50, 150));',
    'Serial.println(analogRead(_S_T3)/10.24);',
    'Serial.println(analogRead(_SensorPin_P));',
    'Serial.println(((double)analogRead(_output_P2))*5/1024);',
    'Serial.println(_getUltrasonicDistance(_trigger_U, _echo_U));',
    'Serial.println(_readRFIDData(_mfrc522_R));',
    'Serial.println(_mfrc522_R.PICC_IsNewCardPresent());',
    '_getIRPresence()',
    '_dht_L3.readTemperature()',
    'pinMode(_input_S_UP, INPUT_PULLUP);',
    'pinMode(_output_B, INPUT);',
    '_dht_L3.begin();',
    'IrReceiver.begin(11, ENABLE_LED_FEEDBACK);',
    '_mfrc522_R.PCD_Init();',
    'pinMode(_trigger_U, OUTPUT);',
    'pinMode(_echo_U, INPUT);',
    'pinMode(_input_S2, INPUT);',
  ],
  'sensors_2.xml': [
    'int _moisturePin_M = A0;',
    'Serial.println(analogRead(_moisturePin_M)/10.24);',
  ],
  'text_colours_functions.xml': [
    'analogWrite(_led_red_R, 0xcc);',
    'analogWrite(_led_green_R, 0x66);',
  ],
};

describe('the Arduino C++ code', () => {
  const program: NepoProgram = {
    robot: 'uno',
    startMeta: { blockId: 'start', blockType: 'robControls_start' },
    globalVariables: [],
    methods: [],
    mainStatements: [],
  };
  const part = (name: string, componentType: string, connections: Record<string, string>) => ({
    id: name,
    name,
    componentType,
    isBuiltin: false,
    connections,
    properties: {},
  });

  it('moves the IR receiver off the timer of tone()', () => {
    const configuration: ConfigurationModel = {
      robot: 'uno',
      components: {
        B: part('B', 'BUZZER', { PORT: '5' }),
        I: part('I', 'INFRARED', { PORT: '11' }),
      },
    };
    const code = generateTargetSourceCode(program, configuration, manifest);
    expect(code).toContain('#define IR_USE_AVR_TIMER1\n#include <IRremote.hpp>');
  });

  it('emits start block statements in loop() and setup/globals in setup()', () => {
    const withBody: NepoProgram = {
      ...program,
      globalVariables: [
        {
          meta: { blockId: 'gv', blockType: 'robGlobalVariables_declare' },
          name: 'count',
          varType: 'NUMBER',
          value: { kind: 'NumConst', meta: { blockId: 'n', blockType: 'math_number' }, value: 0 },
        },
      ],
      mainStatements: [
        {
          kind: 'SerialWriteActionStmt',
          meta: { blockId: 'p', blockType: 'robActions_serial_print' },
          value: {
            kind: 'StringConst',
            meta: { blockId: 's', blockType: 'text' },
            value: 'hello',
          },
        },
      ],
    };
    const configuration: ConfigurationModel = { robot: 'uno', components: {} };
    const code = generateTargetSourceCode(withBody, configuration, manifest);
    const setupBody = code.slice(code.indexOf('void setup()'), code.indexOf('void loop()'));
    const loopBody = code.slice(code.indexOf('void loop()'));
    expect(setupBody).toContain('Serial.begin(9600);');
    expect(setupBody).toContain('___count = 0;');
    expect(setupBody).not.toContain('Serial.println(String("hello"));');
    expect(loopBody).toContain('    Serial.println(String("hello"));');
  });

  it('unwraps a top-level forever loop into loop() without an extra while', () => {
    const printHello: NepoProgram['mainStatements'][number] = {
      kind: 'SerialWriteActionStmt',
      meta: { blockId: 'p', blockType: 'robActions_serial_print' },
      value: {
        kind: 'StringConst',
        meta: { blockId: 's', blockType: 'text' },
        value: 'hello',
      },
    };
    const withLoop: NepoProgram = {
      ...program,
      mainStatements: [
        {
          kind: 'RepeatStmt',
          meta: { blockId: 'loop', blockType: 'robControls_loopForever' },
          mode: 'FOREVER',
          statements: [printHello],
        },
      ],
    };
    const configuration: ConfigurationModel = { robot: 'uno', components: {} };
    const code = generateTargetSourceCode(withLoop, configuration, manifest);
    const loopBody = code.slice(code.indexOf('void loop()'));
    expect(loopBody).toContain('    Serial.println(String("hello"));');
    expect(loopBody).not.toContain('while ( true )');
  });
});
