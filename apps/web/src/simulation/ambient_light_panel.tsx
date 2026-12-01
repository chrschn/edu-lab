import { t } from '@edulab/i18n';
import { isOfType } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { LIGHT_SLIDER, Slider } from './board_sensor_panel.js';
import { getSimulationScene } from './simulation_engine.js';
import './ambient_light_panel.css';

/** A slider for the ambient light, below the picture of a driving robot with light sensors. */
export function AmbientLightPanel(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const hasLightSensor = useLabStore((s) =>
    Object.values(s.configuration.components).some((c) => isOfType(c, ['LIGHT'])),
  );
  const [light, setLight] = useState(
    () => getSimulationScene().robots[0]?.boardInputs.lightPercent ?? 0,
  );
  if (!hasLightSensor) return null;

  const change = (value: number) => {
    setLight(value);
    const scene = getSimulationScene();
    for (const robot of scene.robots) scene.setBoardInputs(robot, { lightPercent: value });
  };
  return (
    <div className="edu-ambient-light-panel">
      <Slider
        label={t(LIGHT_SLIDER.label, undefined, locale)}
        value={light}
        min={LIGHT_SLIDER.min}
        max={LIGHT_SLIDER.max}
        step={LIGHT_SLIDER.step}
        unit={LIGHT_SLIDER.unit}
        onChange={change}
      />
    </div>
  );
}
