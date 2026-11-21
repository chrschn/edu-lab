/** A NEPO block in Blockly's JSON format. */
export interface NepoBlockJson {
  type: string;
  message0: string;
  args0?: unknown[];
  previousStatement?: null;
  nextStatement?: null;
  output?: string | null;
  colour: string;
  inputsInline?: boolean;
  tooltip?: string;
  extensions?: string[];
  mutator?: string;
}
