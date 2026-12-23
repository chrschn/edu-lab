import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type {
  ConfigurationSummary,
  GroupDetail,
  GroupSharedItem,
  GroupSummary,
  MemberCard,
  ProgramSummary,
} from '@edulab/protocol';
import {
  ConfigurationListResponseSchema,
  GroupCardsResponseSchema,
  GroupDetailResponseSchema,
  GroupListResponseSchema,
  MemberCardsResponseSchema,
  NicknameSchema,
  OkResponseSchema,
  ProgramListResponseSchema,
  ProgramResponseSchema,
  canOwnGroups,
  formatClassCode,
  isRobotId,
} from '@edulab/protocol';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { apiErrorKey, apiRequest } from '../api/api_client.js';
import { loadCloudConfigurations } from '../api/cloud_configurations.js';
import {
  assertSupportedRobot,
  openCloudProgram,
  programErrorMessage,
  refreshSession,
} from '../api/cloud_programs.js';
import { openPlatform } from '../components/platform_card.js';
import { RenameDialog } from '../components/program_chip.js';
import { SiteFooter } from '../components/site_footer.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { useLabStore } from '../store/use_lab_store.js';
import { accountPanels } from './account_panels.js';
import { CardsDialog, joinUrl } from './login_cards.js';
import {
  CloudProgramPreview,
  RobotChips,
  ShareDialog,
  formatTime,
  robotName,
  robotsOf,
} from './program_dialogs.js';
import './account.css';

