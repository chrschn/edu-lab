/** How the chat draws the lab's UI elements that answers point to. */
import type { MessageKey } from '@edulab/i18n';
import type { ChatUiId, Tier } from '@edulab/protocol';
import type { IconName } from '../icons/icons.js';

/**
 * The lab control an element looks like: `tab` shows only the label, `fab*`, `tool` and
 * `*-icon` only the icon (the label becomes the hint text), `select` and `name-box` put the icon
 * after the label.
 */
export type ChatUiLook =
  | 'tab'
  | 'drawer'
  | 'nav'
  | 'select'
  | 'fab'
  | 'fab-stop'
  | 'fab-secondary'
  | 'tool'
  | 'name-box'
  | 'save-icon'
  | 'saved-icon'
  | 'tier'
  | 'search'
  | 'menu'
  | 'link';

export interface ChatUiElement {
  icon: IconName;
  labelKey: MessageKey;
  look: ChatUiLook;
  /** The toolbox tier a click switches to; the other elements are labels only. */
  tier?: Tier;
}

export const CHAT_UI_ELEMENTS: Readonly<Record<ChatUiId, ChatUiElement>> = {
  tab_program: { icon: 'edit', labelKey: 'TAB_PROGRAM', look: 'tab' },
  tab_configuration: { icon: 'robot', labelKey: 'TAB_CONFIGURATION', look: 'tab' },
  tab_nn: { icon: 'catNn', labelKey: 'TAB_NN', look: 'tab' },
  drawer_sim: { icon: 'route', labelKey: 'DRAWER_SIM', look: 'drawer' },
  drawer_code: { icon: 'codeBlocks', labelKey: 'DRAWER_CODE', look: 'drawer' },
  drawer_serial: { icon: 'terminal', labelKey: 'DRAWER_SERIAL', look: 'drawer' },
  drawer_extensions: { icon: 'extension', labelKey: 'DRAWER_EXTENSIONS', look: 'drawer' },
  section_lab: { icon: 'edit', labelKey: 'MENU_LAB', look: 'nav' },
  section_tutorials: { icon: 'tutorials', labelKey: 'MENU_TUTORIALS', look: 'nav' },
  section_gallery: { icon: 'gallery', labelKey: 'MENU_GALLERY', look: 'nav' },
  login: { icon: 'login', labelKey: 'MENU_LOGIN', look: 'nav' },
  login_group: { icon: 'group', labelKey: 'LOGIN_TAB_GROUP', look: 'menu' },
  signup: { icon: 'account', labelKey: 'LOGIN_CREATE_ACCOUNT', look: 'link' },
  forgot_password: { icon: 'login', labelKey: 'LOGIN_FORGOT', look: 'link' },
  account_menu: { icon: 'account', labelKey: 'ACCOUNT_MENU', look: 'nav' },
  account_view: { icon: 'account', labelKey: 'ACCOUNT_PROFILE', look: 'menu' },
  logout: { icon: 'logout', labelKey: 'LOGOUT', look: 'menu' },
  robot_selector: { icon: 'robot', labelKey: 'MENU_ROBOT', look: 'nav' },
  program_menu: { icon: 'chevronDown', labelKey: 'PROGRAM_UNNAMED', look: 'name-box' },
  save_program: { icon: 'fileSave', labelKey: 'PROGRAM_SAVE_TOOLTIP', look: 'save-icon' },
  open_program: { icon: 'openProgram', labelKey: 'PROGRAM_OPEN', look: 'menu' },
  save_version: { icon: 'versions', labelKey: 'VERSION_SAVE_TITLE', look: 'menu' },
  share_group: { icon: 'group', labelKey: 'SHARE_GROUP_TITLE', look: 'menu' },
  save_status: { icon: 'check', labelKey: 'SAVE_STATUS_saved', look: 'saved-icon' },
  save_configuration: { icon: 'fileSave', labelKey: 'PROGRAM_SAVE', look: 'link' },
  language: { icon: 'chevronDown', labelKey: 'MENU_LANGUAGE', look: 'select' },
  run_on_robot: { icon: 'play', labelKey: 'MENU_RUN_ON_ROBOT', look: 'fab' },
  stop_robot: { icon: 'stop', labelKey: 'MENU_STOP_ROBOT', look: 'fab-stop' },
  share_program: { icon: 'share', labelKey: 'MENU_SHARE_PROGRAM', look: 'fab-secondary' },
  toolbox_search: { icon: 'search', labelKey: 'TOOLBOX_SEARCH_PLACEHOLDER', look: 'search' },
  tier_beginner: {
    icon: 'level1',
    labelKey: 'TIER_BEGINNER_SHORT',
    look: 'tier',
    tier: 'beginner',
  },
  tier_expert: { icon: 'level2', labelKey: 'TIER_EXPERT_SHORT', look: 'tier', tier: 'expert' },
  sim_reset: { icon: 'reset', labelKey: 'MENU_SIM_RESET', look: 'tool' },
  sim_robot: { icon: 'robot', labelKey: 'MENU_SIM_ROBOT', look: 'fab-secondary' },
  sim_values: { icon: 'values', labelKey: 'MENU_SIM_VALUES', look: 'fab-secondary' },
  sim_pen: { icon: 'pen', labelKey: 'MENU_SIM_PEN', look: 'tool' },
  sim_scene: { icon: 'image', labelKey: 'MENU_SIM_SCENE', look: 'tool' },
  sim_maximize: { icon: 'maximize', labelKey: 'MENU_SIM_MAXIMIZE', look: 'tool' },
  sim_portrait: { icon: 'rotate', labelKey: 'MENU_SIM_PORTRAIT', look: 'tool' },
};
