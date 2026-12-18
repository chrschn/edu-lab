/**
 * The robot manifest: everything the lab knows about one robot platform, in one data structure.
 *
 * The lab has no robot-specific code paths. Every part of it asks the robot's
 * {@link RobotPluginManifest} what to do, so adding a robot means writing a manifest, and changing
 * how a robot behaves means changing its data. This file defines the schema; the manifests
 * themselves live in `packages/platforms/src/manifests/`, one file per robot family, and
 * `config/platforms.json` decides per deployment which of them are visible, hidden or disabled.
 *
 * A manifest describes the robot along the path a program takes, and each step reads its part:
 *
 * - **Identity**: `id`, `group`, `displayName` and `announcement` name the robot in the robot
 *   selector, and the API's `/api/init` serves the visible manifests to the web app.
 * - **Hardware and configuration**: the {@link HardwareCatalogue} lists the robot's connectors,
 *   with the capabilities they provide, and the component types users can configure, with the
 *   connection slots they need. {@link PresetConfiguration}s are ready-made configurations, and
 *   `configurationStyle` says how users edit them. The configuration editor offers only components
 *   and connectors that fit, the configuration validator checks them, and the legacy importer maps
 *   old configuration XML onto them.
 * - **Toolbox and language**: `programmingBlocks` places each block in a tier and category, with an
 *   {@link BlockAvailabilityRule} that ties it to configured components, a drive or an extension.
 *   The toolbox shows only the blocks that the current configuration allows, and the validator
 *   reports placed blocks that it no longer allows instead of deleting them. `dataTypes`,
 *   `customCategories` and the supported and built-in extensions complete the language.
 * - **Code generation**: `targetLanguage` selects the generator, and the {@link CodegenProfile}
 *   names the runtime the generated code calls, plus the data in which robots of that runtime
 *   differ, such as pin names or on-board LEDs. Generators and their checks of which blocks a robot
 *   supports read only this profile, never the robot ID.
 * - **Compiling and transfer**: `compilerFamily`, `sourceExtension` and `binaryExtension` tell the
 *   compiler workers how to build the program, and the {@link TransportDescriptor}s tell the
 *   browser drivers how to bring it onto the robot.
 * - **Simulation**: `hasSimulation`, `kinematics`, the chassis SVG with its anchor contract, the
 *   floor backgrounds and the front `robotView` tell the simulator how to draw and move the robot
 *   and its sensors.
 *
 * Because all of these read the same manifest, they stay consistent: a component that the
 * configuration offers has blocks in the toolbox, generated code for it, and a sensor in the
 * simulation. Tests check the manifests against this schema and against each other, e.g. that every
 * toolbox block has a parser and every runtime matches the target language.
 */
import { z } from 'zod';
import { ROBOT_IDS } from './robots.js';
import { NnActivationSchema } from './neural_network.js';

/** The standard toolbox categories. */
export const StandardCategorySchema = z.enum([
  'ACTION',
  'SENSORS',
  'CONTROL',
  'LOGIC',
  'MATH',
  'TEXT',
  'LISTS',
  'COLOUR',
  'IMAGE',
  'VARIABLES',
  'FUNCTIONS',
  'MESSAGES',
  'NETWORK',
  'PIN',
  'NN',
]);
export type StandardCategory = z.infer<typeof StandardCategorySchema>;

/** A standard category, or one defined by a robot or extension (e.g. `'CALLIBOT'`). */
export const CategoryIdSchema = z.union([StandardCategorySchema, z.string().min(1)]);
export type CategoryId = z.infer<typeof CategoryIdSchema>;

/** A category defined by a robot or extension. */
export const CustomCategoryDefSchema = z.object({
  id: z.string().min(1),
  nameI18nKey: z.string(),
  colour: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  icon: z.string().optional(),
  order: z.number().int().default(100),
});
export type CustomCategoryDef = z.infer<typeof CustomCategoryDefSchema>;

/** Capabilities of connectors, matched against what connection slots require. */
export const CapabilitySchema = z.enum([
  'ai',
  'analog',
  'callibot-infrared',
  'callibot-key',
  'callibot-led',
  'callibot-motor',
  'callibot-rgbled',
  'callibot-servo',
  'callibot-ultrasonic',
  'counter',
  'di',
  'digital',
  'dq',
  'encoder',
  'encoder-motor',
  'grove',
  'i2c',
  'input',
  'joycar-infrared',
  'joycar-motor',
  'joycar-rgbled',
  'joycar-ultrasonic',
  'key',
  'led',
  'led-builtin',
  'lpf2',
  'motor',
  'output',
  'pad',
  'pwm',
  'rj25',
  'sensor',
  'servo',
  'usb',
  'wedo',
]);
export type Capability = z.infer<typeof CapabilitySchema>;

