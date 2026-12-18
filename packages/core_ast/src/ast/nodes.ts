import type { Ev3Picture } from '@edulab/platforms';
import type { NeuralNetwork, RobotId } from '@edulab/protocol';
import type { SpeechLanguage } from './speech_language.js';

/** The Blockly block a node comes from. */
export interface NepoSourceMeta {
  blockId: string;
  blockType: string;
  disabled?: boolean;
  comment?: string;
  collapsed?: boolean;
  inline?: boolean;
  position?: { x: number; y: number };
}

export type NepoDataType =
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'COLOUR'
  | 'IMAGE'
  | 'ARRAY_NUMBER'
  | 'ARRAY_STRING'
  | 'ARRAY_BOOLEAN'
  | 'ARRAY_COLOUR'
  | 'ARRAY_IMAGE'
  /** A Bluetooth connection to another robot. */
  | 'CONNECTION'
  | 'ARRAY_CONNECTION'
  | 'VOID'
  | 'ANY';

/** The types of radio messages. */
export type RadioDataType = Extract<NepoDataType, 'NUMBER' | 'BOOLEAN' | 'STRING'>;

/** What infrared messages carry: texts (the mBot) or codes from 0 to 255 (BOB3, ROB3RTA). */
export type IrDataType = Extract<NepoDataType, 'NUMBER' | 'STRING'>;

/** Where an image is shifted to. */
export type ImageShiftDirection = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

/** The directions of a Motion Kit motor; it stops when off. */
export type MotionKitDirection = 'FOREWARD' | 'BACKWARD' | 'OFF';

export interface NepoVarDecl {
  meta: NepoSourceMeta;
  name: string;
  varType: NepoDataType;
  value?: NepoExpr;
}

export interface NepoMethodParam {
  name: string;
  paramType: NepoDataType;
}

export interface NepoMethodDecl {
  meta: NepoSourceMeta;
  name: string;
  parameters: NepoMethodParam[];
  returnType: NepoDataType;
  statements: NepoStmt[];
  returnExpr?: NepoExpr;
}

export interface NepoProgram {
  robot: RobotId;
  startMeta: NepoSourceMeta;
  /** IDs of extra enabled start blocks when a workspace contains more than one. */
  duplicateStartBlockIds?: string[];
  neuralNetwork?: NeuralNetwork;
  globalVariables: NepoVarDecl[];
  methods: NepoMethodDecl[];
  /** Names of disabled functions, so they aren't in `methods`. */
  disabledMethodNames?: string[];
  mainStatements: NepoStmt[];
  arduinoLoopStatements?: NepoStmt[];
}

// ============================================================================
// Expressions (`NepoExpr`)
// ============================================================================

export type BinaryOp =
  | 'ADD'
  | 'MINUS'
  | 'MULTIPLY'
  | 'DIVIDE'
  | 'MOD'
  | 'POWER'
  | 'EQ'
  | 'NEQ'
  | 'LT'
  | 'LTE'
  | 'GT'
  | 'GTE'
  | 'AND'
  | 'OR';

export type UnaryOp = 'NEG' | 'NOT';

