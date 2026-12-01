/** Variable declarations (globals and parameters) and the blocks that refer to them. */
import type { DataType } from '@edulab/protocol';
import { DataTypeSchema } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { STANDARD_CATEGORY_COLORS } from '@edulab/blocks';
import { newListState } from './list_item_shadows.js';
import { getFieldString } from './blockly_typing.js';
import { inEventGroup, inGroupOf, mutate } from './blockly_events.js';

/** Toolbox `custom` key of the dynamic Variables category. */
export const VARIABLES_CATEGORY = 'EDU_VARIABLES';

export const GLOBAL_DECLARE = 'robGlobalVariables_declare';
export const LOCAL_DECLARE = 'robLocalVariables_declare';
const LOOP_BLOCKS = ['robControls_for', 'robControls_forEach'];
/** Blocks that refer to a variable by name in their `VAR` field. */
/** Blocks that use a variable by its name in `VAR`. */
export const REFERENCE_BLOCKS = ['variables_get', 'variables_set', 'math_change', 'robText_append'];
/** References removed with their variable; the others stay and get a validation warning. */
const REMOVED_WITH_DECLARATION = ['variables_get', 'variables_set'];

/** Blocks with a + field for adding variables, and what they declare. */
const CONTAINERS: Record<string, { declaration: string; check: string; defaultName: string }> = {
  robControls_start: {
    declaration: GLOBAL_DECLARE,
    check: 'declarationGlobal',
    defaultName: '%{BKY_VARIABLES_DEFAULT_NAME}',
  },
  robProcedures_defnoreturn: {
    declaration: LOCAL_DECLARE,
    check: 'declarationLocal',
    defaultName: 'x',
  },
  robProcedures_defreturn: {
    declaration: LOCAL_DECLARE,
    check: 'declarationLocal',
    defaultName: 'x',
  },
};

const DATA_TYPE_LABEL_KEYS = (type: string) => `VARIABLES_TYPE_${type.toUpperCase()}`;

let dataTypeSource: () => readonly DataType[] = () => DataTypeSchema.options;

let variableFilter: (block: Blockly.Block, name: string) => boolean = () => true;

/** Sets which variables a reference may choose, e.g. those of the type its input expects. */
export function setVariableFilter(filter: (block: Blockly.Block, name: string) => boolean): void {
  variableFilter = filter;
}

/** Sets the data types offered for variables, parameters, and return values (per robot). */
export function setBlocklyDataTypeSource(source: () => readonly DataType[]): void {
  dataTypeSource = source;
}

/** Initial value of a global variable per data type. */
const DEFAULT_VALUES: Record<string, Blockly.serialization.blocks.State> = {
  Number: { type: 'math_number', fields: { NUM: 0 } },
  Boolean: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } },
  String: { type: 'text', fields: { TEXT: '' } },
  Colour: { type: 'robColour_picker' },
  Image: { type: 'mbedImage_image' },
  // A connection only comes from connecting to a robot.
  Connection: { type: 'logic_null' },
  Array_Number: newListState('NUMBER'),
  Array_Boolean: newListState('BOOLEAN'),
  Array_String: newListState('STRING'),
  Array_Colour: newListState('COLOUR'),
  Array_Image: newListState('IMAGE'),
  Array_Connection: newListState('CONNECTION'),
};

const DEFAULT_VALUE_TYPES = new Set(Object.values(DEFAULT_VALUES).map((s) => s.type));

const svgIcon = (path: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24"><path fill="#fff" d="${path}"/></svg>`,
  );

const PLUS_ICON = svgIcon(
  'M18 10h-4v-4c0-1.104-.896-2-2-2s-2 .896-2 2l.071 4h-4.071c-1.104 0-2 .896-2 2s.896 2 2 2l4.071-.071-.071 4.071c0 1.104.896 2 2 2s2-.896 2-2v-4.071l4 .071c1.104 0 2-.896 2-2s-.896-2-2-2z',
);
const MINUS_ICON = svgIcon(
  'M18 10h-12c-1.104 0-2 .896-2 2s.896 2 2 2h12c1.104 0 2-.896 2-2s-.896-2-2-2z',
);

