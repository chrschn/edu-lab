import { t } from '@edulab/i18n';
import { getPlatformManifest } from '@edulab/platforms';
import type {
  ProgramDraft,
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
  VersionContentResponseSchema,
  VersionListResponseSchema,
  formatClassCode,
  isRobotId,
  isValidProgramName,
  numberedProgramName,
  programFileName,
} from '@edulab/protocol';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, apiErrorKey, apiRequest } from '../api/api_client.js';
import {
  assertSupportedRobot,
  copyCloudProgram,
  openCloudProgram,
  openVersion,
  programErrorMessage,
  recordVersion,
  reloadCloudProgram,
  saveAsCopy,
  saveVersionNow,
  saveToCloud,
} from '../api/cloud_programs.js';
import { showProgramPreview } from '../blockly/program_preview.js';
import { platformPhotoUrl } from '../components/platform_photos.js';
import { Icon } from '../icons/icon.js';
import type { IconName } from '../icons/icons.js';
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
  ) : dialog === 'save' || dialog === 'saveAs' ? (
    <SaveDialog onClose={close} asCopy={dialog === 'saveAs'} />
  ) : dialog === 'open' || dialog === 'versions' ? (
    <OpenDialog onClose={close} showAllVersions={dialog === 'versions'} />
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

/** The robots of `programs`, each once, sorted by name. */
export function robotsOf(programs: ReadonlyArray<{ robot: string }>, locale: string): string[] {
  return [...new Set(programs.map((p) => p.robot))].sort((a, b) =>
    robotName(a).localeCompare(robotName(b), locale),
  );
}

/** Chips that show the programs of one robot, or all; none for programs of a single robot. */
export function RobotChips({
  robots,
  shown,
  onChoose,
}: {
  robots: readonly string[];
  /** The chosen robot, null for all. */
  shown: string | null;
  onChoose: (robot: string | null) => void;
}): ReactElement | null {
  const locale = useLabStore((s) => s.locale);
  if (robots.length <= 1) return null;
  return (
    <div className="edu-robot-chips" role="group">
      <button
        type="button"
        className={`edu-robot-chip ${shown === null ? 'active' : ''}`}
        aria-pressed={shown === null}
        onClick={() => onChoose(null)}
      >
        {t('PROGRAM_ALL_ROBOTS', undefined, locale)}
      </button>
      {robots.map((robot) => {
        const photo = isRobotId(robot) ? platformPhotoUrl(robot) : undefined;
        return (
          <button
            key={robot}
            type="button"
            className={`edu-robot-chip ${shown === robot ? 'active' : ''}`}
            aria-pressed={shown === robot}
            onClick={() => onChoose(robot)}
          >
            {photo && <img src={photo} alt="" />}
            {robotName(robot)}
          </button>
        );
      })}
    </div>
  );
}

/** The first of `nameOf(first)`, `nameOf(first + 1)`, … that isn't among `taken`. */
function freeName(taken: readonly string[], nameOf: (n: number) => string, first: number): string {
  const names = new Set(taken.map((name) => name.toLowerCase()));
  let n = first;
  while (names.has(nameOf(n).toLowerCase())) n++;
  return nameOf(n);
}

/**
 * Asks for a name, then stores the lab's program in the cloud.
 * @param asCopy Whether the open cloud program is saved as a new one, leaving it as last saved.
 */
function SaveDialog({ onClose, asCopy }: { onClose: () => void; asCopy: boolean }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const [name, setName] = useState(() => useLabStore.getState().programName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A new program's default name, or a copy's, is replaced by a free one of the user's.
  useEffect(() => {
    const { programName, robotId } = useLabStore.getState();
    if (!asCopy && programName !== null) return;
    apiRequest(
      ProgramListResponseSchema,
      'GET',
      `/api/programs?robot=${encodeURIComponent(robotId)}`,
    )
      .then((list) => {
        const taken = list.programs.filter((p) => !p.owner).map((p) => p.name);
        const free = asCopy
          ? freeName(taken, (n) => numberedProgramName(programFileName(programName), n), 2)
          : freeName(taken, (n) => `${t('PROGRAM_DEFAULT_NAME', undefined, locale)} ${n}`, 1);
        setName((current) => (current === (programName ?? '') ? free : current));
      })
      .catch(() => undefined);
  }, [asCopy, locale]);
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
          <span>
            {t(asCopy ? 'PROGRAM_SAVE_AS_TITLE' : 'PROGRAM_SAVE_TITLE', undefined, locale)}
          </span>
        </div>
        <div className="edu-modal-body edu-account-form">
          <p className="edu-account-hint">
            {t(asCopy ? 'PROGRAM_SAVE_AS_HINT' : 'PROGRAM_SAVE_HINT', undefined, locale)}
          </p>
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
  save: 'fileSave',
  restore: 'restore',
  import: 'importProgram',
};

/** The versions a program shows until all are asked for. */
const SHOWN_VERSIONS = 5;

/** A program, or one of its versions, shown in Blockly. */
function ProgramPreview({ draft }: { draft: ProgramDraft }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    try {
      const dispose = showProgramPreview(host, draft, locale);
      setFailed(false);
      return dispose;
    } catch {
      setFailed(true);
      return undefined;
    }
  }, [draft, locale]);
  return (
    <div className="edu-open-preview">
      <div ref={hostRef} className="edu-open-preview-blocks" />
      {failed && <p className="edu-empty-note">{t('PROGRAM_NO_PREVIEW', undefined, locale)}</p>}
    </div>
  );
}

