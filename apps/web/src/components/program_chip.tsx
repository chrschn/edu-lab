import { t } from '@edulab/i18n';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent, ReactElement } from 'react';
import { OkResponseSchema, canOwnGroups } from '@edulab/protocol';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import type { SaveStatus } from '../store/cloud_slice.js';
import { isValidProgramName } from '../store/program_slice.js';
import { useLabStore } from '../store/use_lab_store.js';
import './program_chip.css';

/** The dialog the chip's menu has opened. */
type ProgramDialog = 'rename' | 'new';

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
  const openCloudDialog = (dialog: 'save' | 'open' | 'version' | 'share') => {
    setOpen(false);
    useLabStore.getState().setProgramDialog(dialog);
  };

  return (
    <div ref={rootRef} className="edu-program-chip">
      <button
        type="button"
        className="edu-program-chip-btn"
        title={menuLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span>{programName}</span>
        <Icon name="chevronDown" />
      </button>
      {loggedIn && <SaveStatusBadge />}
      {open && (
        <div className="edu-program-menu" role="menu" aria-label={menuLabel}>
          <button type="button" role="menuitem" onClick={() => choose('rename')}>
            <Icon name="pen" />
            {t('PROGRAM_RENAME', undefined, locale)}
          </button>
          <button type="button" role="menuitem" onClick={() => choose('new')}>
            <Icon name="newProgram" />
            {t('PROGRAM_NEW', undefined, locale)}
          </button>
          {loggedIn && (
            <>
              {!inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('save')}>
                  <Icon name="save" />
                  {t('PROGRAM_SAVE', undefined, locale)}
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => openCloudDialog('open')}>
                <Icon name="openProgram" />
                {t('PROGRAM_OPEN', undefined, locale)}
              </button>
              {inCloud && (
                <button type="button" role="menuitem" onClick={() => openCloudDialog('version')}>
                  <Icon name="versions" />
                  {t('VERSION_SAVE_TITLE', undefined, locale)}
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
        createPortal(<RenameDialog onClose={() => setDialog(null)} />, document.body)}
      {dialog === 'new' &&
        createPortal(<NewProgramDialog onClose={() => setDialog(null)} />, document.body)}
    </div>
  );
}

/** Asks for the program's new name. */
function RenameDialog({ onClose }: { onClose: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [name, setName] = useState(() => useLabStore.getState().programName);
  const [error, setError] = useState<string | null>(null);
  // Spaces at the ends are dropped, not counted as a mistake.
  const valid = isValidProgramName(name.trim());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const { cloudProgram, setProgramName } = useLabStore.getState();
    if (!cloudProgram) {
      setProgramName(name.trim());
      onClose();
      return;
    }
    apiRequest(OkResponseSchema, 'PATCH', `/api/programs/${cloudProgram.id}`, {
      name: name.trim(),
    })
      .then(() => {
        setProgramName(name.trim());
        onClose();
      })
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
          <span>{t('PROGRAM_RENAME_TITLE', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body">
          <label className="edu-program-name-field">
            {t('PROGRAM_NAME_LABEL', undefined, locale)}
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
              {t('PROGRAM_NAME_INVALID', undefined, locale)}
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
  local: 'statusInfo',
  saved: 'statusSuccess',
  saving: 'save',
  unsaved: 'save',
  retrying: 'statusWarning',
  conflict: 'statusError',
};

/** Whether the program is saved in the cloud; a click on an unsaved one asks for a name. */
function SaveStatusBadge(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const status = useLabStore((s) => s.saveStatus);
  const label = t(`SAVE_STATUS_${status}`, undefined, locale);
  return (
    <button
      type="button"
      className={`edu-save-status ${status}`}
      title={label}
      onClick={() => {
        if (status === 'local') useLabStore.getState().setProgramDialog('save');
      }}
    >
      <Icon name={SAVE_STATUS_ICONS[status]} />
      <span>{label}</span>
    </button>
  );
}
