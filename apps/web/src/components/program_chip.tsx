import { t } from '@edulab/i18n';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactElement } from 'react';
import {
  ItemNameSchema,
  OkResponseSchema,
  canOwnGroups,
  isValidProgramName,
} from '@edulab/protocol';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { flushAutosave, saveToCloud } from '../api/cloud_programs.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import type { ProgramDialog as ProgramDialogKind, SaveStatus } from '../store/cloud_slice.js';
import { useLabStore } from '../store/use_lab_store.js';
import './program_chip.css';

/** The dialog the chip's menu has opened. */
type ProgramDialog = 'rename' | 'new';

/**
 * Saves the program: asks for its name, after a login if no one is logged in, or saves the
 * changes of a cloud program right away.
 */
export function requestSave(): void {
  const { sessionUser, cloudProgram, setAccountDialog, setProgramDialog } = useLabStore.getState();
  if (!sessionUser) setAccountDialog('save');
  else if (!cloudProgram) setProgramDialog('save');
  else void flushAutosave();
}

/** Renames the program, in the cloud too if it is saved there; throws if the server refuses. */
async function renameProgram(name: string): Promise<void> {
  const { cloudProgram, setProgramName } = useLabStore.getState();
  if (cloudProgram) {
    await apiRequest(OkResponseSchema, 'PATCH', `/api/programs/${cloudProgram.id}`, { name });
  }
  setProgramName(name);
}

/** The program's name at the start of the tab bar, with a menu of what acts on the program. */
export function ProgramChip(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const programName = useLabStore((s) => s.programName);
  const loggedIn = useLabStore((s) => s.sessionUser !== null);
  const canShare = useLabStore((s) => s.sessionUser !== null && canOwnGroups(s.sessionUser));
  const inCloud = useLabStore((s) => s.cloudProgram !== null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<ProgramDialog | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuLabel = t('PROGRAM_MENU', undefined, locale);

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

  // Ctrl+S (⌘S) saves instead of the browser's "save page".
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') {
        return;
      }
      e.preventDefault();
      const { accountDialog, programDialog } = useLabStore.getState();
      if (!accountDialog && !programDialog) requestSave();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);

  const choose = (next: ProgramDialog) => {
    setOpen(false);
    // An unchanged or saved program is replaced without asking.
    const { labChanged, cloudProgram } = useLabStore.getState();
    if (next === 'new' && (!labChanged || cloudProgram)) {
      startNewProgram();
    } else {
      setDialog(next);
    }
  };
  const openCloudDialog = (dialog: ProgramDialogKind) => {
    setOpen(false);
    useLabStore.getState().setProgramDialog(dialog);
  };

  return (
    <div ref={rootRef} className="edu-program-chip">
      <div className="edu-program-chip-box">
        <SaveStatusIcon />
        <ProgramNameInput key={programName} />
        <button
          type="button"
          className="edu-program-chip-btn"
          title={menuLabel}
          aria-label={menuLabel}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="chevronDown" />
        </button>
      </div>
      {open && (
        <div className="edu-program-menu" role="menu" aria-label={menuLabel}>
          <button type="button" role="menuitem" onClick={() => choose('new')}>
            <Icon name="newProgram" />
            {t('PROGRAM_NEW', undefined, locale)}
          </button>
          {loggedIn && (
            <button type="button" role="menuitem" onClick={() => openCloudDialog('open')}>
              <Icon name="openProgram" />
              {t('PROGRAM_OPEN', undefined, locale)}
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => choose('rename')}>
            <Icon name="pen" />
            {t('PROGRAM_RENAME', undefined, locale)}
          </button>
          {loggedIn && (
            <>
              {!inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('save')}>
                  <Icon name="fileSave" />
                  {t('PROGRAM_SAVE', undefined, locale)}
                </button>
              )}
              {inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('saveAs')}>
                  <Icon name="fileSave" />
                  {t('PROGRAM_SAVE_AS', undefined, locale)}
                </button>
              )}
              {inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('version')}>
                  <Icon name="star" />
                  {t('VERSION_SAVE_TITLE', undefined, locale)}
                </button>
              )}
              {inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('versions')}>
                  <Icon name="versions" />
                  {t('VERSION_HISTORY', undefined, locale)}
                </button>
              )}
              {inCloud && canShare && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('share')}>
                  <Icon name="group" />
                  {t('SHARE_GROUP_TITLE', undefined, locale)}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {/* In the body, as the tab bar's stacking context would keep them below the top bar. */}
      {dialog === 'rename' &&
        createPortal(
          <RenameDialog
            initialName={programName ?? ''}
            onRename={renameProgram}
            onClose={() => setDialog(null)}
          />,
          document.body,
        )}
      {dialog === 'new' &&
        createPortal(<NewProgramDialog onClose={() => setDialog(null)} />, document.body)}
    </div>
  );
}

/**
 * The program's name, edited in place; a name for an unsaved program saves it. Without a login,
 * focusing it asks to log in instead.
 */