/** Component types that robots can configure. */
export const ComponentTypeSchema = z.enum([
  'ACCELEROMETER',
  'ANALOGIN',
  'ANALOGOUT',
  'APDS9960',
  'BALLDETECTOR',
  'BRICKLIGHT',
  'BUZZER',
  'CALLIBOT',
  'CAMERA',
  'COLOR',
  'COLORDETECTOR',
  'COMPASS',
  'DIFFERENTIALDRIVE',
  'DIGITALIN',
  'DIGITALOUT',
  'DISPLAY',
  'DROP',
  'ENCODER',
  'ENVIRONMENTAL',
  'FOURDIGITDISPLAY',
  'GESTURE',
  'GYRO',
  'HTS221',
  'HT_COLOR',
  'HUMIDITY',
  'I2C_BUS',
  'IMU',
  'INDUCTIVE',
  'INFRARED',
  'IR_TRANSCEIVER',
  'IRSEEKER',
  'JOYSTICK',
  'KEYS',
  'LCD',
  'LCDI2C',
  'LED',
  'LEDBAR',
  'LEDMATRIX',
  'LIGHT',
  'LINEDETECTOR',
  'LOGOTOUCH',
  'LPS22HB',
  'LSM9DS1',
  'MBUILD',
  'MOISTURE',
  'MOTION',
  'MOTIONDETECTOR',
  'MOTOR',
  'ODOMETRY',
  'OLEDSSD1306I2C',
  'OMNIDRIVE',
  'OPTICAL',
  'PHOTOTRANSISTOR',
  'POTENTIOMETER',
  'PULSE',
  'QUADRGB',
  'RELAY',
  'RFID',
  'RGBLED',
  'SERVO',
  'SOUND',
  'SPEAKER',
  'STEPMOTOR',
  'TCS3472',
  'TEMPERATURE',
  'TOUCH',
  'ULTRASONIC',
  'WEDO',
]);
export type ComponentType = z.infer<typeof ComponentTypeSchema>;

/** Keys of the connections of a component, e.g. `PORT` or `TRIG` and `ECHO`. */
export const ConnectionKeySchema = z.enum([
  'BK',
  'BLUE',
  'D4',
  'D5',
  'D6',
  'D7',
  'E',
  'ECHO',
  'GREEN',
  'IN1',
  'IN2',
  'IN3',
  'IN4',
  'MOTOR_FL',
  'MOTOR_FR',
  'MOTOR_L',
  'MOTOR_R',
  'MOTOR_RL',
  'MOTOR_RR',
  'PORT',
  'PORTL',
  'PORTR',
  'RED',
  'RS',
  'RST',
  'SDA',
  'TRIG',
  'WH',
]);
export type ConnectionKey = z.infer<typeof ConnectionKeySchema>;

/** Optional Blockly extensions: neural networks and MakeCode (`pxt`) packages. */
export const ExtensionIdSchema = z.enum(['nn', 'pxt']);
export type ExtensionId = z.infer<typeof ExtensionIdSchema>;

