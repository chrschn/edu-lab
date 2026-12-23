/** The open program in the cloud: opening, saving, autosave, and versions on each run. */
import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type { ProgramDraft, ProgramSummary, SessionUser, VersionTrigger } from '@edulab/protocol';
import {
  AddVersionResponseSchema,
  OkResponseSchema,
  ProgramResponseSchema,
  SaveDraftResponseSchema,
  SessionResponseSchema,
  VersionContentResponseSchema,
  numberedProgramName,
  programFileName,
} from '@edulab/protocol';
import { currentProgramDraft } from '../share/share_link.js';
import { useLabStore } from '../store/use_lab_store.js';
import { ApiError, apiErrorKey, apiRequest } from './api_client.js';
import type { SaveOutcome } from './save_queue.js';
import { SaveQueue } from './save_queue.js';

/** Saves the draft this long after the last change… */
export const AUTOSAVE_DELAY_MS = 5000;
/** …but at least this often while the user keeps changing it. */
export const AUTOSAVE_MAX_DELAY_MS = 30_000;

const queue = new SaveQueue({
  onStatus: (status) => {
    if (status === 'retrying') useLabStore.getState().setSaveStatus('retrying');
  },
});

/** The JSON of the draft last saved or opened, so unchanged drafts aren't sent. */
let lastSavedJson: string | null = null;
/** Counts changes, so a save that finishes after a newer change leaves the lab unsaved. */
let changeCount = 0;
let autosaveTimer: number | null = null;
let firstUnsavedAt: number | null = null;

/** A program of a robot the lab doesn't offer: a retired one of a legacy program, or a disabled one. */
export class UnsupportedRobotError extends Error {
  constructor(readonly robot: string) {
    super(`Unsupported robot: ${robot}`);
    this.name = 'UnsupportedRobotError';
  }
}

/** The message that explains why opening or another request for a program failed. */
export function programErrorMessage(error: unknown, locale: string): string {
  return error instanceof UnsupportedRobotError
    ? t('PROGRAM_UNSUPPORTED_ROBOT', { robot: error.robot }, locale)
    : t(apiErrorKey(error), undefined, locale);
}

/** Throws if the program's robot isn't one the lab offers, which can't open the program. */
export function assertSupportedRobot({ robot }: Pick<ProgramSummary, 'robot'>): void {
  // The row keeps the robot of a migrated legacy program, while its draft names a robot of the lab.
  if (!getPlatformManifest(robot)) throw new UnsupportedRobotError(robot);
}

/** Asks the server who is logged in. */
export async function refreshSession(): Promise<SessionUser | null> {
  try {
    const response = await apiRequest(SessionResponseSchema, 'GET', '/api/account/me');
    useLabStore.getState().setSessionUser(response.user);
    useLabStore.getState().setChatDebugConfig(Boolean(response.chatDebug), response.productionUrl);
    return response.user;
  } catch {
    useLabStore.getState().setSessionUser(null);
    return null;
  }
}

/** Logs out; the open program stays in the lab, but no longer in the cloud. */
export async function logOut(): Promise<void> {
  await flushAutosave();
  try {
    await apiRequest(OkResponseSchema, 'POST', '/api/account/logout', {});
  } finally {
    queue.clear();
    useLabStore.getState().setSessionUser(null);
  }
}

/** The outcome of a failed save: retried when the server is busy or unreachable. */
function failedSave(error: unknown): SaveOutcome {
  const { setSaveStatus, setSessionUser } = useLabStore.getState();
  if (!(error instanceof ApiError)) return { kind: 'retry' };
  if (error.status === 429) {
    return {
      kind: 'retry',
      ...(error.retryAfter !== undefined ? { afterMs: error.retryAfter * 1000 } : {}),
    };
  }
  if (error.status === 0 || error.status >= 500) return { kind: 'retry' };
  if (error.status === 409) {
    setSaveStatus('conflict');
  } else if (error.status === 401) {
    // The session ended, e.g. a group member's after two hours.
    setSessionUser(null);
  } else {
    setSaveStatus('unsaved');
  }
  return { kind: 'drop' };
}

