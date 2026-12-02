import { describe, expect, it } from 'vitest';
import { tierFromUrlQuery } from '../store/layout_slice.js';
import { isValidProgramName } from '../store/program_slice.js';
import { useLabStore } from '../store/use_lab_store.js';

describe('tier URL parameter', () => {
  it('selects the beginner or expert tier', () => {
    expect(tierFromUrlQuery('?tier=beginner')).toBe('beginner');
    expect(tierFromUrlQuery('?loadSystem=ev3dev&tier=Expert')).toBe('expert');
  });

  it('falls back to the beginner tier without a known value', () => {
    expect(tierFromUrlQuery('')).toBe('beginner');
    expect(tierFromUrlQuery('?tier=advanced')).toBe('beginner');
    expect(tierFromUrlQuery('?tier=toString')).toBe('beginner');
  });
});

describe('landing page from the lab', () => {
  it('opens over the lab and stops the simulation', () => {
    useLabStore.setState({ showLanding: false, simRunning: true });
    useLabStore.getState().openLanding();
    const { showLanding, simRunning } = useLabStore.getState();
    expect({ showLanding, simRunning }).toEqual({ showLanding: true, simRunning: false });
  });
});

describe('lab changes', () => {
  it('are noted by user edits and cleared by a robot change', () => {
    useLabStore.getState().setRobotPlatform('mbot');
    expect(useLabStore.getState().labChanged).toBe(false);
    useLabStore.getState().selectPresetConfiguration('standard');
    expect(useLabStore.getState().labChanged).toBe(true);
    useLabStore.getState().setRobotPlatform('mbot');
    useLabStore.getState().setNativeCodeOverride('// edited');
    expect(useLabStore.getState().labChanged).toBe(true);
    useLabStore.getState().setRobotPlatform('mbot');
    useLabStore.getState().markLabChanged();
    expect(useLabStore.getState().labChanged).toBe(true);
  });

  it('are cleared by saving', () => {
    useLabStore.getState().markLabChanged();
    useLabStore.getState().markLabUnchanged();
    expect(useLabStore.getState().labChanged).toBe(false);
  });
});

describe('sections', () => {
  it('leave the lab and stop the simulation, and the start page leads back to the lab', () => {
    useLabStore.setState({ section: 'lab', showLanding: false, simRunning: true });
    useLabStore.getState().setSection('gallery');
    expect(useLabStore.getState()).toMatchObject({ section: 'gallery', simRunning: false });
    useLabStore.getState().openLanding();
    expect(useLabStore.getState()).toMatchObject({ section: 'lab', showLanding: true });
  });
});

describe('program menu', () => {
  it('renames the program in the generated code', () => {
    useLabStore.getState().setRobotPlatform('ev3lejosv1');
    useLabStore.getState().setProgramName('LineFollower');
    const { programName, generatedSourceCode, labChanged } = useLabStore.getState();
    expect(programName).toBe('LineFollower');
    expect(generatedSourceCode).toContain('LineFollower');
    expect(labChanged).toBe(true);
  });

  it('accepts names like the legacy lab, and spaces inside them', () => {
    expect(isValidProgramName('NEPOprog')).toBe(true);
    expect(isValidProgramName('_Linie_2')).toBe(true);
    expect(isValidProgramName('Größe')).toBe(true);
    expect(isValidProgramName('2fast')).toBe(false);
    expect(isValidProgramName('my line follower')).toBe(true);
    expect(isValidProgramName('a b')).toBe(true);
    expect(isValidProgramName('trailing ')).toBe(false);
    expect(isValidProgramName(' leading')).toBe(false);
    expect(isValidProgramName('')).toBe(false);
    expect(isValidProgramName('a'.repeat(255))).toBe(true);
    expect(isValidProgramName('a'.repeat(256))).toBe(false);
  });

  it('starts a new program with the default configuration and extensions, in the same drawer', () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    const defaultConfiguration = useLabStore.getState().configuration;
    useLabStore.getState().toggleExtension('nn');
    useLabStore.getState().updateConfiguration({ ...defaultConfiguration, trackWidthCm: 99 });
    useLabStore.getState().setProgramName('Old');
    useLabStore.getState().setActiveDrawer('code');
    const revision = useLabStore.getState().workspaceRevision;

    useLabStore.getState().newProgram();
    const state = useLabStore.getState();
    expect(state.programName).toBe('NEPOprog');
    expect(state.workspaceRevision).toBe(revision + 1);
    expect(state.labChanged).toBe(false);
    expect(state.configuration).toEqual(defaultConfiguration);
    expect(state.activeExtensions).not.toContain('nn');
    expect(state.activeDrawer).toBe('code');
  });
});
