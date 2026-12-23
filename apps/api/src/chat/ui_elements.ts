import type { ChatUiId } from '@edulab/protocol';

/** What each UI element the chat buddy may point to does, for the prompt. */
export const CHAT_UI_DESCRIPTIONS: Readonly<Record<ChatUiId, string>> = {
  tab_program:
    'Tab "Program" below the top bar: the block workspace with the toolbox. To delete blocks, drag them onto the trash can at the lower right of the workspace or back onto the toolbox, or select them and press Delete.',
  tab_configuration:
    'Tab "Robot Configuration" below the top bar: which sensors and motors the robot has and on which ports. Its list loads a ready-made configuration or a saved one with a click; a saved one from the teacher says "From your teacher". With the group button next to a saved configuration, a user who may create groups offers it to a group.',
  tab_nn:
    'Tab "Neural Network (xNN)" below the top bar, shown when the neural network extension is active, with the modes Define, Explore and Learn. For robots that support it, the "+ xNN" button after the tabs adds it, and the x next to the tab removes it.',
  drawer_sim:
    'Tab "Simulation" on the right edge: opens the simulation drawer, which runs the program on a simulated robot.',
  drawer_code:
    'Tab "Code" on the right edge: opens a drawer with the program as generated source code.',
  drawer_serial:
    'Tab "Serial monitor" on the right edge, below "Code": opens a drawer that lists what the block "show on Serial Monitor" prints, from the simulation and from a connected robot, with buttons to clear and copy it. A simulated program keeps running while this drawer is open.',
  drawer_extensions:
    'Tab "Extensions" on the right edge (only shown when enabled in this deployment): opens a drawer to load MakeCode extensions.',
  section_lab:
    'Button "Lab" in the top bar: back to the lab with the program, or to the start page to choose a robot if none is open yet.',
  section_tutorials:
    'Button "Tutorials" in the top bar: opens the tutorials page, filtered by title and robot. There are no tutorials yet.',
  section_gallery:
    'Button "Gallery" in the top bar: opens the page of programs that others have published, filtered by title and robot. The gallery is still empty.',
  login:
    'Button "Log in" in the top bar, shown when nobody is logged in: opens the login dialog with two tabs. Tab "My account" logs in with user name and password; "Stay logged in" keeps the login for 30 days, without it the login ends after 12 hours or when the browser closes. Below the password field is forgot_password, below the login button signup. Tab "Group" is login_group.',
  login_group:
    'Tab "Group" in the login dialog ("Log in with your group"), for group members: type the group code from the login card (3 letters, then 3 digits) and press "Continue", tap one\'s nickname under "Who are you?", then tap the 4 pictures in the order on the card ("Undo" takes back the last one). Codes used before on the device are listed below the code to tap instead. Scanning the QR code on the card opens this tab with the code filled in. The login ends after 2 hours.',
  signup:
    'Button "Create an account" under "New to EDU Lab?" below the login button in the login dialog\'s tab "My account": a user name (3 to 40 letters, digits, _ . or -), a password of at least 8 characters, the box "I am 16 or older", and an optional email address; then "Create account", which logs in at once.',
  forgot_password:
    'Text button "Forgot your password?" below the login button in the login dialog: sends a 6-digit code to the confirmed email address of the account, which is typed into the dialog with a new password.',
  account_menu:
    "The user's name with a person icon in the top bar, in place of the Log in button once logged in: opens the account menu with the pages of the account (account_view), then Privacy and Log out (logout).",
  account_view:
    'Entry "Profile" in the account menu, the first of the account page\'s sections, which follow it in the menu and are also in the page\'s side menu: Profile (email address, password, deleting the account), Programs and Configurations (everything saved in the account, of all robots, to manage and share with groups), and for own accounts Groups (members, login cards, and what is shared with each group).',
  logout: 'Entry "Log out" in the account menu.',
  robot_selector:
    "The robot's name with a down arrow at the right of the top bar: picks another robot.",
  program_menu:
    'The program\'s name box at the start of the tab bar, with save_program or save_status at its left and a down arrow at its right. A new program shows "Unnamed program". Logged in, a click on the name lets the user type one: an unsaved program is saved under it, a saved one renamed; not logged in, the click opens the login dialog. The down arrow renames the program or starts a new, empty one; once logged in, it also has open_program, save_version and share_group.',
  save_program:
    "Coral file icon at the left of the program's name box, while the program is not saved in the account: asks for a name and saves it there; from then on it saves itself. Not logged in, it opens the login dialog first. Ctrl+S (⌘S on a Mac) does the same.",
  open_program:
    'Entry "Open program" in the program menu, logged in: lists the saved programs with a search, of this robot or all robots, with "From your teacher" at the top for group members. Each one can be opened, renamed or deleted, and its Versions panel restores an earlier version.',
  save_version:
    'Entry "Save a version" in the program menu, for a saved program: keeps the program as it is now as a version, with an optional label. Each run in the simulation or on the robot also keeps a version.',
  share_group:
    'Entry "Share with a group" in the program menu, for a saved program of a user who may create groups: offers it to their groups, whose members open their own copy.',
  save_status:
    'Icon at the left of the program\'s name box, in place of save_program once the program is saved; its tooltip names the state: a check mark for "Saved", the coral file icon for "Changed" or "Saving…" (a click saves at once), a warning for "Not saved, retrying" and an error for "Changed elsewhere" (saved meanwhile in another tab).',
  save_configuration:
    'Button "Save" under "Save Custom Configuration" in the Robot Configuration tab: saves the configuration under the name typed next to it, in the account when logged in, otherwise only in this browser tab.',
  language: 'Language menu in the top bar.',
  run_on_robot:
    "Round play button at the lower left of the program: transfers the program to the robot and runs it. If no robot is connected yet, it first connects one (the robot's connection is below); the lab has no other connect button. For a robot that runs only in the simulation, it says so instead, and for xNN offers to open the program for EV3 (ev3dev) or EV3 (Pybricks).",
  stop_robot: 'Round stop button in place of the play button: stops the program on the robot.',
  share_program:
    'Round share button next to the play button: copies a link to the program that others can open.',
  toolbox_search: 'Search field at the top of the toolbox: finds blocks by name.',
  tier_beginner: 'Button at the top of the toolbox: switches to the beginner toolbox.',
  tier_expert: 'Button at the top of the toolbox: switches to the expert toolbox.',
  sim_reset: 'Button at the top of the simulation drawer: puts the robot back to its start.',
  sim_robot:
    "Round robot button at the lower left of the simulation drawer: opens a window with the robot's LEDs, display and buttons. For an EV3 whose infrared sensor reads the remote, the window also has the IR remote: its channel and its buttons, held with the mouse, the beacon button on until clicked again. Not the simulation itself; that is drawer_sim.",
  sim_values: 'Round button at the lower left of the simulation drawer: shows the sensor values.',
  sim_pen: 'Button at the top of the simulation drawer: the robot draws its path.',
  sim_scene: 'Button at the top of the simulation drawer: picks another background.',
  sim_maximize: 'Button at the top of the simulation drawer: makes the simulation bigger.',
  sim_portrait: 'Button at the top of the simulation drawer: turns the simulation upright.',
};
