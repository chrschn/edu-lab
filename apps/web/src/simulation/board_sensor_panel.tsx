import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { ComponentType } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import { boardPinSensors, defaultBoardInputs, pinInput, readsAnalogPin } from '@edulab/simulator';
import type { SimBoardInputs, SimGestureEvent, SimHubOrientation } from '@edulab/simulator';
import type { ReactElement } from 'react';
import { useId, useMemo, useState } from 'react';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { useLabStore } from '../store/use_lab_store.js';
import { getSimulationScene } from './simulation_engine.js';
import './board_sensor_panel.css';

/** Positions of the board; lying on its back is face up. */
const POSITIONS: ReadonlyArray<[SimHubOrientation, MessageKey]> = [
  ['up', 'SENSOR_GESTURE_UP'],
  ['down', 'SENSOR_GESTURE_DOWN'],
  ['back', 'SENSOR_GESTURE_FACE_DOWN'],
  ['front', 'SENSOR_GESTURE_FACE_UP'],
];

const EVENTS: ReadonlyArray<[SimGestureEvent, MessageKey, IconName]> = [
  ['shake', 'SENSOR_GESTURE_SHAKE', 'gestureShake'],
  ['freefall', 'SENSOR_GESTURE_FREEFALL', 'gestureFreefall'],
];

/** A built-in sensor set with a slider: its input, component type, label, range and unit. */
export interface SliderSpec {
  input: keyof Omit<SimBoardInputs, 'pins'>;
  type: ComponentType;
  label: MessageKey;
  min: number;
  max: number;
  step: number;
  unit: string;
}

/** The ambient light slider, which the light sensors of driving robots read too. */
export const LIGHT_SLIDER: SliderSpec = {
  input: 'lightPercent',
  type: 'LIGHT',
  label: 'SENSOR_LIGHT',
  min: 0,
  max: 100,
  step: 1,
  unit: '%',
};

const SLIDERS: readonly SliderSpec[] = [
  {
    input: 'compassDeg',
    type: 'COMPASS',
    label: 'SENSOR_COMPASS',
    min: 0,
    max: 355,
    step: 5,
    unit: '°',
  },
  LIGHT_SLIDER,
  {
    input: 'temperatureC',
    type: 'TEMPERATURE',
    label: 'SENSOR_TEMPERATURE',
    min: -25,
    max: 75,
    step: 1,
    unit: '°C',
  },
  {
    input: 'soundPercent',
    type: 'SOUND',
    label: 'SENSOR_SOUND',
    min: 0,
    max: 100,
    step: 1,
    unit: '%',
  },
  {
    input: 'infraredValue',
    type: 'INFRARED',
    label: 'SENSOR_INFRARED',
    min: 0,
    max: 1023,
    step: 1,
    unit: '',
  },
];

/** The robot of the current scene. */
function simRobot() {
  return getSimulationScene().robots[0];
}

/** A range with a number field next to it, both showing `value`. */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}): ReactElement {
  const id = useId();
  const set = (text: string) => {
    const number = Number(text);
    if (text !== '' && Number.isFinite(number)) onChange(Math.min(max, Math.max(min, number)));
  };
  return (
    <div className="edu-board-slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      <span className="edu-board-slider-value">
        <input
          type="number"
          className="edu-input"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
        <span className="edu-board-slider-unit">{unit}</span>
      </span>
    </div>
  );
}

/** A dropdown for the board's position, buttons for gestures, and sliders for its built-in sensors and pins. */
export function BoardSensorPanel(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const configuration = useLabStore((s) => s.configuration);
  const sliders = useMemo(() => {
    const components = Object.values(configuration.components);
    return SLIDERS.filter((spec) => components.some((c) => isOfType(c, [spec.type])));
  }, [configuration]);
  const pinSensors = useMemo(() => boardPinSensors(configuration), [configuration]);
  const [inputs, setInputs] = useState<SimBoardInputs>(
    () => simRobot()?.boardInputs ?? defaultBoardInputs(),
  );
  const [position, setPosition] = useState<SimHubOrientation>(
    () => simRobot()?.gestures.orientation ?? 'front',
  );
  const positionId = useId();

  const setInput = (input: SliderSpec['input'], value: number) => {
    const robot = simRobot();
    if (robot) getSimulationScene().setBoardInputs(robot, { [input]: value });
    setInputs((previous) => ({ ...previous, [input]: value }));
  };
  const setPin = (name: string, analog: boolean, value: number) => {
    const pin = analog ? { analog: value } : { digital: value };
    const robot = simRobot();
    if (robot) getSimulationScene().setPinInput(robot, name, pin);
    setInputs((previous) => ({
      ...previous,
      pins: {
        ...previous.pins,
        [name]: { ...pinInput(previous, name), ...pin },
      },
    }));
  };
  const lay = (orientation: SimHubOrientation) => {
    setPosition(orientation);
    const robot = simRobot();
    if (robot) getSimulationScene().setHubOrientation(robot, orientation);
  };
  const trigger = (event: SimGestureEvent) => {
    const robot = simRobot();
    if (robot) getSimulationScene().triggerGesture(robot, event);
  };

  return (
    <div className="edu-board-sensors">
      <div className="edu-board-position">
        <label htmlFor={positionId}>{t('SIM_GESTURE_ORIENTATION', undefined, locale)}</label>
        <select
          id={positionId}
          className="edu-board-position-select"
          value={position}
          onChange={(e) => {
            const entry = POSITIONS.find(([orientation]) => orientation === e.target.value);
            if (entry) lay(entry[0]);
          }}
        >
          {POSITIONS.map(([orientation, label]) => (
            <option key={orientation} value={orientation}>
              {t(label, undefined, locale)}
            </option>
          ))}
        </select>
      </div>
      <div
        className="edu-board-gestures"
        role="group"
        aria-label={t('SENSOR_GESTURE', undefined, locale)}
      >
        {EVENTS.map(([event, label, icon]) => (
          <button
            key={event}
            type="button"
            className="edu-modal-btn edu-board-gesture"
            onClick={() => trigger(event)}
          >
            <Icon name={icon} />
            {t(label, undefined, locale)}
          </button>
        ))}
      </div>
      {sliders.map((spec) => (
        <Slider
          key={spec.input}
          label={t(spec.label, undefined, locale)}
          value={inputs[spec.input]}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          unit={spec.unit}
          onChange={(value) => setInput(spec.input, value)}
        />
      ))}
      {pinSensors.map(({ name, type }) => {
        const analog = readsAnalogPin(type);
        const pin = inputs.pins[name];
        return (
          <Slider
            key={name}
            label={`${t('SENSOR_PIN', undefined, locale)} ${name}`}
            value={(analog ? pin?.analog : pin?.digital) ?? 0}
            min={0}
            max={analog ? 1023 : 1}
            step={1}
            unit=""
            onChange={(value) => setPin(name, analog, value)}
          />
        );
      })}
    </div>
  );
}
