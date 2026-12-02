/** The active extensions of the robot and the loaded MakeCode extensions. */
import type { LoadedPxtExtension } from '@edulab/extensions-pxt';
import type { ExtensionId } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

export interface ExtensionsSlice {
  activeExtensions: ExtensionId[];
  loadedPxtExtensions: LoadedPxtExtension[];
  toggleExtension: (extId: ExtensionId) => void;
  /** Adds a loaded MakeCode extension, replacing one with the same ID. */
  addPxtExtension: (ext: LoadedPxtExtension) => void;
}

export const createExtensionsSlice: LabSlice<ExtensionsSlice> = (set, get) => ({
  // Set from the initial robot when the store is created.
  activeExtensions: [],
  loadedPxtExtensions: [],

  toggleExtension: (extId) => {
    if (get().manifest.builtinExtensions?.includes(extId)) return;
    const cur = get().activeExtensions;
    const next = cur.includes(extId) ? cur.filter((x) => x !== extId) : [...cur, extId];
    set({ activeExtensions: next, labChanged: true });
  },
  addPxtExtension: (ext) =>
    set((state) => ({
      loadedPxtExtensions: [...state.loadedPxtExtensions.filter((e) => e.id !== ext.id), ext],
    })),
});