/** The saved state of a cloud program, shown in Blockly, or a hint while none is chosen. */
export function CloudProgramPreview({ programId }: { programId: string | null }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  // Kept with its program's ID, so a newly chosen program shows as loading until it arrives.
  const [loaded, setLoaded] = useState<{ id: string; draft: ProgramDraft | 'failed' } | null>(null);
  useEffect(() => {
    if (!programId) return;
    let stale = false;
    apiRequest(ProgramResponseSchema, 'GET', `/api/programs/${programId}`)
      .then((response) => !stale && setLoaded({ id: programId, draft: response.draft }))
      .catch(() => !stale && setLoaded({ id: programId, draft: 'failed' }));
    return () => {
      stale = true;
    };
  }, [programId]);

  const draft = loaded?.id === programId ? loaded.draft : null;
  if (draft && draft !== 'failed') return <ProgramPreview draft={draft} />;
  const note = !programId
    ? 'PROGRAM_PICK_ONE'
    : draft === 'failed'
      ? 'PROGRAM_NO_PREVIEW'
      : 'LOADING';
  return (
    <div className="edu-open-preview">
      <p className="edu-empty-note">{t(note, undefined, locale)}</p>
    </div>
  );
}

/** The user's programs and their teacher's templates; the chosen one, or a version, is previewed. */
function OpenDialog({
  onClose,
  showAllVersions,
}: {
  onClose: () => void;
  /** Whether the open program's versions are all listed, and scrolled to. */
  showAllVersions: boolean;
}): ReactElement {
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
  // The chosen program or template, and the chosen version of it; null for a program without
  // versions, which opens as it is.
  const [selected, setSelected] = useState<string | null>(openId ?? null);
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  // The open program is kept as a version first, so the list shows it as it is now.
  const [ready, setReady] = useState(false);
  const [versions, setVersions] = useState<ProgramVersion[] | null>(null);
  const [allVersions, setAllVersions] = useState(showAllVersions);
  const versionListRef = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<ProgramDraft | 'failed' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    saveVersionNow()
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    apiRequest(ProgramListResponseSchema, 'GET', '/api/programs')
      .then((list) => {
        setPrograms(list.programs);
        setTemplates(list.templates);
      })
      .catch((err: unknown) => setError(t(apiErrorKey(err), undefined, locale)));
  }, [ready, locale, reload]);

  const isTemplate = templates.some((tpl) => tpl.id === selected);
  useEffect(() => {
    setVersions(null);
    if (!ready || !selected || isTemplate) return;
    apiRequest(VersionListResponseSchema, 'GET', `/api/programs/${selected}/versions`)
      .then((list) => {
        setVersions(list.versions);
        // The latest version is chosen, unless the user chose another meanwhile.
        setSelectedVersion((current) => current ?? list.versions[0]?.id ?? null);
      })
      .catch(() => setVersions([]));
  }, [ready, selected, isTemplate, reload]);

  useEffect(() => {
    if (showAllVersions && versions) versionListRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showAllVersions, versions]);

  useEffect(() => {
    setPreview(null);
    // A program's versions are listed first, to preview the latest one.
    if (!selected || (!isTemplate && versions === null)) return;
    let stale = false;
    const request = selectedVersion
      ? apiRequest(
          VersionContentResponseSchema,
          'GET',
          `/api/programs/${selected}/versions/${selectedVersion}`,
        ).then((response) => response.program)
      : apiRequest(ProgramResponseSchema, 'GET', `/api/programs/${selected}`).then(
          (response) => response.draft,
        );
    request
      .then((draft) => !stale && setPreview(draft))
      .catch(() => !stale && setPreview('failed'));
    return () => {
      stale = true;
    };
  }, [selected, selectedVersion, isTemplate, versions, reload]);

  const choose = (id: string | null, versionId: string | null = null) => {
    if (id !== selected) setAllVersions(false);
    setSelected(id);
    setSelectedVersion(versionId);
  };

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
      .catch((err: unknown) => setError(programErrorMessage(err, locale)));
  };

  /** Opens the chosen program, version or a copy of the chosen template. */
  const load = (id: string, versionId: string | null) => {
    if (!confirmReplace()) return;
    const template = templates.find((tpl) => tpl.id === id);
    // A template the lab can't open isn't copied.
    if (template) {
      act(async () => {
        assertSupportedRobot(template);
        await copyCloudProgram(id);
      });
    } else if (versionId) act(() => openVersion(id, versionId, versionId === versions?.[0]?.id));
    else act(() => openCloudProgram(id));
  };

  const usedRobots = robotsOf([...(programs ?? []), ...templates], locale);
  // A robot without programs, such as the lab's robot before its first save, filters nothing.
  const shownRobot = robotFilter && usedRobots.includes(robotFilter) ? robotFilter : null;
  const matches = (p: { name: string; robot: string }) =>
    (!shownRobot || p.robot === shownRobot) &&
    p.name.toLowerCase().includes(filter.trim().toLowerCase());
  const shown = (programs ?? []).filter(matches);
  const shownTemplates = templates.filter(matches);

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
          <RobotChips robots={usedRobots} shown={shownRobot} onChoose={setRobotFilter} />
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
                    <div
                      key={tpl.id}
                      className={`edu-open-item ${tpl.id === selected ? 'selected' : ''}`}
                    >
                      <button
                        type="button"
                        className="edu-open-item-main"
                        aria-pressed={tpl.id === selected}
                        onClick={() => choose(tpl.id)}
                        onDoubleClick={() => load(tpl.id, null)}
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
                  <div key={p.id} className="edu-open-entry">
                    <div className={`edu-open-item ${p.id === selected ? 'expanded' : ''}`}>
                      <button
                        type="button"
                        className="edu-open-item-main"
                        aria-expanded={p.id === selected}
                        // Clicked again, it keeps the chosen version.
                        onClick={() => p.id !== selected && choose(p.id)}
                        onDoubleClick={() => load(p.id, null)}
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
                        title={t('PROGRAM_DELETE', undefined, locale)}
                        aria-label={t('PROGRAM_DELETE', undefined, locale)}
                        onClick={() => {
                          if (
                            !window.confirm(t('PROGRAM_DELETE_CONFIRM', { name: p.name }, locale))
                          )
                            return;
                          act(async () => {
                            await apiRequest(OkResponseSchema, 'DELETE', `/api/programs/${p.id}`);
                            if (p.id === useLabStore.getState().cloudProgram?.id) {
                              useLabStore.getState().setCloudProgram(null);
                            }
                            if (p.id === selected) choose(null);
                          }, false);
                        }}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                    {p.id === selected && versions && versions.length > 0 && (
                      <div ref={versionListRef} className="edu-version-list">
                        {(allVersions ? versions : versions.slice(0, SHOWN_VERSIONS)).map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            className={`edu-version-item ${v.id === selectedVersion ? 'selected' : ''}`}
                            aria-pressed={v.id === selectedVersion}
                            onClick={() => choose(p.id, v.id)}
                            onDoubleClick={() => load(p.id, v.id)}
                          >
                            <Icon name={TRIGGER_ICONS[v.trigger]} />
                            <span className="edu-version-text">
                              <span>
                                {formatTime(v.createdAt, locale)} ·{' '}
                                {t(`VERSION_TRIGGER_${v.trigger}`, undefined, locale)} ·{' '}
                                {t('PROGRAM_BLOCK_COUNT', { count: v.blockCount }, locale)}
                              </span>
                              {v.label && (
                                <span className="edu-version-star">
                                  <Icon name="star" />
                                  <em>{v.label}</em>
                                </span>
                              )}
                            </span>
                          </button>
                        ))}
                        {!allVersions && versions.length > SHOWN_VERSIONS && (
                          <button
                            type="button"
                            className="edu-link-btn edu-version-more"
                            onClick={() => setAllVersions(true)}
                          >
                            {t('PROGRAM_ALL_VERSIONS', { count: versions.length }, locale)}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            {preview === null ? (
              <p className="edu-empty-note">
                {t(selected ? 'LOADING' : 'PROGRAM_PICK_ONE', undefined, locale)}
              </p>
            ) : preview === 'failed' ? (
              <p className="edu-empty-note">{t('PROGRAM_NO_PREVIEW', undefined, locale)}</p>
            ) : (
              <ProgramPreview draft={preview} />
            )}
          </div>
        </div>
        <div className="edu-modal-footer">
          <button type="button" className="edu-modal-btn secondary" onClick={onClose}>
            {t('BUTTON_CANCEL', undefined, locale)}
          </button>
          <button
            type="button"
            className="edu-modal-btn primary"
            disabled={!selected}
            onClick={() => selected && load(selected, selectedVersion)}
          >
            <Icon name="openProgram" />
            {t('PROGRAM_LOAD', undefined, locale)}
          </button>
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
