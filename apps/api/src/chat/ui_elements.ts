import type { ChatUiId } from '@edulab/protocol';

/** What each UI element the chat buddy may point to does, for the prompt. */
export const CHAT_UI_DESCRIPTIONS: Readonly<Record<ChatUiId, string>> = {
  tab_program:
    'Tab "Program" below the top bar: the block workspace with the toolbox. To delete blocks, drag them onto the trash can at the lower right of the workspace or back onto the toolbox, or select them and press Delete.',
  tab_configuration:
    'Tab "Robot Configuration" below the top bar: which sensors and motors the robot has and on which ports.',
  tab_nn:
    'Tab "Neural Network (xNN)" below the top bar, shown when the neural network extension is active. For robots that support it, the "+ xNN" button after the tabs adds it, and the x next to the tab removes it.',
  drawer_sim:
    'Tab "Simulation" on the right edge: opens the simulation drawer, which runs the program on a simulated robot.',
  drawer_code:
    'Tab "Code" on the right edge: opens a drawer with the program as generated source code.',
  drawer_extensions:
    'Tab "Extensions" on the right edge: opens a drawer to load MakeCode extensions.',
  section_lab:
    'Button "Lab" in the top bar: back to the lab with the program, or to the start page to choose a robot if none is open yet.',
  section_tutorials:
    'Button "Tutorials" in the top bar: opens the tutorials page, filtered by title and robot. There are no tutorials yet.',
  section_gallery:
    'Button "Gallery" in the top bar: opens the page of programs that others have published, filtered by title and robot. The gallery is still empty.',
  login: 'Button "Log in" in the top bar. Logging in is not available yet; the button is disabled.',
  robot_selector:
    "The robot's name with a down arrow at the right of the top bar: picks another robot.",
  program_menu:
    "The program's name with a down arrow at the start of the tab bar: renames the program or starts a new, empty one.",
  language: 'Language menu in the top bar.',
  run_on_robot:
    "Round play button at the lower left of the program: transfers the program to the robot and runs it. If no robot is connected yet, it first connects one (the robot's connection is below); the lab has no other connect button.",
  stop_robot: 'Round stop button in place of the play button: stops the program on the robot.',
  share_program:
    'Round share button next to the play button: copies a link to the program that others can open.',
  toolbox_search: 'Search field at the top of the toolbox: finds blocks by name.',
  tier_beginner: 'Button at the top of the toolbox: switches to the beginner toolbox.',
  tier_expert: 'Button at the top of the toolbox: switches to the expert toolbox.',
  sim_reset: 'Button at the top of the simulation drawer: puts the robot back to its start.',
  sim_robot:
    "Round robot button at the lower left of the simulation drawer: opens a window with the robot's LEDs, display and buttons. Not the simulation itself; that is drawer_sim.",
  sim_values: 'Round button at the lower left of the simulation drawer: shows the sensor values.',
  sim_pen: 'Button at the top of the simulation drawer: the robot draws its path.',
  sim_scene: 'Button at the top of the simulation drawer: picks another background.',
  sim_maximize: 'Button at the top of the simulation drawer: makes the simulation bigger.',
  sim_portrait: 'Button at the top of the simulation drawer: turns the simulation upright.',
};
