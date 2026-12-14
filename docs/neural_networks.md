# Neural Networks (xNN)

The xNN extension gives a program a small feed-forward neural network. Children shape it in the
xNN tab (layers, neurons, weights, biases, activation) and use it with seven blocks in the
"Neural Network" toolbox category: set inputs from sensors, make a step, read the outputs and
drive motors with them. The network runs in the simulator and in the code generated for robots.

| Where                                      | What                                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `packages/protocol/src/neural_network.ts`  | `NeuralNetworkSchema`, `NnActivationSchema`, the size limits                               |
| `packages/core_ast/src/neural_network/`    | the engine: model, forward pass, edits, activations, number notation, names, block renames |
| `packages/blocks/src/nn_blocks.ts`         | the seven blocks, with `field_neuron` fields                                               |
| `packages/core_ast/src/visitors/codegens/` | `neural_network.ts` (when to emit, units and sums) and the Python and C++ visitors         |
| `packages/simulator/src/vm/interpreter.ts` | the network in the stack machine                                                           |
| `apps/web/src/extensions/neural_network/`  | the xNN tab: toolbar, network view, value and name editor                                  |
| `apps/web/src/blockly/neuron_fields.ts`    | the neuron dropdown of the blocks                                                          |
| `apps/web/src/store/program_slice.ts`      | `neuralNetwork`, `setNeuralNetwork`, `renameNeuron`                                        |

## The network

A `NeuralNetwork` (`packages/protocol/src/neural_network.ts`) has:

- `inputs`, `hiddenNeurons` (one list per hidden layer) and `outputs`: the neuron names, layer by
  layer. Names start with a letter, contain letters, digits and `_`, and are unique in the network
  (`nn_names.ts`). At most 6 hidden layers and 9 neurons per layer.
- `weights[layer][from][to]`: one matrix per connection between two neighbouring layers, so one
  fewer than there are layers.
- `biases[layer][neuron]`: one list per layer after the inputs; inputs have no bias.
- `activation`: `linear`, `relu`, `tanh`, `sigmoid` or `bool` (0 below 1, else 1), the same for
  every neuron after the inputs.
- `learningRate`, for training, and `precision`, the decimals the tab shows (default 2).

A step computes each layer from the one before: a neuron's value is the activation of its bias plus
the weighted sum of the previous layer's values (`forward` in `nn_model.ts`). Inputs keep the
values the program set.

The edits in `nn_model.ts` (resize a layer, add or remove a hidden layer, rename a neuron, random
values) keep weights and biases with the neurons they belong to, by name. A new hidden layer gets
two neurons named `h<layer>n<index>`; new inputs and outputs are named `i<n>` and `o<n>`. A new
program's network is `i1 → o1` with weight 1, so the blocks' default neuron names work at once.

Weights and biases typed into the tab accept the legacy notation (`parseNnNumber` in
`nn_number.ts`): a decimal comma or point, a fraction `a/b`, and `*x`, `/x` or `:x` for x and 1/x.
The model stores plain numbers.

## Storage and import

The network is the program's top-level `neuralNetwork` field, next to `configuration`, in share
links, cloud programs and their versions (`SharedProgramSchema`). The canonical program form
(`program_canonical.ts`) keeps it only if the robot has `nn` built in or the program's extensions
include it.

The legacy lab kept the network as JSON in the start block's `<data>`. The legacy XML migrator
(`legacy_xml_migrator.ts`) converts it: it drops the trailing empty weight layer and the inputs'
unused biases, parses the number notation, keeps renamed hidden neurons (or names them
`h<layer>n<index>`), and maps the activation. As the legacy lab did on load, a migrated program gets
the `nn` extension if its robot offers it and the program uses NN blocks or a network that differs
from the legacy default (`n1 → n2`, weight 1).

## Blocks and validation