/** Optional abilities of a robot that its runtime doesn't imply. */
export const CodegenFeatureSchema = z.enum([
  /** Sets the speaker volume. */
  'volume',
  /** Reads the speaker volume. */
  'volume-reading',
  /** Plays the sounds that `soundFiles` lists for the runtime on its buzzer or speaker. */
  'sound-files',
  /** Plays them on the controller's own loudspeaker, which is not a component. */
  'controller-sounds',
  /** Plays the sound expressions of micro:bit V2 and Calliope mini V3, besides melodies. */
  'sound-expressions',
  /** Speaks text on the speaker, in a language the program sets. */
  'speech',
  /** Turns the speaker on and off. */
  'speaker-switch',
  /** Stops a motor either floating or braking. */
  'motor-stop-mode',
  /** Reads and changes the power of a single motor. */
  'motor-power',
  /** Shows the predefined pictures of the EV3 display instead of 5x5 images. */
  'ev3-pictures',
  /** Shows text at a column and row of the display. */
  'text-position',
  /** Sends text messages to other robots over Bluetooth connections. */
  'bluetooth',
  /** Runs motors and drives either regulated, at their speed, or unregulated, at their power. */
  'motor-regulation',
  /** Stops the drive either coasting or braking. */
  'drive-stop-mode',
  /** Reads the hub's tilt about each axis and gestures such as tapping or shaking. */
  'imu-gestures',
  /** Reads the tilt about x and y and the gestures of a hub with an accelerometer, but no gyro. */
  'hub-tilt',
  /** Reads the colour sensor's ambient light and the red, green and blue channels. */
  'colour-channels',
  /** Reads the colour sensor's ambient light and its red, green and blue values as a list. */
  'colour-rgb',
  /** Reads the relative distance that the colour sensor measures by infrared, besides the channels. */
  'colour-distance',
  /** Reads the infrared sensor's distance and seeks IR beacons, instead of seeing lines. */
  'infrared-beacon',
  /** Reads which buttons of the IR remote are pressed, on each of its channels. */
  'infrared-remote',
  /** Reads the force on a touch sensor, besides whether it is pressed. */
  'touch-force',
  /** Reads how far a motor's wheel turned, in cm. */
  'encoder-distance',
  /** Shows images and animations of them on an LED matrix. */
  'matrix-images',
  /** Names the LED matrix module of a display block by its port. */
  'matrix-ports',
  /** Resets the angle of a motor's encoder and the heading of the gyro. */
  'sensor-resets',
  /** Dims the whole LED matrix, whatever it shows. */
  'display-brightness',
  /** Reads the builtin sensors of a microcontroller board. */
  'board-sensors',
  /** Lights the LEDs of a multi-LED component one by one, e.g. those of the Calliope mini V3. */
  'led-slots',
  /** Casts numbers to texts or characters and texts or characters to numbers. */
  'type-casts',
  /** Sends and receives messages over the board's radio, e.g. between Calliope minis. */
  'radio',
  /** Runs two motors at their own speeds with one block, and stops all motors with one. */
  'motor-pair',
  /** Turns the LED matrix off, so that its pins are free for other uses, and on again. */
  'display-switch',
  /** Drives the Calliope mini's add-on modules: Grove modules and the Motion Kit. */
  'calliope-addons',
  /** Reads whether the left or the right sensor of a line follower sees a line. */
  'line-sides',
  /** Runs motion blocks for a time in ms, as robots without wheel encoders, e.g. the mBot, do. */
  'timed-motors',
  /** Drives parts wired to an Arduino board's pins: named displays, steppers, relays, sensors. */
  'wired-parts',
  /** Reads the ambient infrared light and the light of its own IR LED that obstacles reflect. */
  'infrared-reflection',
  /** Sends and receives codes from 0 to 255 by infrared light, e.g. between ROB3RTAs. */
  'infrared-codes',
  /** Remembers a whole number, which the robot keeps when it is switched off. */
  'number-memory',
  /** Reads the number of the robot's code pad. */
  'code-pad',
  /** Turns its one-colour LEDs on and off with their own block. */
  'white-leds',
]);
export type CodegenFeature = z.infer<typeof CodegenFeatureSchema>;

/** When a block is offered in the toolbox and valid in a program. */
export const BlockAvailabilityRuleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('always'),
  }),
  z.object({
    kind: z.literal('requiresComponent'),
    componentTypes: z.array(ComponentTypeSchema).min(1),
    minCount: z.number().int().positive().default(1),
  }),
  z.object({
    kind: z.literal('requiresDifferentialDrive'),
  }),
  /** The robot has an LED matrix, as its robot view's `matrix` describes, of `size` if given. */
  z.object({
    kind: z.literal('requiresLedMatrix'),
    size: z
      .object({ rows: z.number().int().positive(), columns: z.number().int().positive() })
      .optional(),
  }),
  z.object({
    kind: z.literal('requiresExtension'),
    extensionId: ExtensionIdSchema,
  }),
]);
export type BlockAvailabilityRule = z.infer<typeof BlockAvailabilityRuleSchema>;

/** The toolbox level: beginners see fewer blocks, experts all of them. */
export const TierSchema = z.enum(['beginner', 'expert']);
export type Tier = z.infer<typeof TierSchema>;

