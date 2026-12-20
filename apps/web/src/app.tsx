import { lazy, Suspense } from 'react';
import type { ReactElement } from 'react';
import { LoginDialog } from './account/login_dialog.js';
import { ProgramDialogs } from './account/program_dialogs.js';
import { RightDrawerShell } from './components/right_drawer_shell.js';
import { RobotSelectorModal } from './components/robot_selector_modal.js';
import { ToastRegion } from './components/toast_region.js';
import { SubheaderTabBar } from './components/subheader_tab_bar.js';
import { TopNavbar } from './components/top_navbar.js';
import { TAB_PANELS } from './components/panels.js';
import { RobotConnectDialog } from './hardware/robot_connect_dialog.js';
import { CompilerOutputDialog } from './hardware/compiler_output_dialog.js';
import { TransportUnsupportedDialog } from './hardware/transport_unsupported_dialog.js';
import { SimRobotViewWindow } from './simulation/robot_view_window.js';
import { SimValuesWindow } from './simulation/sim_values_panel.js';
import { useSimulationEngine } from './simulation/simulation_engine.js';
import { useLabStore } from './store/use_lab_store.js';
import './app.css';

const AccountView = lazy(() =>
  import('./account/account_view.js').then((m) => ({ default: m.AccountView })),
);
const TutorialsView = lazy(() =>
  import('./components/catalog_view.js').then((m) => ({ default: m.TutorialsView })),
);
const GalleryView = lazy(() =>
  import('./components/catalog_view.js').then((m) => ({ default: m.GalleryView })),
);
const LandingPage = lazy(() =>
  import('./components/landing_page.js').then((m) => ({ default: m.LandingPage })),
);

/** Layout of the lab; its parts share their state through {@link useLabStore}. */
export function App(): ReactElement {
  const ActiveTab = TAB_PANELS[useLabStore((state) => state.activeTab)].component;
  const showLanding = useLabStore((state) => state.showLanding);
  const section = useLabStore((state) => state.section);
  // Here rather than in the SIM drawer, so the scene is kept while the drawer is closed.
  useSimulationEngine();

  return (
    <div className="edu-shell">
      <TopNavbar />

      <Suspense fallback={null}>
        {section === 'account' ? (
          <AccountView />
        ) : section === 'tutorials' ? (
          <TutorialsView />
        ) : section === 'gallery' ? (
          <GalleryView />
        ) : showLanding ? (
          <LandingPage />
        ) : (
          <main className="edu-main">
            <div className="edu-workspace-column">
              <SubheaderTabBar />
              <div className="edu-workspace-pane">
                <ActiveTab />
              </div>
            </div>

            <RightDrawerShell />
            {/* Children of the main area, which they can be moved over. */}
            <SimRobotViewWindow />
            <SimValuesWindow />
          </main>
        )}
      </Suspense>

      <ToastRegion />
      <RobotSelectorModal />
      <RobotConnectDialog />
      <TransportUnsupportedDialog />
      <CompilerOutputDialog />
      <LoginDialog />
      <ProgramDialogs />
    </div>
  );
}
