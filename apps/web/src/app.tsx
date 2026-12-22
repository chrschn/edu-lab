import { lazy, Suspense, useEffect } from 'react';
import type { ReactElement } from 'react';
import { ensureChatAvailabilityLoaded } from './chat/chat_api.js';
import { RightDrawerShell } from './components/right_drawer_shell.js';
import { ToastRegion } from './components/toast_region.js';
import { SubheaderTabBar } from './components/subheader_tab_bar.js';
import { TopNavbar } from './components/top_navbar.js';
import { ensureBlocklyLocaleLoaded, TAB_PANELS } from './components/panels.js';
import { useSimulationEngine } from './simulation/simulation_engine.js';
import { useLabStore } from './store/use_lab_store.js';
import './app.css';

const AccountView = lazy(() =>
  import('./account/account_view.js').then((m) => ({ default: m.AccountView })),
);
const LoginDialog = lazy(() =>
  import('./account/login_dialog.js').then((m) => ({ default: m.LoginDialog })),
);
const ProgramDialogs = lazy(async () => {
  const [{ ProgramDialogs: Dialogs }] = await Promise.all([
    import('./account/program_dialogs.js'),
    ensureBlocklyLocaleLoaded(),
  ]);
  return { default: Dialogs };
});
const TutorialsView = lazy(() =>
  import('./components/catalog_view.js').then((m) => ({ default: m.TutorialsView })),
);
const GalleryView = lazy(() =>
  import('./components/catalog_view.js').then((m) => ({ default: m.GalleryView })),
);
const LandingPage = lazy(() =>
  import('./components/landing_page.js').then((m) => ({ default: m.LandingPage })),
);
const RobotSelectorModal = lazy(() =>
  import('./components/robot_selector_modal.js').then((m) => ({ default: m.RobotSelectorModal })),
);
const RobotConnectDialog = lazy(() =>
  import('./hardware/robot_connect_dialog.js').then((m) => ({ default: m.RobotConnectDialog })),
);
const CompilerOutputDialog = lazy(() =>
  import('./hardware/compiler_output_dialog.js').then((m) => ({
    default: m.CompilerOutputDialog,
  })),
);
const TransportUnsupportedDialog = lazy(() =>
  import('./hardware/transport_unsupported_dialog.js').then((m) => ({
    default: m.TransportUnsupportedDialog,
  })),
);
const SimRobotViewWindow = lazy(() =>
  import('./simulation/robot_view_window.js').then((m) => ({ default: m.SimRobotViewWindow })),
);
const SimValuesWindow = lazy(() =>
  import('./simulation/sim_values_panel.js').then((m) => ({ default: m.SimValuesWindow })),
);

/** Layout of the lab; its parts share their state through {@link useLabStore}. */
export function App(): ReactElement {
  const ActiveTab = TAB_PANELS[useLabStore((state) => state.activeTab)].component;
  const showLanding = useLabStore((state) => state.showLanding);
  const section = useLabStore((state) => state.section);
  const showRobotModal = useLabStore((state) => state.showRobotModal);
  const connectDialogOpen = useLabStore((state) => state.connectDialogOpen);
  const transportProblemOpen = useLabStore((state) => state.transportProblem !== null);
  const compilerOutputOpen = useLabStore((state) => state.compilerOutput !== null);
  const accountDialogOpen = useLabStore((state) => state.accountDialog !== null);
  const programDialogsOpen = useLabStore(
    (state) => state.programDialog !== null || state.saveStatus === 'conflict',
  );
  const simRobotViewOpen = useLabStore(
    (state) =>
      state.activeDrawer === 'sim' && state.simRobotViewOpen && Boolean(state.manifest.robotView),
  );
  const simValuesOpen = useLabStore((state) => state.activeDrawer === 'sim' && state.simValuesOpen);
  // Here rather than in the SIM drawer, so the scene is kept while the drawer is closed.
  useSimulationEngine();
  // Defer `/api/init` until the user enters the lab so Referer reflects the chosen platform.
  useEffect(() => {
    if (!showLanding) ensureChatAvailabilityLoaded();
  }, [showLanding]);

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
                <Suspense fallback={null}>
                  <ActiveTab />
                </Suspense>
              </div>
            </div>

            <RightDrawerShell />
            {/* Children of the main area, which they can be moved over. */}
            {simRobotViewOpen && <SimRobotViewWindow />}
            {simValuesOpen && <SimValuesWindow />}
          </main>
        )}
      </Suspense>

      <ToastRegion />
      <Suspense fallback={null}>
        {showRobotModal && <RobotSelectorModal />}
        {connectDialogOpen && <RobotConnectDialog />}
        {transportProblemOpen && <TransportUnsupportedDialog />}
        {compilerOutputOpen && <CompilerOutputDialog />}
        {accountDialogOpen && <LoginDialog />}
        {programDialogsOpen && <ProgramDialogs />}
      </Suspense>
    </div>
  );
}
