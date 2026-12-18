/** The serial monitor: what programs print in the simulation and on the robot. */
import type { LabSlice } from './lab_state.js';

/** Where a line of the serial monitor comes from. */
export type SerialSource = 'sim' | 'robot';

/** A printed line, or a marker between runs. */
export interface SerialLine {
  id: number;
  source: SerialSource;
  kind: 'line' | 'marker';
  text: string;
}

/** The serial monitor keeps this many lines; older ones are dropped. */
export const SERIAL_LINE_LIMIT = 1000;
/** Maximum characters kept per pending or committed serial line. */
export const SERIAL_MAX_LINE_LENGTH = 4_096;

export interface SerialMonitorSlice {
  serialLines: SerialLine[];
  /** The unfinished last line of each source, shown until its line break arrives. */
  serialPending: Readonly<Record<SerialSource, string>>;
  /** Whether lines arrived while the serial monitor's drawer was closed; opening it clears this. */
  serialUnread: boolean;
  /** Adds printed text, which may hold several lines or end within one. */
  appendSerialText: (source: SerialSource, text: string) => void;
  /** Adds a marker line, e.g. when a run starts; ends the source's unfinished line. */
  addSerialMarker: (source: SerialSource, text: string) => void;
  clearSerial: () => void;
}

const NO_PENDING: Readonly<Record<SerialSource, string>> = { sim: '', robot: '' };

let nextLineId = 1;

/** The newest {@link SERIAL_LINE_LIMIT} lines of `lines`. */
function capped(lines: SerialLine[]): SerialLine[] {
  return lines.length > SERIAL_LINE_LIMIT ? lines.slice(-SERIAL_LINE_LIMIT) : lines;
}

export const createSerialMonitorSlice: LabSlice<SerialMonitorSlice> = (set) => ({
  serialLines: [],
  serialPending: NO_PENDING,
  serialUnread: false,

  appendSerialText: (source, text) =>
    set((state) => {
      const parts = (state.serialPending[source] + text).split(/\r?\n/);
      // The text after the last line break is unfinished, an empty string if there is none.
      let pending = parts.pop() ?? '';
      const added: SerialLine[] = [];
      for (const part of parts) {
        added.push({
          id: nextLineId++,
          source,
          kind: 'line',
          text: part.slice(0, SERIAL_MAX_LINE_LENGTH),
        });
      }
      // Flush oversized unterminated chunks so `serialPending` cannot grow without bound.
      if (pending.length > SERIAL_MAX_LINE_LENGTH) {
        const overflow = pending.slice(-SERIAL_MAX_LINE_LENGTH * SERIAL_LINE_LIMIT);
        for (
          let i = 0;
          i + SERIAL_MAX_LINE_LENGTH <= overflow.length;
          i += SERIAL_MAX_LINE_LENGTH
        ) {
          added.push({
            id: nextLineId++,
            source,
            kind: 'line',
            text: overflow.slice(i, i + SERIAL_MAX_LINE_LENGTH),
          });
        }
        pending = overflow.slice(overflow.length - (overflow.length % SERIAL_MAX_LINE_LENGTH));
      }
      return {
        serialLines:
          added.length > 0 ? capped([...state.serialLines, ...added]) : state.serialLines,
        serialPending: { ...state.serialPending, [source]: pending },
        serialUnread: state.serialUnread || (state.activeDrawer !== 'serial' && text !== ''),
      };
    }),
  addSerialMarker: (source, text) =>
    set((state) => {
      const unfinished = state.serialPending[source];
      const lines: SerialLine[] = unfinished
        ? [{ id: nextLineId++, source, kind: 'line', text: unfinished }]
        : [];
      lines.push({ id: nextLineId++, source, kind: 'marker', text });
      return {
        serialLines: capped([...state.serialLines, ...lines]),
        serialPending: { ...state.serialPending, [source]: '' },
      };
    }),
  clearSerial: () => set({ serialLines: [], serialPending: NO_PENDING, serialUnread: false }),
});
