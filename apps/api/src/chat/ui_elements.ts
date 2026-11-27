import type { ChatUiId } from '@edulab/protocol';

/** What each UI element the chat buddy may point to does, for the prompt. */
export const CHAT_UI_DESCRIPTIONS: Readonly<Record<ChatUiId, string>> = {
  tab_program: 'Tab "Program" below the top bar: the block workspace with the toolbox.',
  tab_configuration:
    'Tab "Configuration": which sensors and motors the robot has and on which ports.',
  tab_nn: 'Tab "Neural network", shown when the neural network extension is active.',
  drawer_sim: 'Drawer "Simulation" on the right: runs the program on a simulated robot.',
  drawer_code: 'Drawer "Code" on the right: shows the program as generated source code.',
  drawer_extensions: 'Drawer "Extensions" on the right: loads MakeCode extensions.',
  robot_selector: 'Button "Robot" in the top bar: picks another robot.',
  extensions: 'Button "Extensions" in the top bar: opens the extensions drawer.',
  language: 'Language menu in the top bar.',
  run_on_robot: 'Button "Run on robot": transfers the program to the connected robot and runs it.',
  stop_robot: 'Button "Stop": stops the program on the robot.',
  share_program: 'Button "Share": copies a link to the program that others can open.',
  toolbox_search: 'Search field at the top of the toolbox: finds blocks by name.',
  tier_beginner: 'Button at the top of the toolbox: switches to the beginner toolbox.',
  tier_expert: 'Button at the top of the toolbox: switches to the expert toolbox.',
  sim_reset: 'Simulation button: puts the robot back to its start.',
  sim_robot: 'Simulation button: shows the robot window with its LEDs, display and buttons.',
  sim_values: 'Simulation button: shows the sensor values.',
  sim_pen: 'Simulation button: the robot draws its path.',
  sim_scene: 'Simulation button: picks another background.',
  sim_maximize: 'Simulation button: makes the simulation bigger.',
  sim_portrait: 'Simulation button: turns the simulation upright.',
};