/** A block in the toolbox of a tier; the expert tier groups blocks by `subcategory`. */
export const BlockPlacementSchema = z.object({
  blockType: z.string().min(1),
  tier: TierSchema,
  category: CategoryIdSchema,
  subcategory: z.string().optional(),
  availabilityRule: BlockAvailabilityRuleSchema,
  /** Offered only if the robot's code generation has this feature. */
  codegenFeature: CodegenFeatureSchema.optional(),
  /** Not offered if the robot's code generation has one of these features, whose blocks replace it. */
  unlessCodegenFeatures: z.array(CodegenFeatureSchema).optional(),
  /** Not offered if the robot has an LED matrix, whose blocks replace it. */
  unlessLedMatrix: z.boolean().optional(),
  defaultFields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  defaultInputs: z.record(z.string(), z.unknown()).optional(),
});
export type BlockPlacement = z.infer<typeof BlockPlacementSchema>;

/** A component of a robot configuration. */
export const ConfigComponentInstanceSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  /** Not a `ComponentType`: legacy XML may contain unknown types, which are kept and reported. */
  componentType: z.string().min(1).max(64),
  isBuiltin: z.boolean().default(false),
  connections: z.partialRecord(ConnectionKeySchema, z.string().max(64)).default({}),
  properties: z
    .record(z.string().max(64), z.union([z.string().max(120), z.number(), z.boolean()]))
    .default({}),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
});
export type ConfigComponentInstance = z.infer<typeof ConfigComponentInstanceSchema>;

/** The hardware configuration of a robot. */
export const ConfigurationModelSchema = z.object({
  robot: z.enum(ROBOT_IDS),
  presetId: z.string().max(64).optional(),
  wheelDiameterCm: z.number().positive().optional(),
  trackWidthCm: z.number().positive().optional(),
  components: z
    .record(z.string().max(64), ConfigComponentInstanceSchema)
    .refine((components) => Object.keys(components).length <= 64, 'Too many components'),
  customData: z.record(z.string().max(64), z.unknown()).optional(),
});
export type ConfigurationModel = z.infer<typeof ConfigurationModelSchema>;

/** Element IDs that a chassis SVG must contain. */
export const SvgAnchorContractSchema = z.object({
  chassis: z.string().min(1),
  wheelLeft: z.string().optional(),
  wheelRight: z.string().optional(),
  wheelFrontLeft: z.string().optional(),
  wheelFrontRight: z.string().optional(),
  wheelRearLeft: z.string().optional(),
  wheelRearRight: z.string().optional(),
  display: z.string().optional(),
  leds: z.record(z.string(), z.string()).default({}),
  pins: z.record(z.string(), z.string()).default({}),
  /** The SVG elements to show, by component type and number of configured sensors. */
  sensorMounts: z
    .partialRecord(
      ComponentTypeSchema,
      z.object({
        candidates: z.array(z.string()).min(1),
        cardinalityMap: z.record(z.string(), z.array(z.string())),
      }),
    )
    .default({}),
});
export type SvgAnchorContract = z.infer<typeof SvgAnchorContractSchema>;

/** A chassis SVG in `assets/robot_chassis/`, with the IDs it must contain (see `validate:svg`). */
export const ChassisSvgAssetSchema = z.object({
  file: z.string().min(1),
  ids: SvgAnchorContractSchema,
});
export type ChassisSvgAsset = z.infer<typeof ChassisSvgAssetSchema>;

/** Floor images of the simulation, registered in `SIM_BACKGROUNDS`. */
export const SimBackgroundIdSchema = z.enum([
  'simple',
  'simple_small',
  'simple_edison',
  'draw',
  'roberta',
  'rescue',
  'blank',
  'math',
  'square',
  'maze',
]);
export type SimBackgroundId = z.infer<typeof SimBackgroundIdSchema>;

/** Element that takes the LED's color while it is lit. */
export const RobotViewLedSchema = z.object({
  port: z.string().min(1),
  elementId: z.string().min(1),
  /** One LED of a multi-LED component, which programs can address by this slot. */
  slot: z.string().min(1).optional(),
  /** The light of an LED with one colour, which programs only turn on and off. */
  color: z.string().min(1).optional(),
});
export type RobotViewLed = z.infer<typeof RobotViewLedSchema>;

/** Presses all `ports` together, e.g. A and B. */
export const RobotViewKeySchema = z.object({
  ports: z.array(z.string().min(1)).min(1),
  elementId: z.string().min(1),
});
export type RobotViewKey = z.infer<typeof RobotViewKeySchema>;

