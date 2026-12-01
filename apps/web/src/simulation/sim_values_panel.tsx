import { t } from '@edulab/i18n';
import { collectSimValues } from '@edulab/simulator';
import { useEffect, useState } from 'react';
import type { SimSensorMode, SimValues, SimValueUnit } from '@edulab/simulator';
import type { ReactElement, ReactNode } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { FloatingWindow } from './floating_window.js';
import { getSimulationScene } from './simulation_engine.js';
import './sim_values_panel.css';

/** How often the panel reads the scene, in ms. */
const REFRESH_INTERVAL_MS = 100;

/** Decimal places of values in each unit; unitless numbers get up to 3. */
const UNIT_DECIMALS: Readonly<Record<SimValueUnit, number>> = {
  cm: 1,
  '%': 0,
  '°': 0,
  s: 1,
  colour: 0,
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Translation keys of the labels of sensor readings. */
const MODE_LABEL_KEYS: Readonly<Record<SimSensorMode, string>> = {
  distance: 'SIM_VALUES_MODE_DISTANCE',
  colour: 'SIM_VALUES_MODE_COLOUR',
  light: 'SIM_VALUES_MODE_LIGHT',
  line: 'SIM_VALUES_MODE_LINE',
  line_1: 'SIM_VALUES_MODE_LINE_LEFT',
  line_2: 'SIM_VALUES_MODE_LINE_RIGHT',
  pressed: 'SIM_VALUES_MODE_PRESSED',
  angle: 'SIM_VALUES_MODE_ANGLE',
  x: 'SIM_VALUES_MODE_X',
  y: 'SIM_VALUES_MODE_Y',
  theta: 'SIM_VALUES_MODE_THETA',
  degree: 'SIM_VALUES_MODE_DEGREE',
  force: 'SIM_VALUES_MODE_FORCE',
  value: 'SIM_VALUES_MODE_VALUE',
  analog: 'SIM_VALUES_MODE_ANALOG',
  digital: 'SIM_VALUES_MODE_DIGITAL',
};

/** `value` with at most `decimals` decimal places, without trailing zeros. */
function roundTo(value: number, decimals: number): string {
  return String(Number(value.toFixed(decimals)));
}

/** Text of a value of the simulation in `unit`, localized. */
export function formatSimValue(
  value: unknown,
  unit: SimValueUnit | undefined,
  locale: string,
): string {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value);
    const text = roundTo(value, unit ? UNIT_DECIMALS[unit] : 3);
    return unit && unit !== 'colour' ? `${text} ${unit}` : text;
  }
  if (typeof value === 'boolean') {
    return t(value ? 'SIM_VALUES_TRUE' : 'SIM_VALUES_FALSE', undefined, locale);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => formatSimValue(v, unit, locale)).join(', ')}]`;
  }
  if (typeof value === 'string') return value;
  return value == null ? '–' : JSON.stringify(value);
}

/** Whether `value` is a color as `#rrggbb`. */
function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

/** The colors of `value` if it is a color or a non-empty list of colors. */
function hexColors(value: unknown): string[] | undefined {
  if (isHexColor(value)) return [value];
  if (Array.isArray(value) && value.length > 0 && value.every(isHexColor)) return value;
  return undefined;
}

interface SimValueRowProps {
  label: string;
  value: unknown;
  unit?: SimValueUnit;
  nested?: boolean;
  locale: string;
  colourNames?: Readonly<Record<string, string>>;
}

/** A label with its value. Colors, and lists of them, are shown as swatches. */
function SimValueRow({
  label,
  value,
  unit,
  nested,
  locale,
  colourNames,
}: SimValueRowProps): ReactElement {
  const colours = hexColors(value);
  return (
    <div className={`edu-sim-values-row ${nested ? 'nested' : ''}`}>
      <span className="edu-sim-values-label">{label}</span>
      <span className="edu-sim-values-value">
        {colours
          ? colours.map((hex, i) => {
              const name = colourNames?.[hex.toLowerCase()];
              return (
                <span
                  key={i}
                  className="edu-sim-values-swatch"
                  style={{ '--edu-sim-swatch': hex }}
                  role="img"
                  aria-label={name ?? hex}
                  title={name}
                />
              );
            })
          : value !== undefined && formatSimValue(value, unit, locale)}
      </span>
    </div>
  );
}

