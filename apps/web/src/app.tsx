import type { ReactElement } from 'react';
import { BlocklyWorkspacePane } from './blockly/blockly_workspace_pane.js';
import { RightDrawerShell } from './components/right_drawer_shell.js';
import { RobotSelectorModal } from './components/robot_selector_modal.js';
import { StatusToast } from './components/status_toast.js';
import { SubheaderTabBar } from './components/subheader_tab_bar.js';
import { TopNavbar } from './components/top_navbar.js';
import { ValidationBanner } from './components/validation_banner.js';
import { ConfigurationTab } from './configuration/configuration_tab.js';
import { NeuralNetworkTab } from './extensions/neural_network_tab.js';
import { SimRobotViewWindow } from './simulation/robot_view_window.js';
import { SimValuesWindow } from './simulation/sim_values_panel.js';
import { useSimulationEngine } from './simulation/simulation_engine.js';
import { useLabStore } from './store/use_lab_store.js';
import './app.css';

/** Layout of the lab; its parts share their state through {@link useLabStore}. */
export function App(): ReactElement {
  const activeTab = useLabStore((state) => state.activeTab);
  // Here rather than in the SIM drawer, so the scene is kept while the drawer is closed.
  useSimulationEngine();

  return (
    <div className="edu-shell">
      <TopNavbar />
      <SubheaderTabBar />
      <ValidationBanner />

      <main className="edu-main">
        <div className="edu-workspace-pane">
          {activeTab === 'program' && <BlocklyWorkspacePane />}
          {activeTab === 'configuration' && <ConfigurationTab />}
          {activeTab === 'nn' && <NeuralNetworkTab />}
        </div>

        <RightDrawerShell />
        {/* Children of the main area, which they can be moved over. */}
        <SimRobotViewWindow />
        <SimValuesWindow />
      </main>

      <StatusToast />
      <RobotSelectorModal />
    </div>
  );
}