/** Pin that can be touched on the board, e.g. `0` or the `LOGO`. */
export const RobotViewPinSchema = z.object({
  port: z.string().min(1),
  elementId: z.string().min(1),
  /** Ground pin is highlighted along with one of `elementId`. */
  groundElementId: z.string().min(1).optional(),
});
export type RobotViewPin = z.infer<typeof RobotViewPinSchema>;

/** Rows and columns of an LED matrix. */
export interface MatrixSize {
  rows: number;
  columns: number;
}

/** Group with one element child per LED (the part that lights up), in any order. */
export const RobotViewMatrixSchema = z.object({
  elementId: z.string().min(1),
  // The image block names its pixels `P<column><row>` with one hex digit each.
  rows: z.number().int().positive().max(16),
  columns: z.number().int().positive().max(16),
  /** Colors of lit LEDs by brightness 1..9, at index brightness − 1. */
  colors: z.array(z.string()).length(9),
  dimmable: z.boolean(),
});
export type RobotViewMatrix = z.infer<typeof RobotViewMatrixSchema>;

/** `<g>` that the text is written into, one `<text>` per line. */
export const RobotViewDisplaySchema = z.object({
  elementId: z.string().min(1),
  lineHeight: z.number().positive(),
  pictures: z.record(z.string(), z.string()).optional(),
});
export type RobotViewDisplay = z.infer<typeof RobotViewDisplaySchema>;

/** Front view of a robot in the simulation, an SVG in `assets/robot_views/`. */
export const RobotViewSchema = z.object({
  file: z.string().min(1),
  name: z.string().min(1),
  matrix: RobotViewMatrixSchema.optional(),
  display: RobotViewDisplaySchema.optional(),
  leds: z.array(RobotViewLedSchema).optional(),
  keys: z.array(RobotViewKeySchema).optional(),
  pins: z.array(RobotViewPinSchema).optional(),
});
export type RobotView = z.infer<typeof RobotViewSchema>;

/** A named configuration of a robot, which may bring its own chassis SVG. */
export const PresetConfigurationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  nameI18nKey: z.string(),
  descriptionI18nKey: z.string().optional(),
  isDefault: z.boolean().default(false),
  chassis: ChassisSvgAssetSchema.optional(),
  configuration: ConfigurationModelSchema,
});
export type PresetConfiguration = z.infer<typeof PresetConfigurationSchema>;

/** Ways of transferring a program to a robot. */
export const TransportKindSchema = z.enum([
  'webusb-daplink',
  'webhid-daplink',
  'webserial-stk500',
  'webserial-progbob',
  'webserial-bossa',
  'webserial-esptool',
  'webserial-repl',
  'webserial-pybricks',
  'webble-pybricks',
  'webble-wedo',
  'webble-uart',
  'webaudio-edison',
  'token-daemon',
  'file-download',
  'sim-only',
]);
export type TransportKind = z.infer<typeof TransportKindSchema>;

/** The batteries a robot reports: a rechargeable Li-Ion pack, or anything else. */
export const BatteryTypeSchema = z.enum(['li-ion', 'unknown']);
export type BatteryType = z.infer<typeof BatteryTypeSchema>;

/** The baud rate at which the generated Arduino-style C++ programs print, and the lab reads. */
export const ARDUINO_SERIAL_BAUD_RATE = 9600;

/** The baud rate at which the programs of the Calliope and the micro:bit print, their default. */
export const MBED_SERIAL_BAUD_RATE = 115_200;

/** The STK500v1 bootloader of an AVR board, which the browser flashes programs with. */
export const Stk500BootloaderSchema = z.object({
  /** The baud rate it talks at. */
  baudRate: z.number().int().positive(),
  /** The three signature bytes of the microcontroller. */
  signature: z.tuple([z.number().int(), z.number().int(), z.number().int()]),
  /** The flash page size in bytes. */
  pageSize: z.number().int().positive(),
  /** The flash that programs may use, below the bootloader. */
  flashBytes: z.number().int().positive(),
});
export type Stk500Bootloader = z.infer<typeof Stk500BootloaderSchema>;

/** An AVR microcontroller that an STK500v2 ISP programmer (the ProgBob) flashes directly. */
export const IspTargetSchema = z.object({
  /** The three signature bytes of each variant of the microcontroller that the robot may have. */
  signatures: z.array(z.tuple([z.number().int(), z.number().int(), z.number().int()])).min(1),
  /** The flash page size in bytes. */
  pageSize: z.number().int().positive(),
  /** The whole flash, as there is no bootloader. */
  flashBytes: z.number().int().positive(),
});
export type IspTarget = z.infer<typeof IspTargetSchema>;