export type NepoExpr =
  | {
      kind: 'NumConst';
      meta: NepoSourceMeta;
      value: number;
    }
  | {
      kind: 'BoolConst';
      meta: NepoSourceMeta;
      value: boolean;
    }
  | {
      kind: 'StringConst';
      meta: NepoSourceMeta;
      value: string;
    }
  | {
      kind: 'ColorConst';
      meta: NepoSourceMeta;
      hexValue: string;
    }
  | {
      kind: 'RgbColorExpr';
      meta: NepoSourceMeta;
      r: NepoExpr;
      g: NepoExpr;
      b: NepoExpr;
      a?: NepoExpr;
    }
  | {
      kind: 'ImageConst';
      meta: NepoSourceMeta;
      grid: number[][];
      predefinedName?: string;
    }
  | {
      /** The image with each brightness b replaced by 9 - b. */
      kind: 'ImageInvertExpr';
      meta: NepoSourceMeta;
      image: NepoExpr;
    }
  | {
      /** The image moved by `count` pixels, rounded; negative ones move it the other way. */
      kind: 'ImageShiftExpr';
      meta: NepoSourceMeta;
      direction: ImageShiftDirection;
      image: NepoExpr;
      count: NepoExpr;
    }
  | {
      kind: 'NullConst';
      meta: NepoSourceMeta;
    }
  | {
      /** A value block the parser doesn't know, kept so that validation reports it. */
      kind: 'UnknownExpr';
      meta: NepoSourceMeta;
    }
  | {
      kind: 'MathConst';
      meta: NepoSourceMeta;
      constant: 'PI' | 'E' | 'GOLDEN_RATIO' | 'SQRT2' | 'SQRT1_2' | 'INFINITY';
    }
  | {
      kind: 'VarRef';
      meta: NepoSourceMeta;
      name: string;
    }
  | {
      kind: 'BinaryExpr';
      meta: NepoSourceMeta;
      op: BinaryOp;
      left: NepoExpr;
      right: NepoExpr;
    }
  | {
      kind: 'UnaryExpr';
      meta: NepoSourceMeta;
      op: UnaryOp;
      expr: NepoExpr;
    }
  | {
      /** `thenExpr` if `condition` holds, else `elseExpr`. */
      kind: 'TernaryExpr';
      meta: NepoSourceMeta;
      condition: NepoExpr;
      thenExpr: NepoExpr;
      elseExpr: NepoExpr;
    }
  | {
      kind: 'MathSingleExpr';
      meta: NepoSourceMeta;
      func:
        | 'ROOT'
        | 'ABS'
        | 'SIN'
        | 'COS'
        | 'TAN'
        | 'ASIN'
        | 'ACOS'
        | 'ATAN'
        | 'EXP'
        | 'LN'
        | 'LOG10'
        | 'ROUND'
        | 'ROUNDUP'
        | 'ROUNDDOWN'
        | 'SQUARE'
        | 'POW10';
      arg: NepoExpr;
    }
  | {
      kind: 'MathPropExpr';
      meta: NepoSourceMeta;
      prop: 'EVEN' | 'ODD' | 'PRIME' | 'WHOLE' | 'POSITIVE' | 'NEGATIVE' | 'DIVISIBLE_BY';
      arg1: NepoExpr;
      arg2?: NepoExpr;
    }
  | {
      kind: 'MathConstrainExpr';
      meta: NepoSourceMeta;
      value: NepoExpr;
      low: NepoExpr;
      high: NepoExpr;
    }
  | {
      kind: 'MathRandomIntExpr';
      meta: NepoSourceMeta;
      from: NepoExpr;
      to: NepoExpr;
    }
  | {
      kind: 'MathRandomFloatExpr';
      meta: NepoSourceMeta;
    }
  | {
      kind: 'MathOnListExpr';
      meta: NepoSourceMeta;
      op: 'SUM' | 'MIN' | 'MAX' | 'AVERAGE' | 'MEDIAN' | 'STD_DEV' | 'RANDOM';
      list: NepoExpr;
    }
  | {
      kind: 'TextJoinExpr';
      meta: NepoSourceMeta;
      items: NepoExpr[];
    }
  | {
      /** A number as a text, or as the character with that ASCII code. */
      kind: 'NumberCastExpr';
      meta: NepoSourceMeta;
      to: 'STRING' | 'CHAR';
      value: NepoExpr;
    }
  | {
      kind: 'TextToNumberExpr';
      meta: NepoSourceMeta;
      value: NepoExpr;
    }
  | {
      /** The ASCII code of the character at `index` (from 0) of `text`. */
      kind: 'CharCodeExpr';
      meta: NepoSourceMeta;
      text: NepoExpr;
      index: NepoExpr;
    }
  | {
      kind: 'ListCreateExpr';
      meta: NepoSourceMeta;
      itemType: NepoDataType;
      items: NepoExpr[];
    }
  | {
      kind: 'ListRepeatExpr';
      meta: NepoSourceMeta;
      itemType: NepoDataType;
      item: NepoExpr;
      count: NepoExpr;
    }
  | {
      kind: 'ListLengthExpr';
      meta: NepoSourceMeta;
      list: NepoExpr;
    }
  | {
      kind: 'ListIsEmptyExpr';
      meta: NepoSourceMeta;
      list: NepoExpr;
    }
  | {
      kind: 'ListGetIndexExpr';
      meta: NepoSourceMeta;
      op: 'GET' | 'GET_REMOVE';
      position: 'FROM_START' | 'FROM_END' | 'FIRST' | 'LAST' | 'RANDOM';
      list: NepoExpr;
      index?: NepoExpr;
    }
  | {
      /** The items from `from` to `to`, both included. */
      kind: 'ListGetSublistExpr';
      meta: NepoSourceMeta;
      from: 'FROM_START' | 'FROM_END' | 'FIRST';
      to: 'FROM_START' | 'FROM_END' | 'LAST';
      list: NepoExpr;
      fromIndex?: NepoExpr;
      toIndex?: NepoExpr;
    }
  | {
      kind: 'ListIndexOfExpr';
      meta: NepoSourceMeta;
      position: 'FIRST' | 'LAST';
      list: NepoExpr;
      item: NepoExpr;
    }
  | {
      kind: 'SensorExpr';
      meta: NepoSourceMeta;
      sensorType: string;
      mode: string;
      port: string;
      slot?: string;
    }
  | {
      /** Power of a motor in percent, as the last motor block or setting left it. */
      kind: 'MotorGetPowerExpr';
      meta: NepoSourceMeta;
      port: string;
    }
  | {
      /** Brightness (0 to 9) of the LED in column x, row y of the matrix display, from 0. */
      kind: 'DisplayGetPixelExpr';
      meta: NepoSourceMeta;
      x: NepoExpr;
      y: NepoExpr;
    }
  | {
      /** Brightness (0 to 9) by which the whole matrix display is dimmed. */
      kind: 'DisplayGetBrightnessExpr';
      meta: NepoSourceMeta;
    }
  | {
      /** Connects to the robot with the Bluetooth name. */
      kind: 'BluetoothConnectExpr';
      meta: NepoSourceMeta;
      address: NepoExpr;
    }
  | {
      /** Waits until another robot connects. */
      kind: 'BluetoothWaitForConnectionExpr';
      meta: NepoSourceMeta;
    }
  | {
      /** Waits for a text message on the connection. */
      kind: 'BluetoothReceiveExpr';
      meta: NepoSourceMeta;
      connection: NepoExpr;
    }
  | {
      /** Whether the connection is still active. */
      kind: 'BluetoothCheckConnectExpr';
      meta: NepoSourceMeta;
      connection: NepoExpr;
    }
  | {
      /** The last radio message as `dataType`, or 0, false or '' if none arrived. */
      kind: 'RadioReceiveExpr';
      meta: NepoSourceMeta;
      dataType: RadioDataType;
    }
  | {
      /** The signal strength of the last radio message in dBm, or 0 if none arrived. */
      kind: 'RadioRssiExpr';
      meta: NepoSourceMeta;
    }
  | {
      /** The last message the infrared receiver got: '' or -1 if none arrived. */
      kind: 'IrReceiveExpr';
      meta: NepoSourceMeta;
      dataType: IrDataType;
    }
  | {
      /** The number that the robot remembers, also when switched off. */
      kind: 'RecallExpr';
      meta: NepoSourceMeta;
    }
  | {
      kind: 'GetVolumeExpr';
      meta: NepoSourceMeta;
      port?: string;
    }
  | {
      kind: 'PinReadExpr';
      meta: NepoSourceMeta;
      pin: string;
      mode: 'ANALOG' | 'DIGITAL' | 'PULSEHIGH' | 'PULSELOW';
    }
  | {
      kind: 'MethodCallExpr';
      meta: NepoSourceMeta;
      name: string;
      args: NepoExpr[];
      returnType: NepoDataType;
    }
  | {
      kind: 'NnGetOutputNeuronExpr';
      meta: NepoSourceMeta;
      neuronName: string;
    }
  | {
      kind: 'NnGetWeightExpr';
      meta: NepoSourceMeta;
      fromNeuron: string;
      toNeuron: string;
    }
  | {
      kind: 'NnGetBiasExpr';
      meta: NepoSourceMeta;
      neuronName: string;
    }
  | {
      kind: 'CustomExtensionExpr';
      meta: NepoSourceMeta;
      extensionId: string;
      symbol: string;
      args: Record<string, NepoExpr | string | number | boolean>;
      codeTemplate?: {
        cpp?: string;
        python?: string;
      };
    };

