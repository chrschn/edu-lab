import type { BatteryLevel } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { LocaleCode, MessageKey } from '@edulab/i18n';
import type { VoltageRange } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { RobotLinkDisplayState, RobotLinkProgress } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { disconnectRobot } from './robot_link.js';
import './robot_link_indicator.css';

const STATE_KEYS: Record<RobotLinkDisplayState, MessageKey> = {
  none: 'ROBOT_LINK_STATE_NONE',
  waiting: 'ROBOT_LINK_STATE_WAITING',
  connected: 'ROBOT_LINK_STATE_CONNECTED',
  busy: 'ROBOT_LINK_STATE_BUSY',
  disconnected: 'ROBOT_LINK_STATE_DISCONNECTED',
};

const BATTERY_LEVEL_KEYS: Record<BatteryLevel, MessageKey> = {
  ok: 'ROBOT_LINK_BATTERY_OK',
  low: 'ROBOT_LINK_BATTERY_LOW',
  critical: 'ROBOT_LINK_BATTERY_CRITICAL',
};

/** Where the gauge's fill stands for a reported level, in percent. */
const BATTERY_LEVEL_PERCENT: Record<BatteryLevel, number> = { ok: 90, low: 33, critical: 5 };

/** Below these charges in percent, the gauge turns to warning and danger colours. */
const BATTERY_LOW_PERCENT = 30;
const BATTERY_CRITICAL_PERCENT = 10;

/** The status dot of the robot link, which opens a popover with the robot's details. */
export function RobotLinkIndicator(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const batteryVoltages = useLabStore((s) => s.manifest.batteryVoltages);
  const { state, brickName, batteryVoltage, batteryType, batteryLevel, progress } = useLabStore(
    useShallow((s) => s.robotLink),
  );
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const stateText = progress
    ? progressText(progress, locale)
    : t(STATE_KEYS[state], undefined, locale);
  // The dot blinks until the robot has the program.
  const dot = progress ? 'waiting' : state;
  const label = t('ROBOT_LINK_INDICATOR', { state: stateText }, locale);

  return (
    <span ref={rootRef} className="edu-robot-link">
      <button
        type="button"
        className="edu-robot-link-btn"
        title={brickName ? `${label} (${brickName})` : label}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`edu-robot-link-dot ${dot}`} />
        {progress?.phase === 'sending' && (
          <span className="edu-robot-link-percent">{percentText(progress.percent, locale)}</span>
        )}
      </button>
      {open && (
        <div className="edu-robot-link-popover" role="dialog" aria-label={label}>
          <div className="edu-robot-link-state">
            <span className={`edu-robot-link-dot ${dot}`} />
            {stateText}
          </div>
          {/* Daemon links have a token, browser links a driver; either can be ended. */}
          {state !== 'none' ? (
            <>
              {brickName && (
                <div className="edu-robot-link-row">
                  <span>{t('ROBOT_LINK_NAME', undefined, locale)}</span>
                  <span>{brickName}</span>
                </div>
              )}
              {batteryVoltage && (
                <BatteryRow
                  volts={batteryVoltage}
                  range={batteryType && batteryVoltages?.[batteryType]}
                  locale={locale}
                />
              )}
              {!batteryVoltage && batteryLevel && (
                <BatteryLevelRow level={batteryLevel} locale={locale} />
              )}
              <button
                type="button"
                className="edu-modal-btn edu-robot-link-disconnect"
                onClick={() => {
                  setOpen(false);
                  void disconnectRobot();
                }}
              >
                {t('ROBOT_LINK_DISCONNECT', undefined, locale)}
              </button>
            </>
          ) : (
            <p className="edu-robot-link-hint">{t('ROBOT_LINK_HINT_CONNECT', undefined, locale)}</p>
          )}
        </div>
      )}
    </span>
  );
}

function progressText(progress: RobotLinkProgress, locale: LocaleCode): string {
  if (progress.phase === 'compiling') return t('ROBOT_LINK_COMPILING', undefined, locale);
  const percent = percentText(progress.percent, locale);
  return t('ROBOT_LINK_SENDING', { percent }, locale);
}

function percentText(percent: number, locale: LocaleCode): string {
  return new Intl.NumberFormat(locale, { style: 'percent' }).format(percent / 100);
}

interface BatteryRowProps {
  volts: string;
  /** The platform's voltage range for the reported battery type, if it has one. */
  range?: VoltageRange;
  locale: LocaleCode;
}

/** A charge gauge if the battery's voltage range is known, else just its voltage. */
function BatteryRow({ volts, range, locale }: BatteryRowProps): ReactElement {
  const formatted = formatVolts(volts, locale);
  const percent = range ? batteryPercent(volts, range) : null;
  const label = t('ROBOT_LINK_BATTERY', undefined, locale);
  if (percent === null) {
    return (
      <div className="edu-robot-link-row">
        <span>{label}</span>
        <span>{t('ROBOT_LINK_BATTERY_VALUE', { volts: formatted }, locale)}</span>
      </div>
    );
  }
  const level =
    percent < BATTERY_CRITICAL_PERCENT ? 'critical' : percent < BATTERY_LOW_PERCENT ? 'low' : 'ok';
  const charge = t('ROBOT_LINK_BATTERY_CHARGE', { percent, volts: formatted }, locale);
  return (
    <div className="edu-robot-link-row">
      <span>{label}</span>
      <BatteryGauge level={level} percent={percent} text={charge} />
    </div>
  );
}

interface BatteryLevelRowProps {
  level: BatteryLevel;
  locale: LocaleCode;
}

/** A gauge for robots that report a charge level instead of a voltage. */
function BatteryLevelRow({ level, locale }: BatteryLevelRowProps): ReactElement {
  return (
    <div className="edu-robot-link-row">
      <span>{t('ROBOT_LINK_BATTERY', undefined, locale)}</span>
      <BatteryGauge
        level={level}
        percent={BATTERY_LEVEL_PERCENT[level]}
        text={t(BATTERY_LEVEL_KEYS[level], undefined, locale)}
      />
    </div>
  );
}

interface BatteryGaugeProps {
  level: BatteryLevel;
  percent: number;
  /** The charge in words, for screen readers and the tooltip. */
  text: string;
}

/** A battery outline filled to the charge, coloured by its level. */
function BatteryGauge({ level, percent, text }: BatteryGaugeProps): ReactElement {
  return (
    <span
      className={`edu-battery-gauge ${level}`}
      style={{ '--edu-battery-level': `${percent}%` }}
      role="img"
      aria-label={text}
      title={text}
    />
  );
}

/** Returns the charge in percent (0–100), or null if the voltage isn't a number. */
export function batteryPercent(volts: string, range: VoltageRange): number | null {
  const value = Number(volts);
  if (volts.trim() === '' || !Number.isFinite(value)) return null;
  // The discharge curve isn't linear, so this is a rough estimate.
  const fraction = (value - range.empty) / (range.full - range.empty);
  return Math.round(Math.min(1, Math.max(0, fraction)) * 100);
}

/** The voltage for display in the locale, with one decimal; unchanged if it isn't a number. */
function formatVolts(volts: string, locale: string): string {
  const value = Number(volts);
  if (volts.trim() === '' || !Number.isFinite(value)) return volts;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);
}