function ProgramNameInput(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const programName = useLabStore((s) => s.programName);
  // The default name stays in generated code, but shows here as the "unnamed" hint.
  const shown = programName ?? '';
  const [draft, setDraft] = useState(shown);
  const cancelled = useRef(false);
  const valid = draft.trim() === '' || isValidProgramName(draft.trim());

  const commit = () => {
    const name = draft.trim();
    if (cancelled.current || name === '' || name === shown || !isValidProgramName(name)) {
      cancelled.current = false;
      setDraft(shown);
      return;
    }
    const { cloudProgram, sessionUser, showToast } = useLabStore.getState();
    const done = !cloudProgram && sessionUser ? saveToCloud(name) : renameProgram(name);
    done
      .then(() => {
        if (!cloudProgram) showToast('success', t('PROGRAM_SAVED', undefined, locale));
      })
      .catch((err: unknown) => {
        setDraft(shown);
        showToast('error', t(apiErrorKey(err), undefined, locale));
      });
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };

  return (
    <input
      className="edu-program-name"
      value={draft}
      placeholder={t('PROGRAM_UNNAMED', undefined, locale)}
      aria-label={t('PROGRAM_NAME_LABEL', undefined, locale)}
      aria-invalid={!valid}
      title={valid ? undefined : t('PROGRAM_NAME_INVALID', undefined, locale)}
      maxLength={80}
      size={Math.max(draft.length, t('PROGRAM_UNNAMED', undefined, locale).length, 4)}
      onFocus={(e) => {
        if (useLabStore.getState().sessionUser) return;
        e.currentTarget.blur();
        requestSave();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={commit}
    />
  );
}

/** What a rename dialog renames, and the names it allows and the texts it shows for that. */
const RENAMED = {
  program: {
    isValid: isValidProgramName,
    title: 'PROGRAM_RENAME_TITLE',
    label: 'PROGRAM_NAME_LABEL',
    invalid: 'PROGRAM_NAME_INVALID',
  },
  configuration: {
    isValid: (name: string) => ItemNameSchema.safeParse(name).success,
    title: 'CONFIGURATION_RENAME_TITLE',
    label: 'CONFIGURATION_NAME_LABEL',
    invalid: 'CONFIGURATION_NAME_INVALID',
  },
} as const;

/** Asks for a new name of a program or configuration and renames it with `onRename`, which throws if refused. */
export function RenameDialog({
  kind = 'program',
  initialName,
  onRename,
  onClose,
}: {
  kind?: keyof typeof RENAMED;
  initialName: string;
  onRename: (name: string) => Promise<void>;
  onClose: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const texts = RENAMED[kind];
  // Spaces at the ends are dropped, not counted as a mistake.
  const valid = texts.isValid(name.trim());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onRename(name.trim())
      .then(onClose)
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <div className="edu-modal-backdrop" onClick={onClose}>
      <form
        className="edu-modal edu-program-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="edu-modal-header">
          <span>{t(texts.title, undefined, locale)}</span>
        </div>
        <div className="edu-modal-body">
          <label className="edu-program-name-field">
            {t(texts.label, undefined, locale)}
            <input
              className={valid ? '' : 'invalid'}
              value={name}
              maxLength={255}
              aria-invalid={!valid}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          {!valid && (
            <p className="edu-program-name-error" role="alert">
              {t(texts.invalid, undefined, locale)}
            </p>
          )}
          {error && (
            <p className="edu-program-name-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={onClose}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button type="submit" className="edu-modal-btn primary" disabled={!valid}>
            {t('BUTTON_RENAME', undefined, locale)}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Asks before a changed program is replaced by a new one. */
function NewProgramDialog({ onClose }: { onClose: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);

  return (
    <div className="edu-modal-backdrop" onClick={onClose}>
      <div className="edu-modal edu-program-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="edu-modal-header">
          <span>{t('PROGRAM_NEW', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body">
          <div className="edu-modal-warning">
            <Icon name="statusWarning" />
            <p>{t('PROGRAM_NEW_WARNING', undefined, locale)}</p>
          </div>
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={onClose}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button
            type="button"
            className="edu-modal-btn primary"
            onClick={() => {
              startNewProgram();
              onClose();
            }}
            autoFocus
          >
            {t('BUTTON_CONTINUE', undefined, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Replaces the program with a new one, which a logged-in user names and saves right away. */
function startNewProgram(): void {
  const store = useLabStore.getState();
  store.newProgram();
  if (store.sessionUser) store.setProgramDialog('save');
}

const SAVE_STATUS_ICONS: Readonly<Record<SaveStatus, IconName>> = {
  local: 'fileSave',
  saved: 'check',
  saving: 'fileSave',
  unsaved: 'fileSave',
  retrying: 'statusWarning',
  conflict: 'statusError',
};

/** The save state at the start of the name box; a click saves the program. */
function SaveStatusIcon(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const status = useLabStore((s) => s.saveStatus);
  // A program not in the cloud is offered for saving, also before a login.
  const label =
    status === 'local'
      ? t('PROGRAM_SAVE_TOOLTIP', undefined, locale)
      : t(`SAVE_STATUS_${status}`, undefined, locale);
  return (
    <button
      type="button"
      className={`edu-save-status ${status}`}
      title={label}
      aria-label={label}
      onClick={requestSave}
    >
      <Icon name={SAVE_STATUS_ICONS[status]} />
    </button>
  );
}