The blocks name neurons in `field_neuron` fields with a role: `input` (set input neuron), `output`
(get output neuron), `bias` (hidden and output neurons) and `any` (the two ends of a weight). In the
web app the field is a dropdown of the network's neurons with that role. A name the network no
longer has stays in the block and in the list, and validation flags it (rule 1: blocks are never
changed or removed by a configuration change). Renaming a neuron in the tab renames it in every
block (`withNeuronRenamedInBlocks`).

The validator reports, with the block's ID: an input or output neuron the network doesn't have, a
bias on an input, and a weight between neurons that aren't in neighbouring layers. Invalid or
duplicate names in the network itself are reported without a block, and only if the program uses NN
blocks; the run error names them in the banner.

## Simulation and code

Codegen and the simulator get the network only if the program uses NN blocks and the network has at
least one input and one output (`runnableNeuralNetwork`), so other programs get no NN code.

- **Simulator**: the stack machine program starts with one `NEURAL_NETWORK` instruction carrying
  the whole network. The interpreter keeps it with the neuron values; the step block runs
  `forward`, and the weight and bias blocks read and change the interpreter's copy. The simulation
  values panel lists every neuron.
- **Python, C++**: one global per neuron, bias (`____b_<neuron>`) and weight
  (`____w_<from>_<to>`), and a `____nnStep()` function that computes the layers in order. The
  blocks read and write these globals.

The generated code matches the legacy lab's, checked against its cross-compiler tests
(`packages/core_ast/src/__tests__/legacy_xnn.test.ts`).

## The xNN tab

The tab (`nn_tab.tsx`) has a toolbar with the number of hidden layers, the activation, the decimals
shown and random weights and biases within a range, and below it the network view (`nn_graph.tsx`).
The view draws the layers as columns. Each layer has buttons to add or remove a neuron. A
connection's colour shows the sign of its weight and its width its size; pointing at a neuron or
connection highlights its connections and shows their weights. Clicking a neuron renames it, and
clicking a connection or a bias edits its value (`nn_edit_popover.tsx`). A value changes the
network as it's typed, so the view follows it. The − and + buttons (or the arrow keys) step it by 1
in the notation typed (`/2` → `/3`, `1/3` → `4/3`; `steppedNnText`). ✓ (or Enter, or clicking
elsewhere) keeps it and ✗ (or Escape) restores the value from before. A name changes only on ✓,
since it renames blocks too. The activation list holds the robot's `nnActivations` from its manifest (all five if
unset) and the network's current one.

The tab has three modes, Define, Explore and Learn (`nnTabMode` in `store/neural_network_slice.ts`).

### Explore

Explore shows how the network computes test data, without running a program
(`nn_explore.ts`, `nn_explore_panel.tsx`):

- **Test data**: a table with one column per input neuron and one row per test. Cells take the
  same notation as weights; empty cells are 0. Rows load from and save to CSV (`nn_data.ts` in
  `core_ast`): columns separated by semicolons or tabs, as the decimal comma rules out commas, with
  an optional first row of neuron names. A file with another number of columns or with text in its
  cells is refused.
- **Stepping**: "Whole network", "Next layer" and "Next neuron" reveal the values of the current
  row in layer order; once all neurons show their value, the next step starts the next row, and
  after the last row the first. "Reset" hides the values and goes back to the first row.
- **Display**: computed neurons show their value above them, the next neuron is dashed, the
  connections into the neuron computed last are highlighted, and the status line shows its
  computation, e.g. `h1 = relu(1 + 2 × i1 − i2)`.
- Values are computed from the current network on every render, so editing a weight or a cell while
  exploring updates them at once.
- "Run in the simulation" opens the simulation and starts the program.

The test data and the stepping position live in the store, so they survive switching tabs, but they
aren't saved with the program.

### Learn

Learn trains the network on rows of inputs and wanted outputs (`nn_training.ts` in `core_ast`;
`nn_learn.ts`, `nn_learn_panel.tsx` and `nn_trainer.ts` in the web app):