/** The logged-in user's profile, programs and, for own accounts, groups. */
export function AccountView(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const kind = useLabStore((s) => s.sessionUser?.kind);
  const chosen = useLabStore((s) => s.accountPanel);

  if (!kind) {
    return (
      <div className="edu-account-view">
        <p className="edu-empty-note">{t('ACCOUNT_ERROR_not_logged_in', undefined, locale)}</p>
      </div>
    );
  }
  const panels = accountPanels(kind);
  // A sub-page chosen by an earlier user may not exist for this one.
  const panel = panels.some((p) => p.id === chosen) ? chosen : 'profile';

  return (
    <div className="edu-account-view">
      <div className="edu-account-view-inner">
        <nav className="edu-account-nav">
          {panels.map(({ id, icon, labelKey }) => (
            <button
              key={id}
              type="button"
              className={panel === id ? 'active' : ''}
              onClick={() => useLabStore.getState().openAccount(id)}
            >
              <Icon name={icon} />
              {t(labelKey, undefined, locale)}
            </button>
          ))}
        </nav>
        <div className="edu-account-panel">
          {panel === 'profile' && <ProfilePanel />}
          {panel === 'programs' && <ProgramsPanel />}
          {panel === 'configurations' && <ConfigurationsPanel />}
          {panel === 'groups' && <GroupsPanel />}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}

/** An error or success line under a form. */
function Feedback({ error, done }: { error: string | null; done?: string | null }): ReactNode {
  if (error) {
    return (
      <p className="edu-account-error" role="alert">
        {error}
      </p>
    );
  }
  return done ? (
    <p className="edu-verified" role="status">
      <Icon name="statusSuccess" />
      {done}
    </p>
  ) : null;
}

/** Name, email, password, and deleting the account. */
function ProfilePanel(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const user = useLabStore((s) => s.sessionUser);
  if (!user) return null;
  return (
    <>
      <section className="edu-card">
        <h2>{t('ACCOUNT_PROFILE', undefined, locale)}</h2>
        <p>
          {t('ACCOUNT_NAME', undefined, locale)}: <strong>{user.account}</strong>
        </p>
        {user.group && (
          <p>
            {t('ACCOUNT_GROUP', undefined, locale)}: <strong>{user.group.name}</strong> ·{' '}
            <span className="edu-class-code-label">{formatClassCode(user.group.classCode)}</span>
          </p>
        )}
      </section>
      {user.kind === 'account' && <EmailCard />}
      {user.kind === 'account' && <PasswordCard />}
      {user.kind === 'account' && <DeleteAccountCard />}
    </>
  );
}

/** The user's own address, or under 16 their parents', and the age confirmation. */
function EmailCard(): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  const email = useLabStore((s) => s.sessionUser?.email ?? null);
  const verified = useLabStore((s) => s.sessionUser?.emailVerified ?? false);
  const confirmed = useLabStore((s) => s.sessionUser?.ageConfirmed16 ?? false);
  const [value, setValue] = useState(email ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  // Ticked by a user under 16 who now confirms their age; sent along with their own address.
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const own = confirmed || confirming;
  const trimmed = value.trim();
  const needsPassword = Boolean(trimmed) && (trimmed !== (email ?? '') || !verified || confirming);

  const confirmAge = (checked: boolean) => {
    setConfirming(checked);
    // The parents' address isn't taken over as the user's own unless typed again.
    setValue(checked ? '' : (email ?? ''));
    if (!checked) setCurrentPassword('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!needsPassword || !currentPassword) return;
    setError(null);
    setDone(null);
    apiRequest(OkResponseSchema, 'POST', '/api/account/email', {
      email: trimmed,
      currentPassword,
      ...(confirming ? { ageConfirmed16: true } : {}),
    })
      .then(() => {
        setConfirming(false);
        setCurrentPassword('');
        setDone(t('ACCOUNT_EMAIL_SENT', undefined, locale));
        void refreshSession();
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <form className="edu-card edu-account-form" onSubmit={submit}>
      <h2>{t(own ? 'ACCOUNT_EMAIL' : 'ACCOUNT_PARENTS_EMAIL', undefined, locale)}</h2>
      {email &&
        !confirming &&
        (verified ? (
          <span className="edu-verified">
            <Icon name="statusSuccess" />
            {t('ACCOUNT_EMAIL_VERIFIED', undefined, locale)}
          </span>
        ) : (
          <span className="edu-unverified">{t('ACCOUNT_EMAIL_UNVERIFIED', undefined, locale)}</span>
        ))}
      <p className="edu-account-hint">
        {t(
          confirming
            ? 'ACCOUNT_EMAIL_NEW_OWN'
            : confirmed
              ? 'ACCOUNT_EMAIL_HINT'
              : 'ACCOUNT_PARENTS_EMAIL_HINT',
          undefined,
          locale,
        )}
      </p>
      {!confirmed && (
        <label className="edu-account-check">
          <input
            type="checkbox"
            checked={confirming}
            onChange={(e) => confirmAge(e.target.checked)}
          />
          {t('SIGNUP_AGE_16', undefined, locale)}
        </label>
      )}
      <label className="edu-account-field">
        {t(own ? 'ACCOUNT_EMAIL' : 'ACCOUNT_PARENTS_EMAIL', undefined, locale)}
        <input
          type="email"
          value={value}
          autoComplete={own ? 'email' : 'off'}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      {needsPassword && (
        <label className="edu-account-field">
          {t('ACCOUNT_PASSWORD_CURRENT', undefined, locale)}
          <input
            type="password"
            value={currentPassword}
            autoComplete="current-password"
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </label>
      )}
      <div className="edu-account-actions">
        <button
          type="submit"
          className="edu-modal-btn primary"
          disabled={!needsPassword || !currentPassword}
        >
          {t(
            email === trimmed && !verified && !confirming
              ? 'ACCOUNT_EMAIL_RESEND'
              : 'ACCOUNT_EMAIL_SAVE',
            undefined,
            locale,
          )}
        </button>
      </div>
      <Feedback error={error} done={done} />
    </form>
  );
}

function PasswordCard(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [nextRepeat, setNextRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const passwordMismatch = Boolean(nextRepeat) && next !== nextRepeat;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== nextRepeat) {
      setError(t('PASSWORD_MISMATCH', undefined, locale));
      return;
    }
    setError(null);
    setDone(null);
    apiRequest(OkResponseSchema, 'POST', '/api/account/password', {
      currentPassword: current,
      newPassword: next,
    })
      .then(() => {
        setCurrent('');
        setNext('');
        setNextRepeat('');
        setDone(t('ACCOUNT_PASSWORD_CHANGED', undefined, locale));
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <form className="edu-card edu-account-form" onSubmit={submit}>
      <h2>{t('ACCOUNT_PASSWORD_CHANGE', undefined, locale)}</h2>
      <label className="edu-account-field">
        {t('ACCOUNT_PASSWORD_CURRENT', undefined, locale)}
        <input
          type="password"
          value={current}
          autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)}
        />
      </label>
      <label className="edu-account-field">
        {t('PASSWORD_NEW', undefined, locale)}
        <input
          type="password"
          value={next}
          minLength={8}
          autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)}
        />
      </label>
      <label className="edu-account-field">
        {t('PASSWORD_REPEAT', undefined, locale)}
        <input
          type="password"
          value={nextRepeat}
          minLength={8}
          autoComplete="new-password"
          onChange={(e) => setNextRepeat(e.target.value)}
        />
      </label>
      <p className="edu-account-hint">{t('PASSWORD_MIN_LENGTH', undefined, locale)}</p>
      <div className="edu-account-actions">
        <button
          type="submit"
          className="edu-modal-btn primary"
          disabled={!current || next.length < 8 || next !== nextRepeat}
        >
          {t('ACCOUNT_PASSWORD_CHANGE', undefined, locale)}
        </button>
      </div>
      <Feedback
        error={error ?? (passwordMismatch ? t('PASSWORD_MISMATCH', undefined, locale) : null)}
        done={done}
      />
    </form>
  );
}

function DeleteAccountCard(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!window.confirm(t('ACCOUNT_DELETE_CONFIRM', undefined, locale))) return;
    apiRequest(OkResponseSchema, 'DELETE', '/api/account', { password })
      .then(() => {
        useLabStore.getState().setSessionUser(null);
        useLabStore.getState().showToast('info', t('ACCOUNT_DELETED', undefined, locale));
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <form className="edu-card edu-account-form" onSubmit={submit}>
      <h2>{t('ACCOUNT_DELETE', undefined, locale)}</h2>
      <p className="edu-account-hint">{t('ACCOUNT_DELETE_HINT', undefined, locale)}</p>
      <label className="edu-account-field">
        {t('PASSWORD', undefined, locale)}
        <input
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <div className="edu-account-actions">
        <button type="submit" className="edu-modal-btn danger" disabled={!password}>
          <Icon name="trash" />
          {t('ACCOUNT_DELETE', undefined, locale)}
        </button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** Opens a cloud program in the lab, after asking if that would lose the lab's changes. */
function openInLab(id: string, locale: string, onError: (message: string) => void): void {
  const { labChanged, cloudProgram } = useLabStore.getState();
  if (
    !cloudProgram &&
    labChanged &&
    !window.confirm(t('PROGRAM_REPLACE_CONFIRM', undefined, locale))
  )
    return;
  openCloudProgram(id)
    .then(() => useLabStore.getState().setSection('lab'))
    .catch((err: unknown) => onError(programErrorMessage(err, locale)));
}

/** Renames one of the user's cloud programs, in the lab too if it is open there. */
async function renameCloudProgram(id: string, name: string): Promise<void> {
  await apiRequest(OkResponseSchema, 'PATCH', `/api/programs/${id}`, { name });
  const store = useLabStore.getState();
  if (store.cloudProgram?.id === id) store.setProgramName(name);
}

/** A row action shown as an icon, with its label as hover text. */
function RowAction({
  icon,
  label,
  onClick,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="edu-icon-btn"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

/** The ID of the chosen item, or of the first one if none of them is chosen. */
function shownItem(items: ReadonlyArray<{ id: string }>, chosen: string | null): string | null {
  return items.some((item) => item.id === chosen) ? chosen : (items[0]?.id ?? null);
}

/** A list row's name and details; with `onSelect`, a button that chooses the row. */
function RowMain({
  selected,
  onSelect,
  onOpen,
  children,
}: {
  selected: boolean;
  onSelect?: () => void;
  onOpen: () => void;
  children: ReactNode;
}): ReactElement {
  if (!onSelect) return <div className="edu-open-item-main">{children}</div>;
  return (
    <button
      type="button"
      className="edu-open-item-main"
      aria-pressed={selected}
      onClick={onSelect}
      onDoubleClick={onOpen}
    >
      {children}
    </button>
  );
}

/** A list beside a preview of its chosen program. */
function PreviewedList({
  programId,
  children,
}: {
  programId: string | null;
  children: ReactNode;
}): ReactElement {
  return (
    <div className="edu-program-browser">
      {children}
      <CloudProgramPreview programId={programId} />
    </div>
  );
}

/**
 * A list of programs, each opened in the lab with `onOpen`, and renamed or deleted if given; with
 * `preview`, the chosen one is shown beside the list.
 */
function ProgramList({
  programs,
  onOpen,
  openIcon,
  openLabel,
  onRename,
  onShare,
  onDelete,
  preview = false,
}: {
  programs: readonly ProgramSummary[] | null;
  onOpen: (program: ProgramSummary) => void;
  openIcon: IconName;
  openLabel: string;
  onRename?: (program: ProgramSummary) => void;
  onShare?: (program: ProgramSummary) => void;
  onDelete?: (program: ProgramSummary) => void;
  preview?: boolean;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [chosen, setChosen] = useState<string | null>(null);
  if (programs === null) return <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>;
  if (programs.length === 0) {
    return <p className="edu-empty-note">{t('PROGRAM_NONE', undefined, locale)}</p>;
  }
  const shown = preview ? shownItem(programs, chosen) : null;
  const list = (
    <div className="edu-open-list">
      {programs.map((p) => (
        <div key={p.id} className={`edu-open-item ${p.id === shown ? 'selected' : ''}`}>
          <RowMain
            selected={p.id === shown}
            onSelect={preview ? () => setChosen(p.id) : undefined}
            onOpen={() => onOpen(p)}
          >
            <strong>{p.name}</strong>
            <span>
              {robotName(p.robot)} · {formatTime(p.updatedAt, locale)} ·{' '}
              {t('PROGRAM_VERSION_COUNT', { count: p.versionCount }, locale)}
            </span>
          </RowMain>
          <RowAction icon={openIcon} label={openLabel} onClick={() => onOpen(p)} />
          {onRename && (
            <RowAction
              icon="pen"
              label={t('BUTTON_RENAME', undefined, locale)}
              onClick={() => onRename(p)}
            />
          )}
          {onShare && (
            <RowAction
              icon="group"
              label={t('SHARE_GROUP_TITLE', undefined, locale)}
              onClick={() => onShare(p)}
            />
          )}
          {onDelete && (
            <RowAction
              icon="trash"
              label={t('PROGRAM_DELETE', undefined, locale)}
              onClick={() => onDelete(p)}
            />
          )}
        </div>
      ))}
    </div>
  );
  return preview ? <PreviewedList programId={shown}>{list}</PreviewedList> : list;
}

function ProgramsPanel(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ProgramSummary | null>(null);
  const canShare = useLabStore((s) => s.sessionUser !== null && canOwnGroups(s.sessionUser));
  const [sharing, setSharing] = useState<string | null>(null);
  const [robotFilter, setRobotFilter] = useState<string | null>(null);
  const robots = robotsOf(programs ?? [], locale);
  // A robot whose last program was deleted filters nothing.
  const shownRobot = robotFilter && robots.includes(robotFilter) ? robotFilter : null;

  useEffect(() => {
    apiRequest(ProgramListResponseSchema, 'GET', '/api/programs')
      .then((list) => setPrograms(list.programs))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [locale]);

  const renameProgram = async (program: ProgramSummary, name: string) => {
    await renameCloudProgram(program.id, name);
    setPrograms((list) => list?.map((p) => (p.id === program.id ? { ...p, name } : p)) ?? null);
  };

  const deleteProgram = (program: ProgramSummary) => {
    if (!window.confirm(t('PROGRAM_DELETE_CONFIRM', { name: program.name }, locale))) return;
    apiRequest(OkResponseSchema, 'DELETE', `/api/programs/${program.id}`)
      .then(() => {
        // The lab keeps the deleted program's blocks, but no longer saves them to it.
        const store = useLabStore.getState();
        if (store.cloudProgram?.id === program.id) store.setCloudProgram(null);
        setPrograms((list) => list?.filter((p) => p.id !== program.id) ?? null);
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <section className="edu-card">
      <h2>{t('ACCOUNT_PROGRAMS', undefined, locale)}</h2>
      <Feedback error={error} />
      <RobotChips robots={robots} shown={shownRobot} onChoose={setRobotFilter} />
      <ProgramList
        programs={programs?.filter((p) => !shownRobot || p.robot === shownRobot) ?? null}
        openIcon="openProgram"
        openLabel={t('PROGRAM_OPEN', undefined, locale)}
        onOpen={(p) => openInLab(p.id, locale, setError)}
        onRename={setRenaming}
        onShare={canShare ? (p) => setSharing(p.id) : undefined}
        onDelete={deleteProgram}
        preview
      />
      {sharing &&
        createPortal(
          <ShareDialog kind="programs" itemId={sharing} onClose={() => setSharing(null)} />,
          document.body,
        )}
      {renaming &&
        createPortal(
          <RenameDialog
            initialName={renaming.name}
            onRename={(name) => renameProgram(renaming, name)}
            onClose={() => setRenaming(null)}
          />,
          document.body,
        )}
    </section>
  );
}

/**
 * Opens a configuration in the lab: on the lab's robot it replaces the configuration and keeps the
 * program; another robot resets the lab, after asking if that would lose its changes.
 */
function openConfigurationInLab(
  saved: ConfigurationSummary,
  locale: string,
  onError: (message: string) => void,
): void {
  const { robotId, labChanged, cloudProgram } = useLabStore.getState();
  // Retired robots of migrated legacy configurations, and robots this lab disables.
  if (!isRobotId(saved.robot) || !getPlatformManifest(saved.robot)) {
    onError(t('CONFIGURATION_UNSUPPORTED_ROBOT', { robot: saved.robot }, locale));
    return;
  }
  if (saved.robot !== robotId) {
    if (
      !cloudProgram &&
      labChanged &&
      !window.confirm(t('ROBOT_CHANGE_WARNING', { robot: robotName(saved.robot) }, locale))
    )
      return;
    openPlatform(saved.robot);
  }
  const store = useLabStore.getState();
  store.updateConfiguration(structuredClone(saved.configuration));
  store.setSection('lab');
}

/** Opens one of the user's configurations, known only by ID and robot, in the lab. */
function openConfigurationById(
  { id, robot }: { id: string; robot: string },
  locale: string,
  onError: (message: string) => void,
): void {
  apiRequest(
    ConfigurationListResponseSchema,
    'GET',
    `/api/configurations?robot=${encodeURIComponent(robot)}`,
  )
    .then(({ configurations }) => {
      const saved = configurations.find((c) => c.id === id && !c.group);
      if (saved) openConfigurationInLab(saved, locale, onError);
      else onError(t('ACCOUNT_ERROR_not_found', undefined, locale));
    })
    .catch((err: unknown) => onError(t(apiErrorKey(err), undefined, locale)));
}

/** Renames one of the user's configurations, in the lab's list of them too. */
async function renameCloudConfiguration(id: string, name: string): Promise<void> {
  await apiRequest(OkResponseSchema, 'PATCH', `/api/configurations/${id}`, { name });
  void loadCloudConfigurations().catch(() => undefined);
}

/** The user's own saved robot configurations, of all robots. */
function ConfigurationsPanel(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [configurations, setConfigurations] = useState<ConfigurationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ConfigurationSummary | null>(null);
  // Only those who may own groups have groups to share with.
  const canShare = useLabStore((s) => s.sessionUser !== null && canOwnGroups(s.sessionUser));
  const [sharing, setSharing] = useState<string | null>(null);
  const [robotFilter, setRobotFilter] = useState<string | null>(null);
  const robots = robotsOf(configurations ?? [], locale);
  // A robot whose last configuration was deleted filters nothing.
  const shownRobot = robotFilter && robots.includes(robotFilter) ? robotFilter : null;
  const shown = configurations?.filter((c) => !shownRobot || c.robot === shownRobot) ?? null;

  useEffect(() => {
    apiRequest(ConfigurationListResponseSchema, 'GET', '/api/configurations')
      // Those a teacher offers to the group aren't the user's to rename or delete.
      .then((list) => setConfigurations(list.configurations.filter((c) => !c.group)))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [locale]);

  // The lab lists the saved configurations of its robot.
  const refreshLab = () => void loadCloudConfigurations().catch(() => undefined);

  const rename = async (saved: ConfigurationSummary, name: string) => {
    await renameCloudConfiguration(saved.id, name);
    setConfigurations((list) => list?.map((c) => (c.id === saved.id ? { ...c, name } : c)) ?? null);
  };

  const remove = (saved: ConfigurationSummary) => {
    if (!window.confirm(t('CONFIGURATION_DELETE_CONFIRM', { name: saved.name }, locale))) return;
    apiRequest(OkResponseSchema, 'DELETE', `/api/configurations/${saved.id}`)
      .then(() => {
        setConfigurations((list) => list?.filter((c) => c.id !== saved.id) ?? null);
        refreshLab();
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <section className="edu-card">
      <h2>{t('ACCOUNT_CONFIGURATIONS', undefined, locale)}</h2>
      <Feedback error={error} />
      <RobotChips robots={robots} shown={shownRobot} onChoose={setRobotFilter} />
      {shown === null ? (
        <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>
      ) : shown.length === 0 ? (
        <p className="edu-empty-note">{t('CONFIGURATION_NONE', undefined, locale)}</p>
      ) : (
        <div className="edu-open-list">
          {shown.map((c) => (
            <div key={c.id} className="edu-open-item">
              <RowMain selected={false} onOpen={() => openConfigurationInLab(c, locale, setError)}>
                <strong>{c.name}</strong>
                <span>
                  {robotName(c.robot)} · {formatTime(c.updatedAt, locale)} ·{' '}
                  {t(
                    'CONFIGURATION_COMPONENT_COUNT',
                    { count: Object.keys(c.configuration.components).length },
                    locale,
                  )}
                </span>
              </RowMain>
              <RowAction
                icon="openProgram"
                label={t('CONFIGURATION_OPEN', undefined, locale)}
                onClick={() => openConfigurationInLab(c, locale, setError)}
              />
              <RowAction
                icon="pen"
                label={t('BUTTON_RENAME', undefined, locale)}
                onClick={() => setRenaming(c)}
              />
              {canShare && (
                <RowAction
                  icon="group"
                  label={t('SHARE_GROUP_TITLE', undefined, locale)}
                  onClick={() => setSharing(c.id)}
                />
              )}
              <RowAction
                icon="trash"
                label={t('PROGRAM_DELETE', undefined, locale)}
                onClick={() => remove(c)}
              />
            </div>
          ))}
        </div>
      )}
      {renaming &&
        createPortal(
          <RenameDialog
            kind="configuration"
            initialName={renaming.name}
            onRename={(name) => rename(renaming, name)}
            onClose={() => setRenaming(null)}
          />,
          document.body,
        )}
      {sharing &&
        createPortal(
          <ShareDialog kind="configurations" itemId={sharing} onClose={() => setSharing(null)} />,
          document.body,
        )}
    </section>
  );
}

/** Nicknames from a pasted list: one per line or comma, without blanks and duplicates. */
function parseNicknames(text: string): string[] {
  const names = text
    .split(/[\n,;]/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  return [...new Set(names)];
}

/** Whether every pasted nickname is allowed. */
function validNicknames(names: readonly string[]): boolean {
  return (
    names.length > 0 &&
    names.length <= 60 &&
    names.every((n) => NicknameSchema.safeParse(n).success)
  );
}

interface PrintedCards {
  groupName: string;
  classCode: string;
  cards: MemberCard[];
  /** Nicknames of members whose pictures can't be read anymore. */
  missing: string[];
}

/** The teacher's groups: creating them, their members and login cards. */
function GroupsPanel(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const allowed = useLabStore((s) => s.sessionUser !== null && canOwnGroups(s.sessionUser));
  // Without the age confirmation, a verified address is the parents', which allows no groups.
  const confirmed = useLabStore((s) => s.sessionUser?.ageConfirmed16 ?? false);
  const [groups, setGroups] = useState<GroupSummary[] | null>(null);
  // A group's ID, or 'new' for the form that creates one.
  const [selected, setSelected] = useState<string | null>(null);
  const [cards, setCards] = useState<PrintedCards | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiRequest(GroupListResponseSchema, 'GET', '/api/groups')
      .then((list) => {
        setGroups(list.groups);
        setSelected((current) => current ?? list.groups[0]?.id ?? 'new');
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [locale]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  if (!allowed) {
    return (
      <section className="edu-card">
        <h2>{t('ACCOUNT_GROUPS', undefined, locale)}</h2>
        <p className="edu-account-hint">
          {t(confirmed ? 'GROUPS_NEED_EMAIL' : 'GROUPS_NEED_AGE', undefined, locale)}
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="edu-card">
        <h2>{t('ACCOUNT_GROUPS', undefined, locale)}</h2>
        <p className="edu-account-hint">{t('GROUPS_HINT', undefined, locale)}</p>
        <div className="edu-group-chips">
          {groups?.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`edu-group-chip ${selected === g.id ? 'active' : ''}`}
              onClick={() => setSelected(g.id)}
            >
              <strong>{g.name}</strong>
              <span>
                {formatClassCode(g.classCode)} ·{' '}
                {t('GROUP_MEMBER_COUNT', { count: g.memberCount }, locale)}
              </span>
            </button>
          ))}
          <button
            type="button"
            className={`edu-group-chip ${selected === 'new' ? 'active' : ''}`}
            onClick={() => setSelected('new')}
          >
            <strong>+ {t('GROUP_NEW', undefined, locale)}</strong>
          </button>
        </div>
        <Feedback error={error} />
      </section>
      {selected === 'new' ? (
        <NewGroupCard
          onCreated={(group) => {
            setSelected(group.id);
            load();
          }}
        />
      ) : selected ? (
        <GroupCard
          key={selected}
          groupId={selected}
          onCards={setCards}
          onChanged={load}
          onDeleted={() => {
            setSelected(null);
            load();
          }}
        />
      ) : null}
      {cards && <CardsDialog {...cards} onClose={() => setCards(null)} />}
    </>
  );
}

function NewGroupCard({ onCreated }: { onCreated: (group: GroupSummary) => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const robotId = useLabStore((s) => s.robotId);
  const [name, setName] = useState('');
  const [members, setMembers] = useState('');
  const [error, setError] = useState<string | null>(null);
  const nicknames = parseNicknames(members);
  const valid = name.trim().length > 0 && validNicknames(nicknames);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    apiRequest(MemberCardsResponseSchema, 'POST', '/api/groups', {
      name: name.trim(),
      robot: robotId,
      members: nicknames,
    })
      .then((result) => onCreated(result.group))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <form className="edu-card edu-account-form" onSubmit={submit}>
      <h2>{t('GROUP_NEW', undefined, locale)}</h2>
      <label className="edu-account-field">
        {t('GROUP_NAME', undefined, locale)}
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="edu-account-field">
        {t('GROUP_NICKNAMES', { count: nicknames.length }, locale)}
        <textarea value={members} onChange={(e) => setMembers(e.target.value)} />
      </label>
      <p className="edu-account-hint">{t('GROUP_NICKNAMES_HINT', undefined, locale)}</p>
      <div className="edu-account-actions">
        <button type="submit" className="edu-modal-btn primary" disabled={!valid}>
          {t('GROUP_CREATE', undefined, locale)}
        </button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

type GroupTab = 'members' | 'programs' | 'configurations';

/** The kinds of items a teacher shares with a group, as named in the API's routes. */
type SharedKind = 'programs' | 'configurations';

/**
 * What a teacher shares with a group, each with a button to stop sharing it. Programs, which
 * `onOpen` opens, show the chosen one beside the list.
 */
function SharedList({
  items,
  hint,
  openLabel,
  onOpen,
  onRename,
  onUnshare,
  preview = false,
}: {
  items: readonly GroupSharedItem[];
  hint: string;
  openLabel: string;
  onOpen: (item: GroupSharedItem) => void;
  onRename: (item: GroupSharedItem) => void;
  onUnshare: (item: GroupSharedItem) => void;
  preview?: boolean;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [chosen, setChosen] = useState<string | null>(null);
  if (items.length === 0) {
    return <p className="edu-empty-note">{t('GROUP_SHARED_NONE', undefined, locale)}</p>;
  }
  const shown = preview ? shownItem(items, chosen) : null;
  const list = (
    <div className="edu-open-list">
      {items.map((item) => (
        <div key={item.id} className={`edu-open-item ${item.id === shown ? 'selected' : ''}`}>
          <RowMain
            selected={item.id === shown}
            onSelect={preview ? () => setChosen(item.id) : undefined}
            onOpen={() => onOpen(item)}
          >
            <strong>{item.name}</strong>
            <span>
              {robotName(item.robot)} ·{' '}
              {t('GROUP_SHARED_AT', { time: formatTime(item.sharedAt, locale) }, locale)}
            </span>
          </RowMain>
          <RowAction icon="openProgram" label={openLabel} onClick={() => onOpen(item)} />
          <RowAction
            icon="pen"
            label={t('BUTTON_RENAME', undefined, locale)}
            onClick={() => onRename(item)}
          />
          <RowAction
            icon="close"
            label={t('GROUP_UNSHARE', undefined, locale)}
            onClick={() => onUnshare(item)}
          />
        </div>
      ))}
    </div>
  );
  return (
    <>
      <p className="edu-account-hint">{hint}</p>
      {shown ? <PreviewedList programId={shown}>{list}</PreviewedList> : list}
    </>
  );
}

function GroupCard({
  groupId,
  onCards,
  onChanged,
  onDeleted,
}: {
  groupId: string;
  onCards: (cards: PrintedCards) => void;
  onChanged: () => void;
  onDeleted: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [tab, setTab] = useState<GroupTab>('members');
  const [renaming, setRenaming] = useState<{ kind: SharedKind; item: GroupSharedItem } | null>(
    null,
  );
  const [adding, setAdding] = useState('');
  const [memberPrograms, setMemberPrograms] = useState<{
    nickname: string;
    programs: ProgramSummary[] | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const fail = (err: unknown) => setError(t(apiErrorKey(err), undefined, locale));

  useEffect(() => {
    apiRequest(GroupDetailResponseSchema, 'GET', `/api/groups/${groupId}`)
      .then((detail) => setGroup(detail.group))
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [groupId, locale, reload]);

  if (!group) {
    return (
      <section className="edu-card">
        {error ? (
          <Feedback error={error} />
        ) : (
          <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>
        )}
      </section>
    );
  }

  const changed = () => {
    setReload((n) => n + 1);
    onChanged();
  };
  const showCards = (cards: MemberCard[], missing: string[] = []) =>
    onCards({ groupName: group.name, classCode: group.classCode, cards, missing });

  const printCards = (memberId?: string) => {
    const query = memberId ? `?member=${memberId}` : '';
    apiRequest(GroupCardsResponseSchema, 'GET', `/api/groups/${groupId}/cards${query}`)
      .then((result) => showCards(result.cards, result.missing))
      .catch(fail);
  };

  const newCard = (memberId: string, nickname: string) => {
    if (!window.confirm(t('GROUP_NEW_CARD_CONFIRM', { name: nickname }, locale))) return;
    apiRequest(
      MemberCardsResponseSchema,
      'POST',
      `/api/groups/${groupId}/members/${memberId}/reset`,
      {},
    )
      .then((result) => showCards(result.cards))
      .catch(fail);
  };

  const removeMember = (memberId: string, nickname: string) => {
    if (!window.confirm(t('GROUP_REMOVE_MEMBER_CONFIRM', { name: nickname }, locale))) return;
    apiRequest(OkResponseSchema, 'DELETE', `/api/groups/${groupId}/members/${memberId}`)
      .then(changed)
      .catch(fail);
  };

  const showPrograms = (memberId: string, nickname: string) => {
    setMemberPrograms({ nickname, programs: null });
    apiRequest(
      ProgramListResponseSchema,
      'GET',
      `/api/groups/${groupId}/members/${memberId}/programs`,
    )
      .then((list) => setMemberPrograms({ nickname, programs: list.programs }))
      .catch(fail);
  };

  // A member's program opens as a copy that isn't saved, so the teacher can't change it.
  const viewProgram = (programId: string) => {
    const { labChanged, cloudProgram } = useLabStore.getState();
    if (
      !cloudProgram &&
      labChanged &&
      !window.confirm(t('PROGRAM_REPLACE_CONFIRM', undefined, locale))
    )
      return;
    apiRequest(ProgramResponseSchema, 'GET', `/api/programs/${programId}`)
      .then(({ program, draft }) => {
        assertSupportedRobot(program);
        const store = useLabStore.getState();
        store.loadSharedProgram(draft);
        store.setProgramName(program.name);
        store.markLabUnchanged();
        store.setSection('lab');
      })
      .catch(fail);
  };

  const addMembers = (e: FormEvent) => {
    e.preventDefault();
    apiRequest(MemberCardsResponseSchema, 'POST', `/api/groups/${groupId}/members`, {
      members: parseNicknames(adding),
    })
      .then(() => {
        setAdding('');
        changed();
      })
      .catch(fail);
  };

  const unshare = (kind: SharedKind, itemId: string) => {
    apiRequest(OkResponseSchema, 'DELETE', `/api/groups/${groupId}/${kind}/${itemId}`)
      .then(() => setReload((n) => n + 1))
      .catch(fail);
  };

  const tabs: ReadonlyArray<readonly [GroupTab, IconName, string]> = [
    ['members', 'group', t('GROUP_TAB_MEMBERS', { count: group.members.length }, locale)],
    ['programs', 'openProgram', t('GROUP_TAB_PROGRAMS', { count: group.programs.length }, locale)],
    [
      'configurations',
      'robot',
      t('GROUP_TAB_CONFIGURATIONS', { count: group.configurations.length }, locale),
    ],
  ];

  const deleteGroup = () => {
    if (!window.confirm(t('GROUP_DELETE_CONFIRM', { name: group.name }, locale))) return;
    apiRequest(OkResponseSchema, 'DELETE', `/api/groups/${groupId}`).then(onDeleted).catch(fail);
  };

  return (
    <section className="edu-card">
      <h2>
        {group.name} ·{' '}
        <span className="edu-class-code-label">{formatClassCode(group.classCode)}</span>
      </h2>
      <p className="edu-account-hint">
        {t('GROUP_JOIN_HINT', undefined, locale)} <code>{joinUrl(group.classCode)}</code>
      </p>
      <Feedback error={error} />
      <div className="edu-account-tabs" role="tablist">
        {tabs.map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => setTab(id)}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </div>
      {tab === 'programs' && (
        <SharedList
          items={group.programs}
          hint={t('GROUP_SHARED_PROGRAMS_HINT', undefined, locale)}
          openLabel={t('PROGRAM_OPEN', undefined, locale)}
          onOpen={(item) => openInLab(item.id, locale, setError)}
          onRename={(item) => setRenaming({ kind: 'programs', item })}
          onUnshare={(item) => unshare('programs', item.id)}
          preview
        />
      )}
      {tab === 'configurations' && (
        <SharedList
          items={group.configurations}
          hint={t('GROUP_SHARED_CONFIGURATIONS_HINT', undefined, locale)}
          openLabel={t('CONFIGURATION_OPEN', undefined, locale)}
          onOpen={(item) => openConfigurationById(item, locale, setError)}
          onRename={(item) => setRenaming({ kind: 'configurations', item })}
          onUnshare={(item) => unshare('configurations', item.id)}
        />
      )}
      {renaming &&
        createPortal(
          <RenameDialog
            kind={renaming.kind === 'programs' ? 'program' : 'configuration'}
            initialName={renaming.item.name}
            onRename={(name) =>
              (renaming.kind === 'programs' ? renameCloudProgram : renameCloudConfiguration)(
                renaming.item.id,
                name,
              ).then(() => setReload((n) => n + 1))
            }
            onClose={() => setRenaming(null)}
          />,
          document.body,
        )}
      {tab === 'members' && (
        <>
          <table className="edu-member-table">
            <thead>
              <tr>
                <th>{t('GROUP_NICKNAME', undefined, locale)}</th>
                <th>{t('GROUP_LAST_LOGIN', undefined, locale)}</th>
                <th>{t('ACCOUNT_PROGRAMS', undefined, locale)}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {group.members.map((m) => (
                <tr key={m.id}>
                  <td>{m.nickname}</td>
                  <td>{m.lastLoginAt ? formatTime(m.lastLoginAt, locale) : '–'}</td>
                  <td>
                    <button
                      type="button"
                      className="edu-link-btn"
                      disabled={m.programCount === 0}
                      onClick={() => showPrograms(m.id, m.nickname)}
                    >
                      {m.programCount}
                    </button>
                  </td>
                  <td>
                    <div className="edu-member-actions">
                      <button
                        type="button"
                        className="edu-icon-btn"
                        title={t('GROUP_PRINT_CARD', undefined, locale)}
                        aria-label={t('GROUP_PRINT_CARD', undefined, locale)}
                        onClick={() => printCards(m.id)}
                      >
                        <Icon name="print" />
                      </button>
                      <button
                        type="button"
                        className="edu-icon-btn"
                        title={t('GROUP_NEW_CARD', undefined, locale)}
                        aria-label={t('GROUP_NEW_CARD', undefined, locale)}
                        onClick={() => newCard(m.id, m.nickname)}
                      >
                        <Icon name="reset" />
                      </button>
                      <button
                        type="button"
                        className="edu-icon-btn"
                        title={t('GROUP_REMOVE_MEMBER', undefined, locale)}
                        aria-label={t('GROUP_REMOVE_MEMBER', undefined, locale)}
                        onClick={() => removeMember(m.id, m.nickname)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {memberPrograms && (
            <div className="edu-member-programs">
              <h3>{t('GROUP_MEMBER_PROGRAMS', { name: memberPrograms.nickname }, locale)}</h3>
              <ProgramList
                programs={memberPrograms.programs}
                openIcon="view"
                openLabel={t('GROUP_VIEW_PROGRAM', undefined, locale)}
                onOpen={(p) => viewProgram(p.id)}
              />
            </div>
          )}
          <form className="edu-account-form" onSubmit={addMembers}>
            <label className="edu-account-field">
              {t('GROUP_ADD_MEMBERS', undefined, locale)}
              <textarea value={adding} onChange={(e) => setAdding(e.target.value)} />
            </label>
            <div className="edu-account-actions">
              <button
                type="submit"
                className="edu-modal-btn primary"
                disabled={!validNicknames(parseNicknames(adding))}
              >
                {t('GROUP_ADD', undefined, locale)}
              </button>
              <button
                type="button"
                className="edu-modal-btn"
                disabled={group.members.length === 0}
                onClick={() => printCards()}
              >
                <Icon name="print" />
                {t('GROUP_PRINT_CARDS', undefined, locale)}
              </button>
            </div>
          </form>
        </>
      )}
      <div className="edu-account-actions edu-group-delete">
        <button type="button" className="edu-modal-btn danger" onClick={deleteGroup}>
          <Icon name="trash" />
          {t('GROUP_DELETE', undefined, locale)}
        </button>
      </div>
    </section>
  );
}
