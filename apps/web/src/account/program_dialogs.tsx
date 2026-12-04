import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type {
  ProgramSummary,
  ProgramVersion,
  TemplateSummary,
  VersionTrigger,
} from '@edulab/protocol';
import {
  GroupListResponseSchema,
  OkResponseSchema,
  ProgramListResponseSchema,
  ProgramResponseSchema,
  TemplateGroupsResponseSchema,
  VersionListResponseSchema,
  formatClassCode,
  isRobotId,
} from '@edulab/protocol';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, apiErrorKey, apiRequest } from '../api/api_client.js';
import {
  copyCloudProgram,
  openCloudProgram,
  recordVersion,
  reloadCloudProgram,
  restoreVersion,
  saveAsCopy,
  saveToCloud,
} from '../api/cloud_programs.js';
import { platformPhotoUrl } from '../components/platform_photos.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
import { DEFAULT_PROGRAM_NAME, isValidProgramName } from '../store/program_slice.js';
import { useLabStore } from '../store/use_lab_store.js';
import './account.css';

/** The program dialog the store asks for, in the body above the lab. */
export function ProgramDialogs(): ReactElement | null {
  const dialog = useLabStore((s) => s.programDialog);
  const conflict = useLabStore((s) => s.saveStatus === 'conflict');
  const programId = useLabStore((s) => s.cloudProgram?.id);
  const close = () => useLabStore.getState().setProgramDialog(null);
  const content = conflict ? (
    <ConflictDialog />
  ) : dialog === 'save' ? (
    <SaveDialog onClose={close} />
  ) : dialog === 'open' ? (
    <OpenDialog onClose={close} />
  ) : dialog === 'version' ? (
    <VersionDialog onClose={close} />
  ) : dialog === 'share' && programId ? (
    <ShareDialog kind="programs" itemId={programId} onClose={close} />
  ) : null;
  return content ? createPortal(content, document.body) : null;
}

