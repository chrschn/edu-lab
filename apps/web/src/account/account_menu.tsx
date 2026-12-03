import { t } from '@edulab/i18n';
import { formatClassCode } from '@edulab/protocol';
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { logOut } from '../api/cloud_programs.js';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import './account.css';

/** The top bar's login button, or the logged-in user's menu. */
export function AccountMenu(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const user = useLabStore((s) => s.sessionUser);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  if (!user) {
    return (
      <button
        className="edu-nav-btn"
        onClick={() => useLabStore.getState().setAccountDialog('login')}
      >
        <Icon name="login" />
        {t('MENU_LOGIN', undefined, locale)}
      </button>
    );
  }

  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="edu-account-menu">
      <button
        className="edu-nav-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('ACCOUNT_MENU', undefined, locale)}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="account" />
        <span>{user.account}</span>
      </button>
      {open && (
        <div className="edu-account-popover" role="menu">
          <div className="edu-account-popover-head">
            <strong>{user.account}</strong>
            <span>
              {user.group
                ? `${user.group.name} · ${formatClassCode(user.group.classCode)}`
                : (user.email ?? t('ACCOUNT_OWN', undefined, locale))}
            </span>
          </div>
          <button
            role="menuitem"
            onClick={() =>
              choose(() => {
                const store = useLabStore.getState();
                store.setSection('lab');
                store.setProgramDialog('open');
              })
            }
          >
            <Icon name="openProgram" />
            {t('PROGRAM_OPEN', undefined, locale)}
          </button>
          <button
            role="menuitem"
            onClick={() => choose(() => useLabStore.getState().setSection('account'))}
          >
            <Icon name="account" />
            {t(user.kind === 'account' ? 'ACCOUNT_VIEW_GROUPS' : 'ACCOUNT_VIEW', undefined, locale)}
          </button>
          <a role="menuitem" href="/privacy" target="_blank" rel="noopener">
            <Icon name="statusInfo" />
            {t('PRIVACY_TITLE', undefined, locale)}
          </a>
          <button role="menuitem" onClick={() => choose(() => void logOut())}>
            <Icon name="logout" />
            {t('LOGOUT', undefined, locale)}
          </button>
        </div>
      )}
    </div>
  );
}
