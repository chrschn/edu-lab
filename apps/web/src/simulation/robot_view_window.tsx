import { t } from '@edulab/i18n';
import { showsBoard } from '@edulab/simulator';
import type { RobotView } from '@edulab/protocol';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import { AmbientLightPanel } from './ambient_light_panel.js';
import { BoardPicture } from './board_view.js';
import { BoardSensorPanel } from './board_sensor_panel.js';
import { FloatingWindow } from './floating_window.js';
import { GesturePanel } from './gesture_panel.js';
import { IrRemotePanel } from './ir_remote_panel.js';
import './robot_view_window.css';

/** The floating robot window of `view`: the board's sensor controls, or the robot's picture. */
function SimRobotViewFrame({ view }: { view: RobotView }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const position = useLabStore((s) => s.simRobotViewPosition);
  const setPosition = useLabStore((s) => s.setSimRobotViewPosition);
  const setOpen = useLabStore((s) => s.setSimRobotViewOpen);
  // A board is already drawn in the SIM drawer.
  const board = useLabStore((s) => showsBoard(s.manifest, s.configuration));
  return (
    <FloatingWindow
      id="simRobotView"
      title={view.name}
      closeLabel={t('SIM_WINDOW_CLOSE', undefined, locale)}
      className="edu-sim-robot-view"
      position={position}
      onMove={setPosition}
      onClose={() => setOpen(false)}
      initialCorner="bottom-right"
    >
      {board ? (
        <BoardSensorPanel />
      ) : (
        <>
          <BoardPicture view={view} />
          <GesturePanel />
          <AmbientLightPanel />
          <IrRemotePanel />
        </>
      )}
    </FloatingWindow>
  );
}

/** The floating window with the robot's front view, while the SIM drawer is active. */
export function SimRobotViewWindow(): ReactElement | null {
  const view = useLabStore((s) => s.manifest.robotView);
  const visible = useLabStore((s) => s.activeDrawer === 'sim' && s.simRobotViewOpen);
  return visible && view ? <SimRobotViewFrame view={view} /> : null;
}