/** A date and time in the lab's language. */
export function formatTime(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The name of a robot, or its ID if it is unknown here. */
export function robotName(robot: string): string {
  return getPlatformManifest(robot)?.displayName ?? robot;
}

/** The first free name like "Program 3" among `taken`, for a new program. */
function freeName(taken: readonly string[], locale: string): string {
  const base = t('PROGRAM_DEFAULT_NAME', undefined, locale);
  const names = new Set(taken.map((name) => name.toLowerCase()));
  let n = 1;
  while (names.has(`${base} ${n}`.toLowerCase())) n++;
  return `${base} ${n}`;
}

/** Asks for a name, then stores the lab's program in the cloud. */
function SaveDialog({ onClose }: { onClose: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [name, setName] = useState(() => useLabStore.getState().programName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A new program's default name is replaced by a free one of the user's.
  useEffect(() => {
    const { programName, robotId } = useLabStore.getState();
    if (programName !== DEFAULT_PROGRAM_NAME) return;
    apiRequest(
      ProgramListResponseSchema,
      'GET',
      `/api/programs?robot=${encodeURIComponent(robotId)}`,
    )
      .then((list) => {
        const free = freeName(
          list.programs.map((p) => p.name),
          locale,
        );
        setName((current) => (current === DEFAULT_PROGRAM_NAME ? free : current));
      })
      .catch(() => undefined);
  }, [locale]);
  const valid = isValidProgramName(name.trim());

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    saveToCloud(name.trim())
      .then(() => {
        useLabStore.getState().showToast('success', t('PROGRAM_SAVED', undefined, locale));
        onClose();
      })
      .catch((err: unknown) => {
        setError(t(apiErrorKey(err), undefined, locale));
        setBusy(false);
      });
  };

  return (
    // Clicks outside don't close it, so a half-typed name isn't lost.
    <div className="edu-modal-backdrop">
      <form className="edu-modal edu-program-dialog" onSubmit={submit}>
        <div className="edu-modal-header">
          <span>{t('PROGRAM_SAVE_TITLE', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body edu-account-form">
          <p className="edu-account-hint">{t('PROGRAM_SAVE_HINT', undefined, locale)}</p>
          <label className="edu-account-field">
            {t('PROGRAM_NAME_LABEL', undefined, locale)}
            <input
              value={name}
              maxLength={80}
              aria-invalid={!valid}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>
          {!valid && (
            <p className="edu-account-error">{t('PROGRAM_NAME_INVALID', undefined, locale)}</p>
          )}
          {error && (
            <p className="edu-account-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={onClose}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button type="submit" className="edu-modal-btn primary" disabled={!valid || busy}>
            {t('PROGRAM_SAVE', undefined, locale)}
          </button>
        </div>
      </form>
    </div>
  );
}

const TRIGGER_ICONS: Readonly<Record<VersionTrigger, IconName>> = {
  run_sim: 'play',
  run_robot: 'robot',
  save: 'save',
  restore: 'restore',
  import: 'importProgram',
};

/** The user's programs and their teacher's templates, with the versions of the chosen one. */
function OpenDialog({ onClose }: { onClose: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const openId = useLabStore((s) => s.cloudProgram?.id);
  // The robot whose programs are listed, null for all; on the landing page no robot is chosen yet.
  const [robotFilter, setRobotFilter] = useState<string | null>(() => {
    const { showLanding, robotId } = useLabStore.getState();
    return showLanding ? null : robotId;
  });
  const [filter, setFilter] = useState('');
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(openId ?? null);
  const [versions, setVersions] = useState<ProgramVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    apiRequest(ProgramListResponseSchema, 'GET', '/api/programs')
      .then((list) => {
        setPrograms(list.programs);
        setTemplates(list.templates);
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [locale, reload]);

  useEffect(() => {
    setVersions(null);
    if (!selected) return;
    apiRequest(VersionListResponseSchema, 'GET', `/api/programs/${selected}/versions`)
      .then((list) => setVersions(list.versions))
      .catch(() => setVersions([]));
  }, [selected, reload]);

  // The open program, unless saved in the cloud, is lost by opening another one.
  const confirmReplace = () => {
    const { labChanged, cloudProgram } = useLabStore.getState();
    return (
      cloudProgram || !labChanged || window.confirm(t('PROGRAM_REPLACE_CONFIRM', undefined, locale))
    );
  };

  const act = (action: () => Promise<void>, closeAfter = true) => {
    setError(null);
    action()
      .then(() => {
        if (closeAfter) onClose();
        else setReload((n) => n + 1);
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  const usedRobots = [...new Set([...(programs ?? []), ...templates].map((p) => p.robot))].sort(
    (a, b) => robotName(a).localeCompare(robotName(b), locale),
  );
  // A robot without programs, such as the lab's robot before its first save, filters nothing.
  const shownRobot = robotFilter && usedRobots.includes(robotFilter) ? robotFilter : null;
  const matches = (p: { name: string; robot: string }) =>
    (!shownRobot || p.robot === shownRobot) &&
    p.name.toLowerCase().includes(filter.trim().toLowerCase());
  const shown = (programs ?? []).filter(matches);
  const shownTemplates = templates.filter(matches);
  const selectedProgram = programs?.find((p) => p.id === selected);

  return (
    <div className="edu-modal-backdrop" onClick={onClose}>
      <div className="edu-modal edu-open-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="edu-modal-header">
          <span>{t('PROGRAM_OPEN_TITLE', undefined, locale)}</span>
          <button
            type="button"
            className="edu-icon-btn"
            onClick={onClose}
            aria-label={t('BUTTON_CLOSE', undefined, locale)}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="edu-modal-body">
          <div className="edu-open-filters">
            <input
              className="edu-account-input"
              placeholder={t('PROGRAM_SEARCH', undefined, locale)}
              aria-label={t('PROGRAM_SEARCH', undefined, locale)}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              autoFocus
            />
          </div>
          {usedRobots.length > 1 && (
            <div className="edu-robot-chips" role="group">
              <button
                type="button"
                className={`edu-robot-chip ${shownRobot === null ? 'active' : ''}`}
                aria-pressed={shownRobot === null}
                onClick={() => setRobotFilter(null)}
              >
                {t('PROGRAM_ALL_ROBOTS', undefined, locale)}
              </button>
              {usedRobots.map((robot) => {
                const photo = isRobotId(robot) ? platformPhotoUrl(robot) : undefined;
                return (
                  <button
                    key={robot}
                    type="button"
                    className={`edu-robot-chip ${shownRobot === robot ? 'active' : ''}`}
                    aria-pressed={shownRobot === robot}
                    onClick={() => setRobotFilter(robot)}
                  >
                    {photo && <img src={photo} alt="" />}
                    {robotName(robot)}
                  </button>
                );
              })}
            </div>
          )}
          {error && (
            <p className="edu-account-error" role="alert">
              {error}
            </p>
          )}
          <div className="edu-open-columns">
            <div className="edu-open-list">
              {shownTemplates.length > 0 && (
                <>
                  <h3>{t('PROGRAM_FROM_TEACHER', undefined, locale)}</h3>
                  {shownTemplates.map((tpl) => (
                    <div key={tpl.id} className="edu-open-item">
                      <button
                        type="button"
                        className="edu-open-item-main"
                        onClick={() => confirmReplace() && act(() => copyCloudProgram(tpl.id))}
                      >
                        <strong>{tpl.name}</strong>
                        <span>
                          {robotName(tpl.robot)} · {t('PROGRAM_TEMPLATE_COPY', undefined, locale)}
                        </span>
                      </button>
                    </div>
                  ))}
                  <h3>{t('PROGRAM_MINE', undefined, locale)}</h3>
                </>
              )}
              {programs === null ? (
                <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>
              ) : shown.length === 0 ? (
                <p className="edu-empty-note">{t('PROGRAM_NONE', undefined, locale)}</p>
              ) : (
                shown.map((p) => (
                  <div
                    key={p.id}
                    className={`edu-open-item ${p.id === selected ? 'selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="edu-open-item-main"
                      onClick={() => setSelected(p.id)}
                      onDoubleClick={() => confirmReplace() && act(() => openCloudProgram(p.id))}
                    >
                      <strong>
                        {p.name}
                        {p.id === openId ? ` · ${t('PROGRAM_IS_OPEN', undefined, locale)}` : ''}
                      </strong>
                      <span>
                        {robotName(p.robot)} · {formatTime(p.updatedAt, locale)} ·{' '}
                        {t('PROGRAM_VERSION_COUNT', { count: p.versionCount }, locale)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="edu-icon-btn"
                      title={t('PROGRAM_DUPLICATE', undefined, locale)}
                      aria-label={t('PROGRAM_DUPLICATE', undefined, locale)}
                      onClick={() =>
                        act(async () => {
                          await apiRequest(
                            ProgramResponseSchema,
                            'POST',
                            `/api/programs/${p.id}/copy`,
                            {},
                          );
                        }, false)
                      }
                    >
                      <Icon name="copy" />
                    </button>
                    <button
                      type="button"
                      className="edu-icon-btn"
                      title={t('PROGRAM_DELETE', undefined, locale)}
                      aria-label={t('PROGRAM_DELETE', undefined, locale)}
                      onClick={() => {
                        if (!window.confirm(t('PROGRAM_DELETE_CONFIRM', { name: p.name }, locale)))
                          return;
                        act(async () => {
                          await apiRequest(OkResponseSchema, 'DELETE', `/api/programs/${p.id}`);
                          if (p.id === useLabStore.getState().cloudProgram?.id) {
                            useLabStore.getState().setCloudProgram(null);
                          }
                          if (p.id === selected) setSelected(null);
                        }, false);
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="edu-open-list">
              {selectedProgram ? (
                <>
                  <button
                    type="button"
                    className="edu-modal-btn primary"
                    disabled={selectedProgram.id === openId}
                    onClick={() =>
                      confirmReplace() && act(() => openCloudProgram(selectedProgram.id))
                    }
                  >
                    <Icon name="openProgram" />
                    {t('PROGRAM_OPEN_THIS', { name: selectedProgram.name }, locale)}
                  </button>
                  <h3>{t('PROGRAM_VERSIONS', undefined, locale)}</h3>
                  {selectedProgram.id !== openId && (
                    <p className="edu-account-hint">
                      {t('PROGRAM_VERSIONS_OPEN_FIRST', undefined, locale)}
                    </p>
                  )}
                  <div className="edu-version-list">
                    {versions === null ? (
                      <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>
                    ) : versions.length === 0 ? (
                      <p className="edu-empty-note">
                        {t('PROGRAM_NO_VERSIONS', undefined, locale)}
                      </p>
                    ) : (
                      versions.map((v) => (
                        <div key={v.id} className="edu-version-item">
                          <Icon name={TRIGGER_ICONS[v.trigger]} />
                          <span>
                            {formatTime(v.createdAt, locale)} ·{' '}
                            {t(`VERSION_TRIGGER_${v.trigger}`, undefined, locale)} ·{' '}
                            {t('PROGRAM_BLOCK_COUNT', { count: v.blockCount }, locale)}
                            {v.label && (
                              <>
                                {' · '}
                                <em>{v.label}</em>
                              </>
                            )}
                          </span>
                          {selectedProgram.id === openId && (
                            <button
                              type="button"
                              className="edu-link-btn"
                              onClick={() => act(() => restoreVersion(v.id))}
                            >
                              {t('VERSION_RESTORE', undefined, locale)}
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <p className="edu-empty-note">{t('PROGRAM_PICK_ONE', undefined, locale)}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Asks for a label, then adds a version of the open program. */
function VersionDialog({ onClose }: { onClose: () => void }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [label, setLabel] = useState('');
  return (
    <div className="edu-modal-backdrop" onClick={onClose}>
      <form
        className="edu-modal edu-program-dialog"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          recordVersion('save', label.trim() || undefined);
          useLabStore.getState().showToast('success', t('VERSION_SAVED', undefined, locale));
          onClose();
        }}
      >
        <div className="edu-modal-header">
          <span>{t('VERSION_SAVE_TITLE', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body edu-account-form">
          <p className="edu-account-hint">{t('VERSION_SAVE_HINT', undefined, locale)}</p>
          <label className="edu-account-field">
            {t('VERSION_LABEL', undefined, locale)}
            <input
              value={label}
              maxLength={80}
              onChange={(e) => setLabel(e.target.value)}
              autoFocus
            />
          </label>
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={onClose}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button type="submit" className="edu-modal-btn primary">
            {t('PROGRAM_SAVE', undefined, locale)}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Offers a program or configuration to the teacher's groups as a template. */
export function ShareDialog({
  kind,
  itemId,
  onClose,
}: {
  kind: 'programs' | 'configurations';
  itemId: string;
  onClose: () => void;
}): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [groups, setGroups] = useState<Array<{
    id: string;
    name: string;
    classCode: string;
  }> | null>(null);
  const [shared, setShared] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest(GroupListResponseSchema, 'GET', '/api/groups'),
      apiRequest(TemplateGroupsResponseSchema, 'GET', `/api/${kind}/${itemId}/groups`),
    ])
      .then(([list, current]) => {
        setGroups(list.groups);
        setShared(new Set(current.groupIds));
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [kind, itemId, locale]);

  const toggle = (groupId: string, on: boolean) => {
    apiRequest(
      OkResponseSchema,
      on ? 'PUT' : 'DELETE',
      `/api/groups/${groupId}/${kind}/${itemId}`,
      {},
    )
      .then(() => {
        const next = new Set(shared);
        if (on) next.add(groupId);
        else next.delete(groupId);
        setShared(next);
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  };

  return (
    <div className="edu-modal-backdrop" onClick={onClose}>
      <div className="edu-modal edu-program-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="edu-modal-header">
          <span>{t('SHARE_GROUP_TITLE', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body edu-account-form">
          <p className="edu-account-hint">{t('SHARE_GROUP_HINT', undefined, locale)}</p>
          {groups === null && !error && (
            <p className="edu-empty-note">{t('LOADING', undefined, locale)}</p>
          )}
          {groups?.length === 0 && (
            <p className="edu-empty-note">{t('GROUPS_NONE', undefined, locale)}</p>
          )}
          <div className="edu-share-list">
            {groups?.map((g) => (
              <label key={g.id} className="edu-account-check">
                <input
                  type="checkbox"
                  checked={shared.has(g.id)}
                  onChange={(e) => toggle(g.id, e.target.checked)}
                />
                {g.name} ·{' '}
                <span className="edu-class-code-label">{formatClassCode(g.classCode)}</span>
              </label>
            ))}
          </div>
          {error && (
            <p className="edu-account-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn primary" onClick={onClose}>
            {t('BUTTON_DONE', undefined, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Another tab saved the open program: open its version, or keep this one as a copy. */
function ConflictDialog(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [error, setError] = useState<string | null>(null);
  const act = (action: () => Promise<void>) => {
    action().catch((err: unknown) =>
      setError(err instanceof ApiError ? t(apiErrorKey(err), undefined, locale) : String(err)),
    );
  };
  return (
    <div className="edu-modal-backdrop">
      <div className="edu-modal edu-program-dialog" role="alertdialog">
        <div className="edu-modal-header">
          <span>{t('CONFLICT_TITLE', undefined, locale)}</span>
        </div>
        <div className="edu-modal-body">
          <div className="edu-modal-warning">
            <Icon name="statusWarning" />
            <p>{t('CONFLICT_TEXT', undefined, locale)}</p>
          </div>
          {error && (
            <p className="edu-account-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn" onClick={() => act(reloadCloudProgram)}>
            {t('CONFLICT_RELOAD', undefined, locale)}
          </button>
          <button type="button" className="edu-modal-btn primary" onClick={() => act(saveAsCopy)}>
            {t('CONFLICT_SAVE_COPY', undefined, locale)}
          </button>
        </div>
      </div>
    </div>
  );
}