/** Dropdown whose options are generated on every use and which accepts any non-empty value. */
class FieldDynamicDropdown extends Blockly.FieldDropdown {
  override getOptions(): Blockly.MenuOption[] {
    return super.getOptions(false);
  }

  protected override doClassValidation_(newValue?: string): string | null {
    return newValue || null;
  }
}

/** Data type dropdown offering the robot's data types. */
export class FieldDataType extends FieldDynamicDropdown {
  constructor() {
    super(function (this: Blockly.FieldDropdown) {
      const types: string[] = [...dataTypeSource()];
      const value = this.getValue();
      // Keep a type the robot does not offer, so loading never alters a program.
      if (value && !types.includes(value)) types.push(value);
      return types.map((t) => [Blockly.Msg[DATA_TYPE_LABEL_KEYS(t)] || t, t]);
    });
  }
}

const ARRAY_PREFIX = 'Array_';

/** Element type dropdown of list blocks, offering the types of the robot's lists in upper case. */
export class FieldListType extends FieldDynamicDropdown {
  constructor() {
    super(function (this: Blockly.FieldDropdown) {
      const types = dataTypeSource()
        .filter((t) => t.startsWith(ARRAY_PREFIX))
        .map((t) => t.slice(ARRAY_PREFIX.length).toUpperCase());
      const value = this.getValue();
      // Keep a type the robot does not offer, so loading never alters a program.
      if (value && !types.includes(value)) types.push(value);
      return types.map((t) => [Blockly.Msg[DATA_TYPE_LABEL_KEYS(t)] || t, t]);
    });
  }

  static override fromJson(_options: Blockly.FieldDropdownFromJsonConfig): FieldListType {
    return new FieldListType();
  }

  // Legacy programs name the types in mixed case, like `Colour`.
  protected override doClassValidation_(newValue?: string): string | null {
    return newValue ? newValue.toUpperCase() : null;
  }
}

/** Variable dropdown of references, offering the visible variables that fit where it is used. */
// Its value is the variable's name, or '' while no variable is chosen.
class FieldVariableName extends FieldDynamicDropdown {
  constructor() {
    super(function (this: Blockly.FieldDropdown) {
      const block = this.getSourceBlock();
      // Flyout blocks keep the variable they were created for.
      const names =
        block && !block.isInFlyout
          ? visibleNames(block).filter((n) => variableFilter(block, n))
          : [];
      const value = this.getValue();
      // Keep a variable that is not visible here, so loading or moving never alters a program.
      if (value && !names.includes(value)) names.push(value);
      const options: Blockly.MenuOption[] = names.map((n) => [n, n]);
      // An empty entry while no variable is chosen; Blockly needs at least one option.
      if (!value) options.unshift(['', '']);
      return options;
    });
  }

  static override fromJson(): FieldVariableName {
    return new FieldVariableName();
  }

  protected override doClassValidation_(newValue?: string): string | null {
    return newValue ?? null;
  }
}

/** JSON field type of {@link FieldVariableName}. */
const VARIABLE_FIELD_TYPE = 'field_edu_variable';

export function validateName(name: string): string | null {
  const stripped = name.replace(/\s+/g, '');
  return /^[a-zA-Z][a-zA-Z_$0-9]*$/.test(stripped) ? stripped : null;
}

/** Names of all declared variables: globals, parameters, then loop variables. */
export function declaredNames(ws: Blockly.Workspace, exclude?: Blockly.Block): string[] {
  const blocks = ws.getAllBlocks(true).filter((b) => b !== exclude);
  return [
    ...blocks.filter((b) => b.type === GLOBAL_DECLARE),
    ...blocks.filter((b) => b.type === LOCAL_DECLARE),
    ...blocks.filter((b) => LOOP_BLOCKS.includes(b.type)),
  ].map((b) => String(b.getFieldValue('VAR')));
}

/** Names of the variables visible at `block`: globals, its function's parameters, loop variables. */
function visibleNames(block: Blockly.Block): string[] {
  const ws = block.workspace;
  const root = block.getRootBlock();
  // A block outside the program and all functions may be moved anywhere, so offer every variable.
  if (!isInProgramOrFunction(block)) return [...new Set(declaredNames(ws))];
  const declarations = ws.getAllBlocks(true).filter((b) => b.type === GLOBAL_DECLARE);
  if (root.type !== 'robControls_start') {
    for (let p = root.getInputTargetBlock('ST'); p; p = p.getNextBlock()) declarations.push(p);
  }
  for (let p = block.getSurroundParent(); p; p = p.getSurroundParent()) {
    if (LOOP_BLOCKS.includes(p.type)) declarations.push(p);
  }
  return [...new Set(declarations.map((b) => String(b.getFieldValue('VAR'))))];
}

