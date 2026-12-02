import { t } from '@edulab/i18n';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FormEvent, ReactElement } from 'react';
import { Icon } from '../icons/icon.js';
import { isValidProgramName } from '../store/program_slice.js';
import { useLabStore } from '../store/use_lab_store.js';
import './program_chip.css';

/** The dialog the chip's menu has opened. */
type ProgramDialog = 'rename' | 'new';

/** The program's name at the start of the tab bar, with a menu of what acts on the program. */
export function ProgramChip(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const programName = useLabStore((s) => s.programName);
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
    // An unchanged program is replaced without asking.
    if (next === 'new' && !useLabStore.getState().labChanged) {
      useLabStore.getState().newProgram();
    } else {
      setDialog(next);
    }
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
  // Spaces at the ends are dropped, not counted as a mistake.
  const valid = isValidProgramName(name.trim());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    useLabStore.getState().setProgramName(name.trim());
    onClose();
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
              useLabStore.getState().newProgram();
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
