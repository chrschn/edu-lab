import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { SIM_GESTURE_EVENTS, SIM_HUB_ORIENTATIONS } from '@edulab/simulator';
import type { SimGestureEvent, SimHubOrientation } from '@edulab/simulator';
import type { ReactElement } from 'react';
import { useId, useState } from 'react';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { useLabStore } from '../store/use_lab_store.js';
import { getSimulationScene } from './simulation_engine.js';
import './gesture_panel.css';

/** The labels of the gesture block, so that the panel names them the same way. */
const ORIENTATION_KEYS: Readonly<Record<SimHubOrientation, MessageKey>> = {
  front: 'SENSOR_GESTURE_FACE_DOWN',
  back: 'SENSOR_GESTURE_FACE_UP',
  up: 'SENSOR_GESTURE_UP',
  down: 'SENSOR_GESTURE_DOWN',
  left: 'MOTOR_LEFT',
  right: 'MOTOR_RIGHT',
};

const EVENT_KEYS: Readonly<Record<SimGestureEvent, MessageKey>> = {
  tapped: 'MODE_TAPPED',
  shake: 'SENSOR_GESTURE_SHAKE',
  freefall: 'SENSOR_GESTURE_FREEFALL',
};

const EVENT_ICONS: Readonly<Record<SimGestureEvent, IconName>> = {
  tapped: 'gestureTapped',
  shake: 'gestureShake',
  freefall: 'gestureFreefall',
};

/** How the simulated hub lies, and buttons for gestures, on robots with a motion sensor. */
export function GesturePanel(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const hasGestures = useLabStore((s) => {
    const features = s.manifest.codegen.features ?? [];
    return features.includes('imu-gestures') || features.includes('hub-tilt');
  });
  const [orientation, setOrientation] = useState<SimHubOrientation>(
    () => getSimulationScene().robots[0]?.gestures.orientation ?? 'front',
  );
  const selectId = useId();
  if (!hasGestures) return null;

  const robot = () => getSimulationScene().robots[0];
  const choose = (value: SimHubOrientation) => {
    setOrientation(value);
    const current = robot();
    if (current) getSimulationScene().setHubOrientation(current, value);
  };
  const trigger = (event: SimGestureEvent) => {
    const current = robot();
    if (current) getSimulationScene().triggerGesture(current, event);
  };

  return (
    <div className="edu-gesture-panel" aria-label={t('SIM_GESTURES', undefined, locale)}>
      <label className="edu-gesture-label" htmlFor={selectId}>
        {t('SIM_GESTURE_ORIENTATION', undefined, locale)}
      </label>
      <select
        id={selectId}
        className="edu-gesture-select"
        value={orientation}
        onChange={(e) => {
          const value = SIM_HUB_ORIENTATIONS.find((o) => o === e.target.value);
          if (value) choose(value);
        }}
      >
        {SIM_HUB_ORIENTATIONS.map((o) => (
          <option key={o} value={o}>
            {t(ORIENTATION_KEYS[o], undefined, locale)}
          </option>
        ))}
      </select>
      <div className="edu-gesture-events">
        {SIM_GESTURE_EVENTS.map((event) => (
          <button
            key={event}
            type="button"
            className="edu-modal-btn edu-gesture-btn"
            onClick={() => trigger(event)}
          >
            <Icon name={EVENT_ICONS[event]} />
            {t(EVENT_KEYS[event], undefined, locale)}
          </button>
        ))}
      </div>
    </div>
  );
}
