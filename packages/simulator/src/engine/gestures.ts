/** What the hub's motion sensor senses in the simulation: how it lies, and gestures. */

/** Which way the hub lies: `front` with its display up, as on a table, is the default. */
export type SimHubOrientation = 'front' | 'back' | 'up' | 'down' | 'left' | 'right';

export const SIM_HUB_ORIENTATIONS: readonly SimHubOrientation[] = [
  'front',
  'back',
  'up',
  'down',
  'left',
  'right',
];

/** Gestures that last a moment: a tap, shaking, and falling freely. */
export type SimGestureEvent = 'tapped' | 'shake' | 'freefall';

export const SIM_GESTURE_EVENTS: readonly SimGestureEvent[] = ['tapped', 'shake', 'freefall'];

/** How long a gesture is sensed, long enough for a program that polls it. */
export const GESTURE_EVENT_MS = 1000;

/** The gestures of one robot. */
export interface SimGestures {
  orientation: SimHubOrientation;
  /** Until when each gesture is sensed. */
  eventUntilMs: Partial<Record<SimGestureEvent, number>>;
}

/** The tilt about the x axis (pitch) and the y axis (roll) in degrees, for each orientation. */
const TILT: Readonly<Record<SimHubOrientation, readonly [number, number]>> = {
  front: [0, 0],
  back: [0, 180],
  up: [90, 0],
  down: [-90, 0],
  left: [0, 90],
  right: [0, -90],
};

export function hubTilt(orientation: SimHubOrientation): readonly [number, number] {
  return TILT[orientation];
}

/** The gesture sensor's readings, by mode: one for each orientation and gesture. */
export function gestureValues(gestures: SimGestures, nowMs: number): Record<string, boolean> {
  const values: Record<string, boolean> = {};
  for (const orientation of SIM_HUB_ORIENTATIONS) {
    values[orientation] = gestures.orientation === orientation;
  }
  for (const event of SIM_GESTURE_EVENTS) {
    values[event] = (gestures.eventUntilMs[event] ?? 0) > nowMs;
  }
  // The names of the micro:bit and the Calliope mini for lying display up or down.
  values.face_up = values.front;
  values.face_down = values.back;
  return values;
}