/** Saves the draft if it changed since the last save. */
async function saveDraft(): Promise<SaveOutcome> {
  const { cloudProgram, setSaveStatus } = useLabStore.getState();
  if (!cloudProgram) return { kind: 'drop' };
  const draft = currentProgramDraft();
  const json = JSON.stringify(draft);
  const changesBefore = changeCount;
  if (json === lastSavedJson) {
    setSaveStatus('saved');
    return { kind: 'done' };
  }
  setSaveStatus('saving');
  try {
    const { revision } = await apiRequest(
      SaveDraftResponseSchema,
      'PUT',
      `/api/programs/${cloudProgram.id}/draft`,
      { revision: cloudProgram.revision, draft },
    );
    // Another program was opened, or saved as a new one, while this one's draft was sent.
    if (useLabStore.getState().cloudProgram?.id !== cloudProgram.id) return { kind: 'done' };
    lastSavedJson = json;
    firstUnsavedAt = null;
    useLabStore.setState({
      cloudProgram: { id: cloudProgram.id, revision },
      saveStatus: changeCount === changesBefore ? 'saved' : 'unsaved',
    });
    return { kind: 'done' };
  } catch (error) {
    return failedSave(error);
  }
}

/** Saves the draft soon: after a pause in the changes, or after at most 30 s of them. */
function scheduleAutosave(): void {
  const now = Date.now();
  firstUnsavedAt ??= now;
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  const delay = Math.min(AUTOSAVE_DELAY_MS, firstUnsavedAt + AUTOSAVE_MAX_DELAY_MS - now);
  autosaveTimer = window.setTimeout(
    () => {
      autosaveTimer = null;
      queue.enqueue('draft', saveDraft);
    },
    Math.max(0, delay),
  );
}

/** Saves the draft now, e.g. before a run or logging out. */
export function flushAutosave(): Promise<void> {
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  autosaveTimer = null;
  if (!useLabStore.getState().cloudProgram) return Promise.resolve();
  queue.enqueue('draft', saveDraft);
  queue.flush();
  return Promise.resolve();
}

/**
 * Adds a version of the open program, if it changed since the latest one. A version still
 * waiting for the server is replaced by this one.
 */
export function recordVersion(trigger: Exclude<VersionTrigger, 'import'>, label?: string): void {
  const { cloudProgram } = useLabStore.getState();
  if (!cloudProgram) return;
  // The version is of what ran now, not of what the lab holds when the server is reached.
  const program = currentProgramDraft();
  queue.enqueue('version', async () => {
    try {
      await apiRequest(
        AddVersionResponseSchema,
        'POST',
        `/api/programs/${cloudProgram.id}/versions`,
        {
          trigger,
          program,
          ...(label ? { label } : {}),
        },
      );
      return { kind: 'done' };
    } catch (error) {
      return failedSave(error);
    }
  });
  void flushAutosave();
}

/** Shows `draft` in the lab as the cloud program `id`, named `name`. */
function openDraft(draft: ProgramDraft, name: string, id: string, revision: number): void {
  queue.clear();
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  autosaveTimer = null;
  const store = useLabStore.getState();
  // Not in the cloud while it loads, so loading doesn't count as a change to save.
  store.setCloudProgram(null);
  // The open drawer is the user's layout, not part of the program.
  const { activeDrawer } = store;
  store.loadSharedProgram(draft);
  useLabStore.setState({ activeDrawer });
  // Opened from the landing page, the program is shown in the lab.
  store.setShowLanding(false);
  store.setProgramName(name);
  store.markLabUnchanged();
  store.setCloudProgram({ id, revision });
  lastSavedJson = JSON.stringify(currentProgramDraft());
  firstUnsavedAt = null;
}

/** Opens a program of the cloud in the lab. */
export async function openCloudProgram(id: string): Promise<void> {
  const { program, draft } = await apiRequest(ProgramResponseSchema, 'GET', `/api/programs/${id}`);
  assertSupportedRobot(program);
  openDraft(draft, program.name, program.id, program.revision);
}

/** Stores the lab's program in the cloud under `name`, and opens it there. */
export async function saveToCloud(name: string): Promise<void> {
  const draft = currentProgramDraft();
  const { program } = await apiRequest(ProgramResponseSchema, 'POST', '/api/programs', {
    name,
    draft,
  });
  const store = useLabStore.getState();
  store.setProgramName(name);
  store.markLabUnchanged();
  store.setCloudProgram({ id: program.id, revision: program.revision });
  lastSavedJson = JSON.stringify(draft);
  recordVersion('save');
}