/** Whether `block` is part of the program or of a function definition. */
function isInProgramOrFunction(block: Blockly.Block): boolean {
  const root = block.getRootBlock();
  return root.type === 'robControls_start' || root.type in CONTAINERS;
}

/** Chooses the first visible variable that fits for a reference without one. */
function onReferenceChange(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  // Undo/redo restores the field with its own events.
  if (this.isInFlyout || !e.recordUndo || getFieldString(this, 'VAR') !== '') return;
  // A loose block may still be dropped where the variable is not visible.
  if (!isInProgramOrFunction(this)) return;
  const first = visibleNames(this).find((n) => variableFilter(this, n));
  if (first !== undefined) inGroupOf(e, () => this.setFieldValue(first, 'VAR'));
}

/** `name` with an increasing number suffix, if taken (case-insensitive). */
export function uniqueName(name: string, taken: readonly string[]): string {
  const lowerTaken = new Set(taken.map((n) => n.toLowerCase()));
  while (lowerTaken.has(name.toLowerCase())) {
    const match = name.match(/^(.*?)(\d+)$/);
    name = match ? match[1] + (Number(match[2]) + 1) : `${name}2`;
  }
  return name;
}

/** Letters a counting loop's variable is named with, in this order. */
const LOOP_VARIABLE_LETTERS = 'ijklmnopqrstuvwxyz';

/** The first loop variable name not in `taken` (case-insensitive): `i` to `z`, then `i2`, `i3`, … */
export function unusedLoopVariable(taken: readonly string[]): string {
  const lowerTaken = new Set(taken.map((n) => n.toLowerCase()));
  return [...LOOP_VARIABLE_LETTERS].find((l) => !lowerTaken.has(l)) ?? uniqueName('i2', taken);
}

/** Renames the variable of a counting loop the user adds if another declaration has its name. */
function onCountLoopCreate(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  // Loading a program records no undo and keeps its names.
  if (!(e instanceof Blockly.Events.BlockCreate) || !e.recordUndo || this.isInFlyout) return;
  if (!e.ids?.includes(this.id)) return;
  const taken = declaredNames(this.workspace, this);
  const oldName = getFieldString(this, 'VAR');
  if (!taken.some((n) => n.toLowerCase() === oldName.toLowerCase())) return;
  const newName = unusedLoopVariable(taken);
  inGroupOf(e, () => {
    this.setFieldValue(newName, 'VAR');
    // A pasted loop keeps using its own variable inside.
    for (const ref of this.getDescendants(false)) {
      if (REFERENCE_BLOCKS.includes(ref.type) && ref.getFieldValue('VAR') === oldName) {
        ref.setFieldValue(newName, 'VAR');
      }
    }
  });
}

const findLegalName = (ws: Blockly.Workspace, name: string, exclude?: Blockly.Block) =>
  uniqueName(name, declaredNames(ws, exclude));

const referencesTo = (ws: Blockly.Workspace, name: string) =>
  ws
    .getAllBlocks(false)
    .filter((b) => REFERENCE_BLOCKS.includes(b.type) && b.getFieldValue('VAR') === name);

function setDeclarationInput(container: Blockly.Block, enabled: boolean): void {
  if (enabled === Boolean(container.getInput('ST'))) return;
  if (!enabled) {
    container.removeInput('ST');
    return;
  }
  const input = container.appendStatementInput('ST').setCheck(CONTAINERS[container.type].check);
  if (container.getInput('STACK')) {
    input.appendField(Blockly.Msg['PROCEDURES_BEFORE_PARAMS'] || 'with:');
    container.moveInputBefore('ST', 'STACK');
  }
}

