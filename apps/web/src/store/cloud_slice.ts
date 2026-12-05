/** The logged-in user, and the program they have open in the cloud. */
import type { SessionUser } from '@edulab/protocol';
import type { LabSlice } from './lab_state.js';

/** Whether the open program is stored: only locally, saved, or on its way. */
export type SaveStatus = 'local' | 'saved' | 'saving' | 'unsaved' | 'retrying' | 'conflict';

/** The open program's place in the cloud. */
export interface CloudProgram {
  id: string;
  /** The revision of the draft the lab last saved or opened. */
  revision: number;
}

/** The account dialogs: logging in (also as a group member), signing up, or logging in to save. */
export type AccountDialog = 'login' | 'signup' | 'save';

/**
 * The program dialogs of the chip's menu; `saveAs` saves the open program as a new one, and
 * `versions` opens its versions.
 */
export type ProgramDialog = 'save' | 'saveAs' | 'open' | 'versions' | 'version' | 'share';

export interface CloudSlice {
  sessionUser: SessionUser | null;
  /** Whether the server was asked who is logged in. */
  sessionChecked: boolean;
  cloudProgram: CloudProgram | null;
  saveStatus: SaveStatus;
  accountDialog: AccountDialog | null;
  /** A class code from a login card's link, for the login dialog's group tab. */
  loginClassCode: string | null;
  programDialog: ProgramDialog | null;
  setSessionUser: (user: SessionUser | null) => void;
  setCloudProgram: (program: CloudProgram | null) => void;
  setSaveStatus: (status: SaveStatus) => void;
  setAccountDialog: (dialog: AccountDialog | null) => void;
  setProgramDialog: (dialog: ProgramDialog | null) => void;
}

export const createCloudSlice: LabSlice<CloudSlice> = (set) => ({
  sessionUser: null,
  sessionChecked: false,
  cloudProgram: null,
  saveStatus: 'local',
  accountDialog: null,
  loginClassCode: null,
  programDialog: null,
  setSessionUser: (sessionUser) =>
    set((state) => ({
      sessionUser,
      sessionChecked: true,
      // Logging out leaves the program open, but no longer in the cloud.
      ...(sessionUser ? {} : { cloudProgram: null, saveStatus: 'local' as const }),
      ...(sessionUser || state.section !== 'account' ? {} : { section: 'lab' as const }),
    })),
  setCloudProgram: (cloudProgram) =>
    set({ cloudProgram, saveStatus: cloudProgram ? 'saved' : 'local' }),
  setSaveStatus: (saveStatus) => set({ saveStatus }),
  setAccountDialog: (accountDialog) => set({ accountDialog }),
  setProgramDialog: (programDialog) => set({ programDialog }),
});