export const TransportDescriptorSchema = z.object({
  kind: TransportKindSchema,
  labelI18nKey: z.string(),
  usbFilters: z
    .array(
      z.object({
        vendorId: z.number().int(),
        productId: z.number().int().optional(),
      }),
    )
    .optional(),
  bleServiceUuids: z.array(z.string()).optional(),
  /** The RFCOMM services of devices that also connect over Bluetooth as a serial port. */
  bluetoothServiceClassIds: z.array(z.string()).optional(),
  baudRate: z.number().int().positive().optional(),
  boardFqbn: z.string().optional(),
  supportsInterrupt: z.boolean().optional(),
  /** The device runs programs sent to its MicroPython raw REPL, as SPIKE hubs with LEGO firmware. */
  rawRepl: z.boolean().optional(),
  /** A Python module that only a supported firmware of the device has. */
  firmwareModule: z.string().optional(),
  /** The device's battery, and a Python expression that reads its voltage in mV. */
  battery: z.object({ type: BatteryTypeSchema, millivolts: z.string() }).optional(),
  /** A page that explains how to give the user access to the device on Linux. */
  linuxAccessUrl: z.url().optional(),
  /** The bootloaders a board may have, for `webserial-stk500`: the first one that answers wins. */
  stk500: z.array(Stk500BootloaderSchema).min(1).optional(),
  /** The microcontroller that `webserial-progbob` programs. */
  isp: IspTargetSchema.optional(),
  /** For `sim-only`: the robots that its programs can be converted to, to run them on hardware. */
  convertTo: z.array(z.enum(ROBOT_IDS)).min(1).optional(),
});
export type TransportDescriptor = z.infer<typeof TransportDescriptorSchema>;

/** Voltages of an empty and a full battery, in volts. */
export const VoltageRangeSchema = z
  .object({ empty: z.number().positive(), full: z.number().positive() })
  .refine((range) => range.full > range.empty, 'full must be above empty');
export type VoltageRange = z.infer<typeof VoltageRangeSchema>;

/** Language of the generated code. */
export const TargetLanguageSchema = z.enum(['python', 'cpp', 'json']);
export type TargetLanguage = z.infer<typeof TargetLanguageSchema>;

/**
 * The library or firmware API that generated code calls. Robots with the same runtime get the same
 * code, apart from the data in their {@link CodegenProfile}.
 */
export const CodegenRuntimeSchema = z.enum([
  // C++
  'calliope-mbed',
  'arduino',
  'mbot',
  'botnroll',
  'festo-esp32',
  'nibo',
  // Python
  'micropython-mbed',
  'pybricks',
  'pybricks-ev3',
  'pybricks-movehub',
  'spike',
  'ev3dev',
  'edison',
  'mbot2',
  'robotino',
  'txt4',
  // Stack machine bytecode
  'stack-machine',
]);
export type CodegenRuntime = z.infer<typeof CodegenRuntimeSchema>;

/** The target language of each runtime. */
export const CODEGEN_RUNTIME_LANGUAGES: Readonly<Record<CodegenRuntime, TargetLanguage>> = {
  'calliope-mbed': 'cpp',
  arduino: 'cpp',
  mbot: 'cpp',
  botnroll: 'cpp',
  'festo-esp32': 'cpp',
  nibo: 'cpp',
  'micropython-mbed': 'python',
  pybricks: 'python',
  'pybricks-ev3': 'python',
  'pybricks-movehub': 'python',
  spike: 'python',
  ev3dev: 'python',
  edison: 'python',
  mbot2: 'python',
  robotino: 'python',
  txt4: 'python',
  'stack-machine': 'json',
};

/** How code is generated for a robot. */
export const CodegenProfileSchema = z.object({
  runtime: CodegenRuntimeSchema,
  features: z.array(CodegenFeatureSchema).optional(),
  /** Python module with the board API (`micropython-mbed`). */
  boardModule: z.enum(['microbit', 'calliopemini']).optional(),
  /** Pin object names per configured pin, where they differ from `pin<number>`. */
  pinNames: z.record(z.string(), z.string()).optional(),
  /** Pin argument of `music` calls, if the speaker isn't on the default pin. */
  musicPin: z.string().optional(),
  /** On-board WS2812 RGB LEDs. */
  neopixel: z.object({ count: z.number().int().positive(), pin: z.number().int() }).optional(),
  /** GPIO that must be high to power the actuators. */
  powerEnablePin: z.number().int().optional(),
  /** GPIO per servo connector, where it differs from the connector name. */
  servoPins: z.record(z.string(), z.string()).optional(),
  /** GPIO of a servo without a configured connector. */
  defaultServoPin: z.string().optional(),
  /** The firmware has no floating point, so programs calculate with whole numbers only. */
  integersOnly: z.boolean().optional(),
  /** The robot of the `nibo` runtime, whose library has its own header and touch sensors. */
  nibo: z.enum(['bob3', 'rob3rta']).optional(),
});
export type CodegenProfile = z.infer<typeof CodegenProfileSchema>;

