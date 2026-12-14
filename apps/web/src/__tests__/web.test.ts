import { blocksSimulationRun } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { buildDynamicBlocklyToolbox } from '../blockly/toolbox_builder.js';
import { runProgramOnRobot } from '../hardware/hardware_runner.js';
import {
  getSimulationScene,
  resetSimulationScene,
  publishSimulationTelemetry,
  restartSimulationProgram,
  useSimTelemetry,
} from '../simulation/simulation_engine.js';
import { runError, useLabStore } from '../store/use_lab_store.js';

/** The parts of Blockly toolbox items the tests look at. */
interface ToolboxNode {
  kind: string;
  name?: string;
  type?: string;
  contents?: ToolboxNode[];
}

function itemsOf(node: { contents?: unknown } | undefined): ToolboxNode[] {
  return (node?.contents ?? []) as ToolboxNode[];
}

function categoryNamed(toolbox: { contents?: unknown }, name: string): ToolboxNode | undefined {
  return itemsOf(toolbox).find((c) => c.name === name);
}

describe('@edulab/web dynamic toolbox builder & modular store/runner', () => {
  it('filters programming blocks by configuration and groups blocks by single-level subcategory in Expert mode', () => {
    const calliope = getRequiredPlatformManifest('calliope2017NoBlue');
    const standardConf = calliope.presetConfigurations[0].configuration;

    // In standard Calliope config, there is NO external motor or differential drive
    const beginnerToolbox = buildDynamicBlocklyToolbox(
      calliope,
      standardConf,
      'beginner',
      [],
      [],
      'en',
    );
    const actionCatBeginner = categoryNamed(beginnerToolbox, 'Action');
    expect(actionCatBeginner).toBeDefined();
    const blockTypesWithoutMotor = itemsOf(actionCatBeginner).map((b) => b.type);
    expect(blockTypesWithoutMotor).not.toContain('robActions_motorDiff_on_for');
    expect(blockTypesWithoutMotor).toContain('robActions_display_text');

    // When switching to the Calli:bot 2 preset configuration, differential drive blocks appear!
    const callibotConf = calliope.presetConfigurations[1].configuration;
    const callibotToolbox = buildDynamicBlocklyToolbox(
      calliope,
      callibotConf,
      'beginner',
      [],
      [],
      'en',
    );
    const actionCatCallibot = categoryNamed(callibotToolbox, 'Action');
    expect(actionCatCallibot).toBeDefined();
    const blockTypesWithCallibot = itemsOf(actionCatCallibot).map((b) => b.type);
    expect(blockTypesWithCallibot).toContain('robActions_motorDiff_on_for');

    // In the expert tier, the Action category has subcategories.
    const expertToolbox = buildDynamicBlocklyToolbox(
      calliope,
      callibotConf,
      'expert',
      [],
      [],
      'en',
    );
    const actionCatExpert = categoryNamed(expertToolbox, 'Action');
    expect(actionCatExpert).toBeDefined();
    const subcategoryNames = itemsOf(actionCatExpert)
      .filter((item) => item.kind === 'category')
      .map((item) => item.name);
    expect(subcategoryNames).toContain('Drive');
    expect(subcategoryNames).toContain('Move');
    expect(subcategoryNames).toContain('Display');
    expect(subcategoryNames).toContain('Lights');
    expect(subcategoryNames).toContain('Sound');

    // The Calli:bot's motors also run as a pair, and its servos turn.
    const move = itemsOf(actionCatExpert).find((item) => item.name === 'Move');
    const moveBlocks = move ? itemsOf(move).map((b) => b.type) : [];
    expect(moveBlocks).toContain('mbedActions_motors_on');
    expect(moveBlocks).toContain('mbedActions_motors_stop');
    expect(moveBlocks).toContain('robActions_servo_on_for_ardu');
  });

  it('keeps a category flat in the expert tier when only one subcategory remains', () => {
    const rob3rta = getRequiredPlatformManifest('rob3rta');
    const toolbox = buildDynamicBlocklyToolbox(
      rob3rta,
      rob3rta.presetConfigurations[0].configuration,
      'expert',
      [],
      [],
      'en',
    );
    const action = itemsOf(categoryNamed(toolbox, 'Action'));
    expect(action.filter((item) => item.kind === 'category')).toEqual([]);
    expect(action.map((item) => item.type)).toEqual(
      expect.arrayContaining(['robActions_led_switch', 'bob3Actions_remember']),
    );
  });

  it('coordinates UI state (simRunning, showRobotModal, statusToast) and hardwareRunner across split modules', () => {
    const store = useLabStore.getState();
    expect(store.simRunning).toBe(false);
    expect(store.showRobotModal).toBe(false);
    expect(store.statusToast).toBeNull();

    store.setSimRunning((prev) => !prev);
    expect(useLabStore.getState().simRunning).toBe(true);

    store.setShowRobotModal(true);
    expect(useLabStore.getState().showRobotModal).toBe(true);
    store.setShowRobotModal(false);

    runProgramOnRobot();
    // The test environment has no WebUSB, so a dialog offers the download.
    expect(useLabStore.getState().transportProblem).toBe('NO_BROWSER_API');
    store.setTransportProblem(null);
  });

  it('refuses to run a program with errors on the robot and in the simulation', () => {
    const store = useLabStore.getState();
    const previousWorkspace = store.workspaceState;
    store.setSimRunning(false);
    store.dismissToast();
    // A parameter of a function, set in the main program.
    store.updateWorkspaceState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start_root',
            next: {
              block: {
                type: 'variables_set',
                id: 'set_x',
                fields: { VAR: 'x' },
                inputs: {
                  VALUE: { block: { type: 'math_number', id: 'one', fields: { NUM: 1 } } },
                },
              },
            },
          },
          {
            type: 'robProcedures_defnoreturn',
            id: 'def',
            fields: { NAME: 'doSomething' },
            inputs: {
              ST: {
                block: {
                  type: 'robLocalVariables_declare',
                  id: 'p',
                  fields: { VAR: 'x', TYPE: 'Number' },
                },
              },
            },
          },
        ],
      },
    });
    expect(useLabStore.getState().diagnostics.map((d) => d.code)).toEqual([
      'VARIABLE_OUT_OF_SCOPE',
    ]);

    store.setSimRunning(true);
    expect(useLabStore.getState().simRunning).toBe(false);
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      message: t('VALIDATION_BANNER_INVALID_PROGRAM'),
    });
    // Each refusal reveals the warnings of the offending blocks anew.
    const simReveal = useLabStore.getState().diagnosticsReveal;
    expect(simReveal?.blockIds).toEqual(['set_x']);

    store.dismissToast();
    runProgramOnRobot();
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      message: t('VALIDATION_BANNER_INVALID_PROGRAM'),
    });
    expect(useLabStore.getState().diagnosticsReveal?.blockIds).toEqual(['set_x']);
    expect(useLabStore.getState().diagnosticsReveal?.id).not.toBe(simReveal?.id);

    // Fixing the program closes its error toast.
    store.updateWorkspaceState(previousWorkspace);
    expect(useLabStore.getState().statusToast).toBeNull();
  });

  it('keeps the simulation scene outside the SIM drawer and rebuilds it only on explicit reset', () => {
    resetSimulationScene();
    const scene = getSimulationScene();
    expect(scene.robots).toHaveLength(1);
    // Reading the scene again (e.g. after the drawer is reopened) returns the same instance
    expect(getSimulationScene()).toBe(scene);

    resetSimulationScene();
    expect(getSimulationScene()).not.toBe(scene);
    expect(getSimulationScene().robots[0]?.chassis.file).toBe(scene.robots[0]?.chassis.file);
  });

  it('stops the simulation when the SIM drawer is closed or another drawer is opened', () => {
    const store = useLabStore.getState();
    store.setActiveDrawer('sim');
    store.setSimRunning(true);
    store.setActiveDrawer(null);
    expect(useLabStore.getState().simRunning).toBe(false);

    store.setActiveDrawer('sim');
    store.setSimRunning(true);
    store.setActiveDrawer('code');
    expect(useLabStore.getState().simRunning).toBe(false);
    store.setActiveDrawer('sim');
  });

  it('restarts the program from the beginning while preserving the robot pose', () => {
    resetSimulationScene();
    const robot = getSimulationScene().robots[0];
    const firstInterpreter = robot.interpreter;
    robot.pose = { x: 321, y: 123, thetaRad: 1 };

    restartSimulationProgram();
    expect(robot.interpreter).not.toBe(firstInterpreter);
    expect(robot.interpreter.getProgramCounter()).toBe(0);
    expect(robot.pose).toEqual({ x: 321, y: 123, thetaRad: 1 });
  });

  it('publishes simulation telemetry to React only when displayed values change', () => {
    // Attach a text display block to the program.
    useLabStore.getState().updateWorkspaceState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start_root',
            next: {
              block: {
                type: 'robActions_display_text',
                id: 'hello_block',
                fields: { TYPE: 'TEXT' },
                inputs: {
                  OUT: {
                    block: {
                      type: 'text',
                      id: 'hello_text',
                      fields: { TEXT: 'Hello EDU Lab' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    });
    resetSimulationScene();
    expect(useSimTelemetry.getState().backgroundId).toBe(getSimulationScene().background?.id ?? '');
    expect(useSimTelemetry.getState().displayText).toBe('');

    restartSimulationProgram();
    getSimulationScene().step(1 / 60, Date.now());
    publishSimulationTelemetry();
    const snapshot = useSimTelemetry.getState();
    expect(snapshot.displayText).toBe('Hello EDU Lab');

    // Unchanged values must not replace the state object
    publishSimulationTelemetry();
    expect(useSimTelemetry.getState()).toBe(snapshot);
  });
});

describe('leaving the configuration tab', () => {
  it('keeps the tab open and shows an error toast while the configuration is invalid', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('calliope2017NoBlue');
    const valid = useLabStore.getState().configuration;
    store.setActiveTab('configuration');
    store.updateConfiguration({
      ...valid,
      components: {
        ...valid.components,
        A: {
          id: 'A',
          name: 'A',
          componentType: 'LED',
          isBuiltin: false,
          connections: { PORT: 'P1' },
          properties: {},
        },
        B: {
          id: 'B',
          name: 'B',
          componentType: 'LED',
          isBuiltin: false,
          connections: { PORT: 'P1' },
          properties: {},
        },
      },
    });

    store.setActiveTab('program');
    expect(useLabStore.getState().activeTab).toBe('configuration');
    expect(useLabStore.getState().statusToast).toMatchObject({
      kind: 'error',
      placement: 'center',
    });
    expect(useLabStore.getState().statusToast?.message).toContain('P1');

    // Running names the configuration, not the program, as the reason.
    store.setSimRunning(true);
    expect(useLabStore.getState().simRunning).toBe(false);
    expect(useLabStore.getState().statusToast?.message).toBe(
      runError(
        useLabStore.getState().configuration,
        useLabStore.getState().manifest,
        'en',
        blocksSimulationRun,
        useLabStore.getState().diagnostics,
      ).message,
    );
    expect(useLabStore.getState().statusToast?.placement).toBe('center');
    expect(useLabStore.getState().statusToast?.message).not.toBe(
      t('VALIDATION_BANNER_INVALID_PROGRAM'),
    );

    // Fixing the configuration closes its error toast.
    store.updateConfiguration(valid);
    expect(useLabStore.getState().statusToast).toBeNull();
    store.setActiveTab('program');
    expect(useLabStore.getState().activeTab).toBe('program');
    expect(useLabStore.getState().statusToast).toBeNull();
  });
});