/** Copies a program, e.g. a teacher's template, into the user's own and opens the copy. */
export async function copyCloudProgram(id: string, name?: string): Promise<void> {
  const { program, draft } = await apiRequest(
    ProgramResponseSchema,
    'POST',
    `/api/programs/${id}/copy`,
    name ? { name } : {},
  );
  assertSupportedRobot(program);
  openDraft(draft, program.name, program.id, program.revision);
}

/**
 * Opens a version of a program, which then becomes its latest version.
 * @param isLatest Whether it is the program's latest version.
 */
export async function openVersion(
  programId: string,
  versionId: string,
  isLatest: boolean,
): Promise<void> {
  const [{ program, draft }, { program: content }] = await Promise.all([
    apiRequest(ProgramResponseSchema, 'GET', `/api/programs/${programId}`),
    apiRequest(
      VersionContentResponseSchema,
      'GET',
      `/api/programs/${programId}/versions/${versionId}`,
    ),
  ]);
  assertSupportedRobot(program);
  // The draft is replaced, so its changes since the latest version are kept as one; an open
  // program's are in the lab, possibly not saved yet.
  const isOpen = useLabStore.getState().cloudProgram?.id === programId;
  const { version: added } = await apiRequest(
    AddVersionResponseSchema,
    'POST',
    `/api/programs/${programId}/versions`,
    { trigger: 'save', program: isOpen ? currentProgramDraft() : draft },
  );
  // Unchanged since the chosen version, the draft opens instead, keeping where its blocks are.
  if (isLatest && !added) {
    if (!isOpen) openDraft(draft, program.name, program.id, program.revision);
    return;
  }
  openDraft(content, program.name, program.id, program.revision);
  // Not the saved draft any more, so it is saved, and the restore becomes a version.
  lastSavedJson = null;
  recordVersion('restore');
}

/** Adds a version of the open program now, if it changed since the latest one. */
export async function saveVersionNow(): Promise<void> {
  const { cloudProgram } = useLabStore.getState();
  if (!cloudProgram) return;
  await apiRequest(AddVersionResponseSchema, 'POST', `/api/programs/${cloudProgram.id}/versions`, {
    trigger: 'save',
    program: currentProgramDraft(),
  });
  void flushAutosave();
}

/** Opens the version saved in the cloud, dropping the lab's conflicting changes. */
export async function reloadCloudProgram(): Promise<void> {
  const { cloudProgram } = useLabStore.getState();
  if (cloudProgram) await openCloudProgram(cloudProgram.id);
}

/** Saves the lab's program as a new one, e.g. after another tab changed the open one. */
export async function saveAsCopy(): Promise<void> {
  const { programName } = useLabStore.getState();
  for (let n = 2; ; n++) {
    try {
      await saveToCloud(numberedProgramName(programFileName(programName), n));
      return;
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'name_taken' || n > 50) throw error;
    }
  }
}

/** Watches the lab: changes are autosaved, and each simulation run adds a version. */
export function initCloudPrograms(): void {
  useLabStore.subscribe((state, prev) => {
    if (!state.cloudProgram) return;
    if (state.simRunning && !prev.simRunning) recordVersion('run_sim');
    if (
      state.workspaceState !== prev.workspaceState ||
      state.configuration !== prev.configuration ||
      state.activeExtensions !== prev.activeExtensions
    ) {
      if (state.cloudProgram !== prev.cloudProgram) return;
      // Blockly showing an opened program, or one in another language, changes nothing in it.
      if (state.saveStatus === 'saved' && JSON.stringify(currentProgramDraft()) === lastSavedJson) {
        return;
      }
      changeCount++;
      if (state.saveStatus === 'saved') useLabStore.setState({ saveStatus: 'unsaved' });
      if (state.saveStatus !== 'conflict') scheduleAutosave();
    }
  });
  // The last changes are sent as the page closes; the browser finishes the request.
  window.addEventListener('pagehide', () => {
    const { cloudProgram, saveStatus } = useLabStore.getState();
    if (!cloudProgram || saveStatus === 'saved' || saveStatus === 'conflict') return;
    const draft = currentProgramDraft();
    if (JSON.stringify(draft) === lastSavedJson) return;
    void apiRequest(
      SaveDraftResponseSchema,
      'PUT',
      `/api/programs/${cloudProgram.id}/draft`,
      { revision: cloudProgram.revision, draft },
      { keepalive: true },
    ).catch(() => undefined);
  });
}
