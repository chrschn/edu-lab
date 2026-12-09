import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import { isOfType } from '@edulab/protocol';
import { SIM_IR_REMOTE_CHANNELS } from '@edulab/simulator';
import type { SimIrRemoteButton } from '@edulab/simulator';
import type { PointerEvent, ReactElement } from 'react';
import { useEffect, useId, useState } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { getSimulationScene } from './simulation_engine.js';
import './ir_remote_panel.css';

/** The labels of the remote block, so that the panel names the buttons the same way. */
const BUTTON_KEYS: Readonly<Record<SimIrRemoteButton, MessageKey>> = {
  left_up: 'IRREMOTE_LEFT_UP',
  left_down: 'IRREMOTE_LEFT_DOWN',
  right_up: 'IRREMOTE_RIGHT_UP',
  right_down: 'IRREMOTE_RIGHT_DOWN',
  beacon: 'IRREMOTE_BEACON',
};

/** The buttons held while pressed, in the remote's layout: left and right, top and bottom. */
const HELD_BUTTONS: readonly SimIrRemoteButton[] = [
  'left_up',
  'right_up',
  'left_down',
  'right_down',
];

/** Changes the remote of every simulated robot. */
function setRemote(change: Parameters<ReturnType<typeof getSimulationScene>['setIrRemote']>[1]) {
  const scene = getSimulationScene();
  for (const robot of scene.robots) scene.setIrRemote(robot, change);
}

/** The IR remote below the picture of a robot whose infrared sensor reads its buttons. */
export function IrRemotePanel(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const hasRemote = useLabStore(
    (s) =>
      (s.manifest.codegen.features?.includes('infrared-remote') ?? false) &&
      Object.values(s.configuration.components).some((c) => isOfType(c, ['INFRARED'])),
  );
  const [channel, setChannel] = useState(
    () => getSimulationScene().robots[0]?.irRemote.channel ?? 1,
  );
  const [held, setHeld] = useState<SimIrRemoteButton | undefined>();
  const [beacon, setBeacon] = useState(
    () => getSimulationScene().robots[0]?.irRemote.pressed.has('beacon') ?? false,
  );
  const channelId = useId();

  // A button held while the panel goes away is released.
  useEffect(
    () => () => {
      for (const button of HELD_BUTTONS) setRemote({ button, pressed: false });
    },
    [],
  );
  if (!hasRemote) return null;

  const press = (button: SimIrRemoteButton) => {
    setHeld(button);
    setRemote({ button, pressed: true });
  };
  const release = () => {
    if (!held) return;
    setHeld(undefined);
    setRemote({ button: held, pressed: false });
  };
  const onPointerDown = (button: SimIrRemoteButton) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press(button);
  };

  return (
    <div className="edu-ir-remote-panel" aria-label={t('SIM_IR_REMOTE', undefined, locale)}>
      <label className="edu-ir-remote-label" htmlFor={channelId}>
        {t('SIM_IR_REMOTE_CHANNEL', undefined, locale)}
      </label>
      <select
        id={channelId}
        className="edu-ir-remote-select"
        value={channel}
        onChange={(e) => {
          const value = Number(e.target.value);
          setChannel(value);
          setRemote({ channel: value });
        }}
      >
        {SIM_IR_REMOTE_CHANNELS.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      <div className="edu-ir-remote-buttons">
        {/* The beacon button stays on until it is pressed again, as on the remote. */}
        <button
          type="button"
          className="edu-modal-btn edu-ir-remote-btn edu-ir-remote-beacon"
          aria-pressed={beacon}
          onClick={() => {
            setBeacon(!beacon);
            setRemote({ button: 'beacon', pressed: !beacon });
          }}
        >
          {t(BUTTON_KEYS.beacon, undefined, locale)}
        </button>
        {HELD_BUTTONS.map((button) => (
          <button
            key={button}
            type="button"
            className={`edu-modal-btn edu-ir-remote-btn edu-ir-remote-${button.replace('_', '-')}`}
            aria-pressed={held === button}
            onPointerDown={onPointerDown(button)}
            onPointerUp={release}
            onPointerCancel={release}
            // Keyboard users press a button for a moment.
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') press(button);
            }}
            onKeyUp={release}
          >
            {t(BUTTON_KEYS[button], undefined, locale)}
          </button>
        ))}
      </div>
    </div>
  );
}