export const CompilerFamilySchema = z.enum([
  'none',
  'avr',
  'arm-esp32',
  'mbed-calliope',
  'mbed-hex-merge',
  'python-mpy',
  'python-zip',
]);
export type CompilerFamily = z.infer<typeof CompilerFamilySchema>;

/** File extension of the program as it is sent to the robot. */
export const BinaryExtensionSchema = z.enum([
  'hex',
  'bin',
  'zip',
  'mpy',
  'ft',
  'wav',
  'py',
  'json',
]);
export type BinaryExtension = z.infer<typeof BinaryExtensionSchema>;

/** Data types of NEPO variables, parameters, and return values, as stored in programs. */
export const DataTypeSchema = z.enum([
  'Number',
  'Boolean',
  'String',
  'Colour',
  'Image',
  'Array_Number',
  'Array_Boolean',
  'Array_String',
  'Array_Colour',
  'Array_Image',
  'Connection',
  'Array_Connection',
]);
export type DataType = z.infer<typeof DataTypeSchema>;

/** A socket, pin or onboard element that components are connected to. */
export const ConnectorSchema = z.object({
  /** Value stored in a component's connection, e.g. `'1'`, `'B'`, `'D13'`. */
  id: z.string().min(1),
  label: z.string().min(1),
  /** Translated label, which takes precedence over `label`. */
  labelI18nKey: z.string().optional(),
  kind: z.enum(['port', 'pin', 'onboard']),
  /** Capabilities, matched against the `requires` of connection slots. */
  provides: z.array(CapabilitySchema).min(1),
  /** Several components may use it, e.g. a bus. */
  shared: z.boolean().optional(),
  /** Names of the connector in legacy configuration XML, e.g. the brick input `S1`. */
  legacyIds: z.array(z.string().min(1)).optional(),
});
export type Connector = z.infer<typeof ConnectorSchema>;

/** A connection of a component type, labelled `CONNECTION_<key>` in the UI. */
export const ConnectionSlotSchema = z.object({
  /** Key in `ConfigComponentInstance.connections`. */
  key: ConnectionKeySchema,
  /** Field names of legacy configuration XML that hold this connection. */
  legacyKeys: z.array(z.string().min(1)).optional(),
  /** The connector must provide at least one of these. */
  requires: z.array(CapabilitySchema).optional(),
  /** Names the connector of a configured component of this type instead of taking one. */
  references: ComponentTypeSchema.optional(),
  default: z.string().optional(),
  /** Fixed by the hardware, so the UI does not offer a choice. */
  hidden: z.boolean().optional(),
  /** May stay unconnected, e.g. by a built-in part of the board that has no connector. */
  optional: z.boolean().optional(),
});
export type ConnectionSlot = z.infer<typeof ConnectionSlotSchema>;

/** Settings of a component besides its connections, named like the fields of legacy configuration blocks. */
export const ComponentPropertyKeySchema = z.enum([
  /** EV3 motors: `LARGE`, `MEDIUM`, or `OTHER` for any other power consumer. */
  'MOTOR_TYPE',
  'MOTOR_REGULATION',
  'MOTOR_REVERSE',
  /** The side of the robot that the motor drives, if any. */
  'MOTOR_DRIVE',
  /** TCS3472 colour sensors: the gain and the integration time of the measurement. */
  'GAIN',
  'I_TIME',
]);
export type ComponentPropertyKey = z.infer<typeof ComponentPropertyKeySchema>;

/** A value a component property can take, with the message key of its label. */
export const ComponentPropertyOptionSchema = z.object({
  // Stored as-is in configurations, so it keeps the spelling of the legacy field values.
  value: z.string().min(1),
  labelI18nKey: z.string().min(1),
});
export type ComponentPropertyOption = z.infer<typeof ComponentPropertyOptionSchema>;