- **Training data**: the same table as Explore, with a column per input neuron followed by one per
  output neuron for its wanted value. CSV files need all of these columns.
- **Training**: gradient descent with backpropagation on the loss ½ (output − wanted)², summed
  over the outputs and rows. "One epoch" averages the gradients over all rows and moves every
  weight and bias against them, times the network's learning rate; "One row" does the same with the
  next row alone, and a pass over all rows counts as an epoch. "Train" runs 100, 1,000 or 10,000
  epochs, about 12 ms of them per animation frame, until done or paused. Training with `bool` uses
  the derivative of `linear`, since a step has none.
- **Network**: single steps change the program's network at once. While "Train" runs, the trained
  network is shown from the store's training state and becomes the program's when the run stops
  (also when leaving Learn), so code generation doesn't run every frame.
- **Reset** restores the network from before the first training step (keeping the current learning
  rate) and clears the charts; a network whose neurons changed since then keeps its values.
- **Charts** (`nn_line_chart.tsx`): the loss per epoch, and the course of a weight or bias that is
  clicked in the network view (Learn selects instead of editing). At most 400 snapshots are kept;
  past that, every second older one is dropped, so the charts span all epochs. Each chart labels its
  latest value, and a crosshair (pointer or arrow keys) reads out the nearest epoch.

Like the test data, the training data and the charts aren't saved with the program.

## Platforms

A robot offers xNN with `nn` in its manifest's `supportedExtensions` (the "+ xNN" tab button) or
`builtinExtensions` (always on, like the simulation-only xNN robot of the EV3 family, see
[robot_platforms.md](robot_platforms.md#xnn)). Every robot has it;
[robot_platforms.md](robot_platforms.md) lists the restrictions.

Two manifest fields restrict the network, and validation enforces them for programs that use NN
blocks (the tab's lists follow them too):

- `nnActivations`: the activations the robot can compute; all five if unset. Otherwise the
  activation list keeps the network's current one, so that an imported network stays editable, and
  validation reports it (`NN_UNSUPPORTED_ACTIVATION`).
- `nnIntegersOnly`: weights and biases must be whole numbers (`NN_NOT_INTEGER`), and "Random
  weights and biases" draws whole numbers. The Edison, which has no decimals, sets it and offers
  `linear` only.

Unlike the legacy lab, EDU Lab also offers xNN on the Calliope mini V3, Bot'n Roll, Rob3rta, Bob3
and the Festo boards. Each weight and bias is a variable in RAM, so on the small AVR boards the
network's size is limited by the compiler's size check, not by the tab: Bob3 (8 KB flash, 1 KB RAM)
fits networks of about 3-4-2, Rob3rta (32 KB, 2 KB) about 9 inputs, three hidden layers of 9 and
9 outputs. A larger network fails to compile with `TOO_LARGE`.

## The chat buddy

Eddi's prompt (`apps/api/src/chat/prompt_builder.ts`) spends tokens on xNN only while the extension
is active (built in or added):

- **Active**: a section on how a network computes, the usual program pattern (inputs from sensors,
  a step, outputs to motors), and the tab's three modes with their buttons, named by the UI's labels
  in the lab's language. The web sends the program's network with each chat request only then
  (`ChatRequestSchema.neuralNetwork`), and the prompt shows it in a `<neural_network>` data tag:
  the neuron names per layer, the activation and learning rate, and for up to 60 connections every
  weight and bias. Names that break the naming rules are quoted and cut, like configuration names.
- **Available** (the robot supports `nn` but the user hasn't added it): one sentence telling Eddi to
  point to the "+ xNN" button.
- **Not offered**: one sentence naming the visible robots that have xNN, to choose with the robot
  selector.

The NN blocks appear in Eddi's block list only while `nn` is active, through the toolbox filter. The
`nn-` cases of `eval_cases.ts` check the three states; run them with
`pnpm --filter @edulab/api run chat:eval --cases nn-` (see [chat_debug.md](chat_debug.md)).