// ============================================================================
// Statements (`NepoStmt`)
// ============================================================================

export type NepoStmt =
  | {
      kind: 'AssignStmt';
      meta: NepoSourceMeta;
      varName: string;
      expr: NepoExpr;
    }
  | {
      kind: 'VarDeclarationStmt';
      meta: NepoSourceMeta;
      name: string;
      varType: NepoDataType;
      value: NepoExpr;
    }
  | {
      kind: 'IfStmt';
      meta: NepoSourceMeta;
      branches: Array<{
        condition: NepoExpr;
        statements: NepoStmt[];
      }>;
      elseStatements: NepoStmt[];
    }
  | {
      kind: 'RepeatStmt';
      meta: NepoSourceMeta;
      mode: 'FOREVER' | 'TIMES' | 'WHILE' | 'UNTIL' | 'FOR' | 'FOR_EACH';
      varName?: string;
      varType?: NepoDataType;
      condition?: NepoExpr;
      times?: NepoExpr;
      from?: NepoExpr;
      to?: NepoExpr;
      step?: NepoExpr;
      listExpr?: NepoExpr;
      statements: NepoStmt[];
    }
  | {
      kind: 'WaitStmt';
      meta: NepoSourceMeta;
      branches: Array<{
        condition: NepoExpr;
        statements: NepoStmt[];
      }>;
    }
  | {
      kind: 'WaitTimeStmt';
      meta: NepoSourceMeta;
      durationMs: NepoExpr;
    }
  | {
      kind: 'FlowControlStmt';
      meta: NepoSourceMeta;
      mode: 'BREAK' | 'CONTINUE';
    }
  | {
      /** A statement block the parser doesn't know, kept so that validation reports it. */
      kind: 'UnknownStmt';
      meta: NepoSourceMeta;
    }
  | {
      kind: 'MathChangeStmt';
      meta: NepoSourceMeta;
      varName: string;
      delta: NepoExpr;
    }
  | {
      kind: 'TextAppendStmt';
      meta: NepoSourceMeta;
      varName: string;
      text: NepoExpr;
    }
  | {
      kind: 'ListSetIndexStmt';
      meta: NepoSourceMeta;
      op: 'SET' | 'INSERT' | 'REMOVE';
      position: 'FROM_START' | 'FROM_END' | 'FIRST' | 'LAST' | 'RANDOM';
      list: NepoExpr;
      index?: NepoExpr;
      value?: NepoExpr;
    }
  | {
      kind: 'DriveActionStmt';
      meta: NepoSourceMeta;
      direction: 'FOREWARD' | 'BACKWARD';
      speed: NepoExpr;
      distance?: NepoExpr;
      actorPort?: string;
      /** Whether the motors hold their speed; unset is regulated. */
      regulated?: boolean;
    }
  | {
      kind: 'CurveActionStmt';
      meta: NepoSourceMeta;
      direction: 'FOREWARD' | 'BACKWARD';
      speedLeft: NepoExpr;
      speedRight: NepoExpr;
      distance?: NepoExpr;
      actorPort?: string;
      /** Whether the motors hold their speed; unset is regulated. */
      regulated?: boolean;
    }
  | {
      kind: 'TurnActionStmt';
      meta: NepoSourceMeta;
      direction: 'LEFT' | 'RIGHT';
      speed: NepoExpr;
      angle?: NepoExpr;
      actorPort?: string;
      /** Whether the motors hold their speed; unset is regulated. */
      regulated?: boolean;
    }
  | {
      kind: 'StopDriveStmt';
      meta: NepoSourceMeta;
      actorPort?: string;
      mode?: 'FLOAT' | 'NONFLOAT';
    }
  | {
      kind: 'MotorOnActionStmt';
      meta: NepoSourceMeta;
      port: string;
      speed: NepoExpr;
      durationMode?: 'DEGREE' | 'ROTATIONS' | 'DISTANCE' | 'MILLISECONDS';
      durationValue?: NepoExpr;
      isServo?: boolean;
      /** Whether the motor holds its speed; unset is regulated. */
      regulated?: boolean;
    }
  | {
      /** Sends a text message on the connection. */
      kind: 'BluetoothSendStmt';
      meta: NepoSourceMeta;
      connection: NepoExpr;
      message: NepoExpr;
    }
  | {
      /** Sends a message as `dataType` over the board's radio. */
      kind: 'RadioSendStmt';
      meta: NepoSourceMeta;
      dataType: RadioDataType;
      /** Transmit power, 0 (weakest) to 7. */
      power: number;
      message: NepoExpr;
    }
  | {
      /** Sends a message by infrared light to a robot facing this one. */
      kind: 'IrSendStmt';
      meta: NepoSourceMeta;
      dataType: IrDataType;
      message: NepoExpr;
    }
  | {
      /** Remembers a whole number, also when the robot is switched off. */
      kind: 'RememberStmt';
      meta: NepoSourceMeta;
      value: NepoExpr;
    }
  | {
      /** Sets the radio group (0 to 255) on which messages are sent and received. */
      kind: 'RadioSetChannelStmt';
      meta: NepoSourceMeta;
      channel: NepoExpr;
    }
  | {
      /** Changes the power of a running motor, or starts it. */
      kind: 'MotorSetPowerActionStmt';
      meta: NepoSourceMeta;
      port: string;
      power: NepoExpr;
    }
  | {
      kind: 'MotorStopActionStmt';
      meta: NepoSourceMeta;
      port: string;
      mode?: 'FLOAT' | 'NONFLOAT';
    }
  | {
      /** Runs two motors, each at its own speed. */
      kind: 'MotorPairOnActionStmt';
      meta: NepoSourceMeta;
      portA: string;
      portB: string;
      speedA: NepoExpr;
      speedB: NepoExpr;
    }
  | {
      /** Stops all configured motors. */
      kind: 'MotorPairStopActionStmt';
      meta: NepoSourceMeta;
    }
  | {
      /** Turns the Motion Kit's right and left motor; a missing side keeps turning as it did. */
      kind: 'MotionKitActionStmt';
      meta: NepoSourceMeta;
      right?: MotionKitDirection;
      left?: MotionKitDirection;
    }
  | {
      kind: 'OmniDriveActionStmt';
      meta: NepoSourceMeta;
      xSpeed: NepoExpr;
      ySpeed: NepoExpr;
      thetaSpeed?: NepoExpr;
      distance?: NepoExpr;
      actorPort?: string;
    }
  | {
      kind: 'DisplayTextActionStmt';
      meta: NepoSourceMeta;
      mode: 'TEXT' | 'CHARACTER';
      text: NepoExpr;
      col?: NepoExpr;
      row?: NepoExpr;
      port?: string;
    }
  | {
      kind: 'DisplayImageActionStmt';
      meta: NepoSourceMeta;
      mode: 'IMAGE' | 'ANIMATION';
      image: NepoExpr;
      port?: string;
    }
  | {
      /** Shows a predefined picture of the EV3 display with its top left corner at x, y. */
      kind: 'ShowPictureActionStmt';
      meta: NepoSourceMeta;
      picture: Ev3Picture;
      x: NepoExpr;
      y: NepoExpr;
    }
  | {
      kind: 'ClearDisplayActionStmt';
      meta: NepoSourceMeta;
      port?: string;
    }
  | {
      /** Dims the whole matrix display to the brightness (0 to 9), whatever it shows. */
      kind: 'DisplaySetBrightnessActionStmt';
      meta: NepoSourceMeta;
      brightness: NepoExpr;
      port?: string;
    }
  | {
      /** Lights the LED in column x, row y (from 0) of the matrix display with brightness 0 to 9. */
      kind: 'DisplaySetPixelActionStmt';
      meta: NepoSourceMeta;
      x: NepoExpr;
      y: NepoExpr;
      brightness: NepoExpr;
    }
  | {
      /** Turns the LED matrix on, or off so that the pins it shares are free. */
      kind: 'SwitchLedMatrixActionStmt';
      meta: NepoSourceMeta;
      on: boolean;
    }
  | {
      /** Shows a whole number from position 0 to 3 of the 4-digit display, with or without colon. */
      kind: 'FourDigitDisplayShowActionStmt';
      meta: NepoSourceMeta;
      port: string;
      value: NepoExpr;
      position: NepoExpr;
      colon: NepoExpr;
    }
  | {
      kind: 'FourDigitDisplayClearActionStmt';
      meta: NepoSourceMeta;
      port: string;
    }
  | {
      /** Lights the LED 0 to 9 of the LED bar with brightness 0 to 8. */
      kind: 'LedBarSetActionStmt';
      meta: NepoSourceMeta;
      port: string;
      led: NepoExpr;
      brightness: NepoExpr;
    }
  | {
      kind: 'RelayActionStmt';
      meta: NepoSourceMeta;
      port: string;
      on: boolean;
    }
  | {
      kind: 'LedOnActionStmt';
      meta: NepoSourceMeta;
      port: string;
      color?: NepoExpr;
      brightness?: NepoExpr;
      ledIndex?: NepoExpr;
      /** One LED of a multi-LED component, e.g. `0`, or `ALL`. */
      slot?: string;
    }
  | {
      kind: 'LedOffActionStmt';
      meta: NepoSourceMeta;
      port: string;
      ledIndex?: NepoExpr;
      slot?: string;
    }
  | {
      kind: 'StatusLightActionStmt';
      meta: NepoSourceMeta;
      port: string;
      mode: 'ON' | 'OFF' | 'FLASH' | 'DOUBLE_FLASH' | 'RESET';
      color?: 'GREEN' | 'ORANGE' | 'RED' | 'YELLOW';
    }
  | {
      kind: 'ToneActionStmt';
      meta: NepoSourceMeta;
      frequency: NepoExpr;
      duration: NepoExpr;
      port?: string;
    }
  | {
      kind: 'PlayNoteActionStmt';
      meta: NepoSourceMeta;
      frequency: number;
      duration: number;
      port?: string;
    }
  | {
      /** Plays a sound file, melody or sound expression. */
      kind: 'PlayFileActionStmt';
      meta: NepoSourceMeta;
      /** One of `soundFiles` or a `SoundExpression`, unless an imported program names another. */
      fileName: string;
      port?: string;
    }
  | {
      kind: 'SetVolumeActionStmt';
      meta: NepoSourceMeta;
      volume: NepoExpr;
      port?: string;
    }
  | {
      /** Turns the speaker on or off; sounds take as long while it is off. */
      kind: 'SpeakerSwitchActionStmt';
      meta: NepoSourceMeta;
      on: boolean;
    }
  | {
      kind: 'SetLanguageActionStmt';
      meta: NepoSourceMeta;
      language: SpeechLanguage;
    }
  | {
      kind: 'SayTextActionStmt';
      meta: NepoSourceMeta;
      text: NepoExpr;
      speed?: NepoExpr;
      pitch?: NepoExpr;
    }
  | {
      kind: 'PinWriteActionStmt';
      meta: NepoSourceMeta;
      pin: string;
      mode: 'ANALOG' | 'DIGITAL';
      value: NepoExpr;
    }
  | {
      kind: 'SerialWriteActionStmt';
      meta: NepoSourceMeta;
      value: NepoExpr;
    }
  | {
      kind: 'SensorResetStmt';
      meta: NepoSourceMeta;
      sensorType: 'GYRO' | 'ENCODER' | 'TIMER' | 'ODOMETRY';
      port: string;
      /** Axis to reset, e.g. `Z` for a gyro or `THETA` for odometry. */
      slot?: string;
    }
  | {
      kind: 'MethodCallVoidStmt';
      meta: NepoSourceMeta;
      name: string;
      args: NepoExpr[];
    }
  | {
      kind: 'MethodReturnStmt';
      meta: NepoSourceMeta;
      condition?: NepoExpr;
      returnValue?: NepoExpr;
    }
  | {
      kind: 'NnStepStmt';
      meta: NepoSourceMeta;
    }
  | {
      kind: 'NnSetInputNeuronStmt';
      meta: NepoSourceMeta;
      neuronName: string;
      value: NepoExpr;
    }
  | {
      kind: 'NnSetWeightStmt';
      meta: NepoSourceMeta;
      fromNeuron: string;
      toNeuron: string;
      value: NepoExpr;
    }
  | {
      kind: 'NnSetBiasStmt';
      meta: NepoSourceMeta;
      neuronName: string;
      value: NepoExpr;
    }
  | {
      kind: 'CustomExtensionStmt';
      meta: NepoSourceMeta;
      extensionId: string;
      symbol: string;
      args: Record<string, NepoExpr | string | number | boolean>;
      codeTemplate?: {
        cpp?: string;
        python?: string;
      };
    };

/** Kind of any expression or statement node. */
export type NepoNodeKind = NepoExpr['kind'] | NepoStmt['kind'];