/** A setting that every component of a type has, chosen from fixed values. */
export const ComponentPropertyDefSchema = z
  .object({
    key: ComponentPropertyKeySchema,
    labelI18nKey: z.string().min(1),
    options: z.array(ComponentPropertyOptionSchema).min(1),
    default: z.string().min(1),
  })
  .refine((def) => def.options.some((option) => option.value === def.default), {
    message: 'The default must be one of the options.',
  });
export type ComponentPropertyDef = z.infer<typeof ComponentPropertyDefSchema>;

/** A component type that can be configured, labelled `COMPONENT_<type>` in the UI. */
export const ComponentTypeDefSchema = z.object({
  type: ComponentTypeSchema,
  /** Category under which the configuration UI lists it. */
  group: StandardCategorySchema.optional(),
  /** Block types of legacy configuration XML for this component. */
  legacyBlockTypes: z.array(z.string().min(1)).optional(),
  slots: z.array(ConnectionSlotSchema).default([]),
  /** Part of the robot: preset configurations bring it, users can't add it. */
  builtin: z.boolean().optional(),
  maxCount: z.number().int().positive().optional(),
  /** Component types this component includes, so their blocks need no separate configuration. */
  parts: z.array(ComponentTypeSchema).optional(),
  /** Settings each component of the type has; configurations store all of them. */
  properties: z.array(ComponentPropertyDefSchema).optional(),
});
export type ComponentTypeDef = z.infer<typeof ComponentTypeDefSchema>;

/** The connectors of a robot and the component types that can be connected to them. */
export const HardwareCatalogueSchema = z.object({
  connectors: z.array(ConnectorSchema),
  componentTypes: z.array(ComponentTypeDefSchema),
  /** Component types that can't all be configured at once, e.g. because they share a timer. */
  conflicts: z.array(z.array(ComponentTypeSchema).min(2)).optional(),
});
export type HardwareCatalogue = z.infer<typeof HardwareCatalogueSchema>;

/** Everything the lab knows about a robot platform. */
export const RobotPluginManifestSchema = z.object({
  id: z.enum(ROBOT_IDS),
  group: z.string().min(1),
  displayName: z.string().min(1),
  announcement: z.enum(['none', 'beta', 'new']).default('none'),
  targetLanguage: TargetLanguageSchema,
  codegen: CodegenProfileSchema,
  sourceExtension: z.enum(['py', 'cpp', 'json']),
  binaryExtension: BinaryExtensionSchema,
  compilerFamily: CompilerFamilySchema,
  configurationStyle: z.enum(['new-visual', 'port-blocks', 'fixed']),
  hasSimulation: z.boolean(),
  supportsMultiSim: z.boolean().default(false),
  kinematics: z.enum(['differential', 'omnidrive', 'stationary', 'none']),
  /** Facts about the hardware that the AI chat buddy can't tell from the blocks, in English. */
  hardwareNotes: z.array(z.string().min(1)).optional(),
  supportedExtensions: z.array(ExtensionIdSchema).default([]),
  builtinExtensions: z.array(ExtensionIdSchema).optional(),
  nnActivations: z.array(NnActivationSchema).min(1).optional(),
  nnIntegersOnly: z.boolean().optional(),
  transports: z.array(TransportDescriptorSchema).min(1),
  chassis: ChassisSvgAssetSchema.optional(),
  simBackgrounds: z.array(SimBackgroundIdSchema).min(1).optional(),
  simStartPosCm: z.number().positive().optional(),
  robotView: RobotViewSchema.optional(),
  /**
   * Labels of built-in components in the blocks' port dropdowns, by component name, where the
   * name says too little: message references such as `%{BKY_PORT_EAR} %{BKY_LEFT}`.
   */
  portLabels: z.record(z.string(), z.string()).optional(),
  /** The simulation shows the robot view as a stationary board, unless the robot drives. */
  boardSimulation: z.boolean().optional(),
  customCategories: z.array(CustomCategoryDefSchema).default([]),
  hardware: HardwareCatalogueSchema.optional(),
  batteryVoltages: z.partialRecord(BatteryTypeSchema, VoltageRangeSchema).optional(),
  programmingBlocks: z.array(BlockPlacementSchema),
  dataTypes: z.array(DataTypeSchema).min(1),
  presetConfigurations: z.array(PresetConfigurationSchema).min(1),
});

export type RobotPluginManifest = z.infer<typeof RobotPluginManifestSchema>;