interface SimValuesSectionProps {
  /** Translation key of the title, which also identifies the section. */
  titleKey: string;
  locale: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** Section of the panel that expands when its title is clicked. The open state is kept. */
function SimValuesSection({
  titleKey,
  locale,
  defaultOpen,
  children,
}: SimValuesSectionProps): ReactElement {
  const open = useLabStore((s) => s.simValuesSectionsOpen[titleKey] ?? defaultOpen ?? false);
  const setSectionOpen = useLabStore((s) => s.setSimValuesSectionOpen);
  return (
    <details
      className="edu-sim-values-section"
      open={open}
      onToggle={(e) => {
        if (e.currentTarget.open !== open) setSectionOpen(titleKey, e.currentTarget.open);
      }}
    >
      <summary>{t(titleKey, undefined, locale)}</summary>
      {children}
    </details>
  );
}

/** Values of the first robot of the current scene. */
function readSimValues(): SimValues | undefined {
  const scene = getSimulationScene();
  const robot = scene.robots[0];
  return robot ? collectSimValues(scene, robot) : undefined;
}

/** Values of the first robot of the current scene, read again every {@link REFRESH_INTERVAL_MS}. */
function useLiveSimValues(): SimValues | undefined {
  const [values, setValues] = useState(readSimValues);
  useEffect(() => {
    const timer = setInterval(() => setValues(readSimValues()), REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  return values;
}

/** Live view of the simulated robot's values: system, timers, sensors, variables. */
function SimValuesContent({ locale }: { locale: string }): ReactElement {
  const values = useLiveSimValues();
  const tr = (key: string, params?: Record<string, string>) => t(key, params, locale);
  const none = <div className="edu-sim-values-empty">{tr('SIM_VALUES_NONE')}</div>;

  return (
    <div className="edu-sim-values-body">
      <SimValuesSection titleKey="SIM_VALUES_SYSTEM" locale={locale}>
        <SimValueRow
          label={tr('SIM_VALUES_TIME')}
          value={values?.programSeconds ?? 0}
          unit="s"
          locale={locale}
        />
        {values?.pose && (
          <>
            <SimValueRow
              label={tr('SIM_VALUES_ROBOT_X')}
              value={values.pose.xCm}
              unit="cm"
              locale={locale}
            />
            <SimValueRow
              label={tr('SIM_VALUES_ROBOT_Y')}
              value={values.pose.yCm}
              unit="cm"
              locale={locale}
            />
            <SimValueRow
              label={tr('SIM_VALUES_ROBOT_THETA')}
              value={values.pose.thetaDeg}
              unit="°"
              locale={locale}
            />
          </>
        )}
      </SimValuesSection>

      {!!values?.timers.length && (
        <SimValuesSection titleKey="SIM_VALUES_TIMER" locale={locale}>
          {values.timers.map((timer) => (
            <SimValueRow
              key={timer.name}
              label={tr('SIM_VALUES_TIMER_NAME', { name: timer.name })}
              value={timer.seconds}
              unit="s"
              locale={locale}
            />
          ))}
        </SimValuesSection>
      )}

      <SimValuesSection titleKey="SIM_VALUES_SENSOR" locale={locale} defaultOpen>
        {values?.sensors.length
          ? values.sensors.map((sensor) => {
              const label = `${sensor.port} ${tr(`SIM_VALUES_SENSOR_${sensor.sensorType.toUpperCase()}`)}`;
              // A sensor with a single reading shows it in its own row.
              const [single] = sensor.modes.length === 1 ? sensor.modes : [];
              return (
                <div key={`${sensor.port}-${sensor.sensorType}`} className="edu-sim-values-sensor">
                  <SimValueRow
                    label={label}
                    value={single?.value}
                    unit={single?.unit}
                    locale={locale}
                    colourNames={values.colourNames}
                  />
                  {!single &&
                    sensor.modes.map((m) => (
                      <SimValueRow
                        key={m.mode}
                        label={tr(MODE_LABEL_KEYS[m.mode])}
                        value={m.value}
                        unit={m.unit}
                        nested
                        locale={locale}
                        colourNames={values.colourNames}
                      />
                    ))}
                </div>
              );
            })
          : none}
      </SimValuesSection>

      <SimValuesSection titleKey="SIM_VALUES_VARIABLE" locale={locale}>
        {values?.variables.length
          ? values.variables.map((v) => (
              <SimValueRow
                key={v.name}
                label={v.name}
                value={v.value}
                locale={locale}
                colourNames={values.colourNames}
              />
            ))
          : none}
      </SimValuesSection>

      {!!values?.neurons.length && (
        <SimValuesSection titleKey="SIM_VALUES_NEURON" locale={locale}>
          {values.neurons.map((n) => (
            <SimValueRow key={n.name} label={n.name} value={n.value} locale={locale} />
          ))}
        </SimValuesSection>
      )}
    </div>
  );
}

/** The floating sensor values window. */
function SimValuesWindowFrame(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const position = useLabStore((s) => s.simValuesPosition);
  const setPosition = useLabStore((s) => s.setSimValuesPosition);
  const setOpen = useLabStore((s) => s.setSimValuesOpen);
  return (
    <FloatingWindow
      id="simValuesPanel"
      title={t('MENU_SIM_VALUES', undefined, locale)}
      closeLabel={t('SIM_WINDOW_CLOSE', undefined, locale)}
      className="edu-sim-values"
      position={position}
      onMove={setPosition}
      onClose={() => setOpen(false)}
      initialCorner="top-right"
    >
      <SimValuesContent locale={locale} />
    </FloatingWindow>
  );
}

/** The floating sensor values window, while the SIM drawer is active. */
export function SimValuesWindow(): ReactElement | null {
  const visible = useLabStore((s) => s.activeDrawer === 'sim' && s.simValuesOpen);
  return visible ? <SimValuesWindowFrame /> : null;
}