/** Appends a new declaration to the `ST` input of a start block or function definition. */
export function addDeclaration(container: Blockly.Block): Blockly.Block {
  const { declaration, defaultName } = CONTAINERS[container.type];
  const ws = container.workspace;
  const type = dataTypeSource()[0];
  return inEventGroup(() => {
    mutate(container, () => setDeclarationInput(container, true));
    const state: Blockly.serialization.blocks.State = {
      type: declaration,
      fields: {
        VAR: findLegalName(ws, Blockly.utils.parsing.replaceMessageReferences(defaultName)),
        TYPE: type,
      },
    };
    const value = DEFAULT_VALUES[type];
    if (declaration === GLOBAL_DECLARE && value) {
      state.inputs = { VALUE: { block: value } };
    }
    const block = Blockly.serialization.blocks.append(state, ws, { recordUndo: true });
    let connection = container.getInput('ST')?.connection ?? null;
    for (let last = connection?.targetBlock(); last; last = last.getNextBlock()) {
      connection = last.nextConnection;
    }
    if (connection && block.previousConnection) connection.connect(block.previousConnection);
    return block;
  });
}

/** Removes a declaration with the getters and setters of its variable. */
export function removeDeclaration(block: Blockly.Block): void {
  const container = block.getSurroundParent();
  const ws = block.workspace;
  inEventGroup(() => {
    block.unplug(true);
    for (const ref of referencesTo(ws, getFieldString(block, 'VAR'))) {
      if (REMOVED_WITH_DECLARATION.includes(ref.type)) ref.dispose(true);
    }
    block.dispose(false);
    if (container && !container.getInputTargetBlock('ST')) {
      mutate(container, () => setDeclarationInput(container, false));
    }
  });
}

/** Makes a renamed variable unique and renames its references. */
function renameDeclaration(block: Blockly.Block, oldName: string, newName: string): void {
  const ws = block.workspace;
  // Follow-up of a name made unique below: the references to `oldName` belong to another variable.
  if (declaredNames(ws, block).some((n) => n.toLowerCase() === oldName.toLowerCase())) return;
  const legalName = findLegalName(ws, newName, block);
  if (legalName !== newName) block.setFieldValue(legalName, 'VAR');
  for (const ref of referencesTo(ws, oldName)) ref.setFieldValue(legalName, 'VAR');
}

/** Replaces the initial value of a global variable by a default of its new type. */
function changeGlobalType(block: Blockly.Block): void {
  const connection = block.getInput('VALUE')?.connection;
  if (!connection) return;
  const value = connection.targetBlock();
  // A default value is replaced while nothing is plugged into it; shadows don't count.
  const untouched = value?.getChildren(false).every((child) => child.isShadow());
  if (value && DEFAULT_VALUE_TYPES.has(value.type) && untouched) {
    value.dispose(false);
  }
  const defaultValue = DEFAULT_VALUES[getFieldString(block, 'TYPE')];
  if (!connection.targetBlock() && defaultValue) {
    const newValue = Blockly.serialization.blocks.append(defaultValue, block.workspace);
    if (newValue.outputConnection) connection.connect(newValue.outputConnection);
  }
}

function onDeclarationChange(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  if (e.type !== Blockly.Events.BLOCK_CHANGE || this.isInFlyout) return;
  const change = e as Blockly.Events.BlockChange;
  // Undo/redo restores the references with their own events.
  if (change.blockId !== this.id || change.element !== 'field' || !change.recordUndo) return;

  inGroupOf(change, () => {
    if (change.name === 'VAR') {
      renameDeclaration(this, String(change.oldValue), String(change.newValue));
    } else if (change.name === 'TYPE' && this.type === GLOBAL_DECLARE) {
      changeGlobalType(this);
    }
  });
}

/** Plays a connect/disconnect sound. */
function playConnectionSound(block: Blockly.Block, sound: 'click' | 'disconnect'): void {
  if (block.workspace instanceof Blockly.WorkspaceSvg) {
    block.workspace.getAudioManager().play(sound);
  }
}

/** Clickable icon with a text as its alternative text and its tooltip. */
class IconButton extends Blockly.FieldImage {
  constructor(icon: string, text: string, onClick: (block: Blockly.Block) => void) {
    super(icon, 16, 16, text, (field) => {
      const block = field.getSourceBlock();
      if (block) onClick(block);
    });
  }

