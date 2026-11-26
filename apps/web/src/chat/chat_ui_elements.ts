/** How the chat draws the lab's UI elements that answers point to. */
import type { MessageKey } from '@edulab/i18n';
import type { ChatUiId } from '@edulab/protocol';
import type { IconName } from '../icons/icons.js';

export const CHAT_UI_ELEMENTS: Readonly<
  Record<ChatUiId, { icon: IconName; labelKey: MessageKey }>
> = {
  tab_program: { icon: 'edit', labelKey: 'TAB_PROGRAM' },
  tab_configuration: { icon: 'robot', labelKey: 'TAB_CONFIGURATION' },
  tab_nn: { icon: 'catNn', labelKey: 'TAB_NN' },
  drawer_sim: { icon: 'route', labelKey: 'DRAWER_SIM' },
  drawer_code: { icon: 'codeBlocks', labelKey: 'DRAWER_CODE' },
  drawer_extensions: { icon: 'extension', labelKey: 'DRAWER_EXTENSIONS' },
  robot_selector: { icon: 'robot', labelKey: 'MENU_ROBOT' },
  extensions: { icon: 'extension', labelKey: 'MENU_EXTENSIONS' },
  language: { icon: 'chevronDown', labelKey: 'MENU_LANGUAGE' },
  run_on_robot: { icon: 'play', labelKey: 'MENU_RUN_ON_ROBOT' },
  stop_robot: { icon: 'stop', labelKey: 'MENU_STOP_ROBOT' },
  share_program: { icon: 'share', labelKey: 'MENU_SHARE_PROGRAM' },
  toolbox_search: { icon: 'search', labelKey: 'TOOLBOX_SEARCH_PLACEHOLDER' },
  toolbox_tier: { icon: 'values', labelKey: 'TIER_LABEL' },
  sim_reset: { icon: 'reset', labelKey: 'MENU_SIM_RESET' },
  sim_robot: { icon: 'robot', labelKey: 'MENU_SIM_ROBOT' },
  sim_values: { icon: 'values', labelKey: 'MENU_SIM_VALUES' },
  sim_pen: { icon: 'pen', labelKey: 'MENU_SIM_PEN' },
  sim_scene: { icon: 'image', labelKey: 'MENU_SIM_SCENE' },
  sim_maximize: { icon: 'maximize', labelKey: 'MENU_SIM_MAXIMIZE' },
  sim_portrait: { icon: 'rotate', labelKey: 'MENU_SIM_PORTRAIT' },
};