  override initView(): void {
    super.initView();
    const title = document.createElementNS(Blockly.utils.dom.SVG_NS, 'title');
    title.textContent = this.getText();
    this.getSvgRoot()?.appendChild(title);
  }
}

/** A + or − button that runs `onClick` with its block. */
export function iconButton(
  kind: 'plus' | 'minus',
  text: string,
  onClick: (block: Blockly.Block) => void,
): Blockly.FieldImage {
  return new IconButton(kind === 'plus' ? PLUS_ICON : MINUS_ICON, text, (block) => {
    playConnectionSound(block, kind === 'plus' ? 'click' : 'disconnect');
    onClick(block);
  });
}

/** + field of the start block and function definitions. */
export const plusField = () =>
  new IconButton(PLUS_ICON, Blockly.Msg['VARIABLES_ADD'] || '+', (container) => {
    addDeclaration(container);
    playConnectionSound(container, 'click');
  });

const minusField = () =>
  new IconButton(MINUS_ICON, Blockly.Msg['VARIABLES_REMOVE'] || '-', (block) => {
    playConnectionSound(block, 'disconnect');
    removeDeclaration(block);
  });

/** `extraState` of blocks with a + field: whether the `ST` input exists. */
export const containerExtraState = {
  saveExtraState(this: Blockly.Block) {
    return this.getInput('ST') ? { declare: true } : null;
  },
  loadExtraState(this: Blockly.Block, state: { declare?: boolean | string }) {
    // Imported legacy XML stores the mutation attribute as a string.
    setDeclarationInput(this, state.declare === true || state.declare === 'true');
  },
};

function initDeclaration(block: Blockly.Block, local: boolean): Blockly.Input {
  const check = local ? 'declarationLocal' : 'declarationGlobal';
  const input = (local ? block.appendDummyInput() : block.appendValueInput('VALUE'))
    .appendField(minusField())
    .appendField(Blockly.Msg['VARIABLES_TITLE'] || 'variable')
    .appendField(new Blockly.FieldTextInput(local ? 'x' : 'item', validateName), 'VAR')
    .appendField(':')
    .appendField(new FieldDataType() as Blockly.Field, 'TYPE');
  block.setPreviousStatement(true, check);
  block.setNextStatement(true, check);
  block.setColour(local ? STANDARD_CATEGORY_COLORS.FUNCTIONS : STANDARD_CATEGORY_COLORS.CONTROL);
  // Declarations are only added and removed with the +/− fields.
  block.setMovable(false);
  block.setDeletable(false);
  return input;
}

const DECLARATION_CHECKS = ['declarationGlobal', 'declarationLocal'];

/** Connects variable declarations only to declaration connections. */
export class DeclarationConnectionChecker extends Blockly.ConnectionChecker {
  override doTypeChecks(a: Blockly.Connection, b: Blockly.Connection): boolean {
    const isDeclaration = (c: Blockly.Connection) =>
      c.getCheck()?.some((check) => DECLARATION_CHECKS.includes(check)) ?? false;
    return isDeclaration(a) === isDeclaration(b) && super.doTypeChecks(a, b);
  }
}

let declarationGesturesRedirected = false;

/** Redirects gestures on a variable declaration to its start block or function definition. */
function redirectDeclarationGestures(): void {
  if (declarationGesturesRedirected) return;
  declarationGesturesRedirected = true;
  const proto = Blockly.Gesture.prototype;
  const setStartBlock: (this: Blockly.Gesture, block: Blockly.BlockSvg) => void =
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with `this` below.
    proto.setStartBlock;
  proto.setStartBlock = function (this: Blockly.Gesture, block: Blockly.BlockSvg) {
    const isDeclaration = block.type === GLOBAL_DECLARE || block.type === LOCAL_DECLARE;
    setStartBlock.call(this, (isDeclaration && block.getSurroundParent()) || block);
  };
}

/** Registers the start block, declarations, and variable references. */
export function registerVariableBlocks(): void {
  // Replaces the default checker of all workspaces.
  Blockly.registry.register(
    Blockly.registry.Type.CONNECTION_CHECKER,
    Blockly.registry.DEFAULT,
    DeclarationConnectionChecker,
    true,
  );
  redirectDeclarationGestures();
  if (!Blockly.Extensions.isRegistered('edu_unique_loop_variable')) {
    Blockly.Extensions.register('edu_unique_loop_variable', function (this: Blockly.Block) {
      this.setOnChange(onCountLoopCreate);
    });
  }
  Blockly.Blocks['robControls_start'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput()
        .appendField(plusField())
        .appendField(Blockly.Msg['START_PROGRAM'] || 'start');
      this.setNextStatement(true);
      this.setColour(STANDARD_CATEGORY_COLORS.CONTROL);
      this.setDeletable(false);
    },
    ...containerExtraState,
  };

  Blockly.Blocks[GLOBAL_DECLARE] = {
    init(this: Blockly.Block) {
      initDeclaration(this, false).appendField('←');
    },
    onchange: onDeclarationChange,
  };

  Blockly.Blocks[LOCAL_DECLARE] = {
    init(this: Blockly.Block) {
      initDeclaration(this, true);
    },
    onchange: onDeclarationChange,
  };

  Blockly.registry.register(
    Blockly.registry.Type.FIELD,
    VARIABLE_FIELD_TYPE,
    FieldVariableName,
    true,
  );

  // Replace Blockly's built-in variable blocks, which refer to variables by ID. Ours refer to them
  // by name, which is unique across the workspace.
  Blockly.Blocks['variables_get'] = {
    init(this: Blockly.Block) {
      this.appendDummyInput().appendField(new FieldVariableName() as Blockly.Field, 'VAR');
      this.setOutput(true);
      this.setColour(STANDARD_CATEGORY_COLORS.VARIABLES);
    },
    onchange: onReferenceChange,
  };

  Blockly.Blocks['variables_set'] = {
    init(this: Blockly.Block) {
      this.jsonInit({
        message0: '%{BKY_VARIABLES_SET}',
        args0: [
          { type: VARIABLE_FIELD_TYPE, name: 'VAR' },
          { type: 'input_value', name: 'VALUE' },
        ],
        previousStatement: null,
        nextStatement: null,
        colour: STANDARD_CATEGORY_COLORS.VARIABLES,
      });
    },
    onchange: onReferenceChange,
  };

  // Replaces Blockly's block, whose variable field holds an ID.
  Blockly.Blocks['math_change'] = {
    init(this: Blockly.Block) {
      this.jsonInit({
        message0: '%{BKY_MATH_CHANGE_TITLE}',
        args0: [
          { type: VARIABLE_FIELD_TYPE, name: 'VAR' },
          { type: 'input_value', name: 'DELTA', check: 'Number' },
        ],
        inputsInline: true,
        previousStatement: null,
        nextStatement: null,
        colour: STANDARD_CATEGORY_COLORS.MATH,
      });
      this.setTooltip(() =>
        (Blockly.Msg['MATH_CHANGE_TOOLTIP'] ?? '').replace('%1', getFieldString(this, 'VAR')),
      );
    },
    onchange: onReferenceChange,
  };

  Blockly.Blocks['robText_append'] = {
    init(this: Blockly.Block) {
      this.jsonInit({
        message0: '%{BKY_TEXT_APPEND_TITLE}',
        args0: [
          { type: VARIABLE_FIELD_TYPE, name: 'VAR' },
          { type: 'input_value', name: 'TEXT' },
        ],
        previousStatement: null,
        nextStatement: null,
        colour: STANDARD_CATEGORY_COLORS.TEXT,
      });
    },
    onchange: onReferenceChange,
  };
}

/** Contents of the dynamic Variables category: a setter and a getter per declared variable. */
export function variablesFlyout(ws: Blockly.Workspace): Blockly.utils.toolbox.FlyoutItemInfoArray {
  const names = [...new Set(declaredNames(ws))];
  if (names.length === 0) {
    return [{ kind: 'label', text: Blockly.Msg['VARIABLES_FLYOUT_EMPTY'] || 'No variables' }];
  }
  return names.flatMap(
    (name): Blockly.utils.toolbox.FlyoutItemInfoArray => [
      { kind: 'block', type: 'variables_set', fields: { VAR: name }, gap: 8 },
      { kind: 'block', type: 'variables_get', fields: { VAR: name }, gap: 24 },
    ],
  );
}
