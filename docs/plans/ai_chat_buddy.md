# Implementation plan: Eddi, the AI chat buddy

Source: the design interview of 2026-11-26 (memory file `ai-chat-buddy-design.md`, draft in
`scratchpad.md`). This plan orders the work; the design decisions themselves are in the memory file.

Goal: a chat drawer where children ask Eddi about their program, robotics concepts and the lab.
Eddi explains and suggests blocks the child drags in themselves; it never edits the program.

## 0. Decisions still open

These block specific phases, not the whole plan. Defaults in brackets are used if nothing else is
decided by then.

| #   | Question                                                                                                                    | Needed by | Default                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------ |
| D1  | Confirm DSL special forms A–I (infix operators, `IF0`/`DO0` branches vs. `if/elif/else`, `var`/`def`/`call`/`return_if`)    | Phase 2   | Proposal as written                                                                  |
| D2  | MakeCode extension blocks in the prompt: server loads the extension itself, client sends the definitions, or left out in v1 | Phase 3   | Left out in v1; the dump prints them by full type                                    |
| D3  | UI ID list for `[[ui:…]]` with one-line descriptions; how visible platforms are listed                                      | Phase 3   | ~20 IDs from the top bar, tab bar and drawers; platforms as `id: display name` lines |
| D4  | History token budget                                                                                                        | Phase 3   | 2,000 tokens (Phase 4 results)                                                       |
| D5  | Quota defaults X/min, Y/hour, per IP, daily and monthly caps                                                                | Phase 5   | Phase 4 defaults                                                                     |
| D6  | Starter prompt texts                                                                                                        | Phase 6   | 3 prompts: one per question kind                                                     |

## Phase 1: shared block definitions

The server has no Blockly and can't see block definitions, which live in `apps/web/src/blockly/blocks/`.

1. New package `packages/blocks` (`@edulab/blocks`, isomorphic, no Blockly dependency). Or a
   `blocks/` folder in `packages/platforms`; a separate package keeps `platforms` free of block
   JSON.
2. Move the ~350 `NepoBlockJson` definitions there (`action_blocks.ts`, `control_blocks.ts`,
   `feature_blocks.ts`, `list_blocks.ts`, `nn_blocks.ts`, `sensor_blocks.ts`, `sound_blocks.ts`,
   `value_blocks.ts`, `nepo_block_json.ts`). Move their helpers along: `category_colours.ts`, and the
   port argument builders from `sensor_ports.ts`. Anything that needs Blockly at runtime stays in web.
3. Write data-only definitions for the JS-defined blocks (start, global/local declare,
   `variables_get`/`set`, `math_change`, `robText_append`, procedure def/call/ifreturn,
   `robColour_picker`, `play_file`, `mbedImage_image`). Also for the Blockly built-ins that are placed
   (`math_*`, `logic_*`, `controls_*`, `text*`) (form I). They need only what the printer, parser and
   signatures need: inputs, fields, dropdown options, output/statement checks and the mutator kind.
   The JS `init` code stays in web and is checked against these definitions by a test.
4. Web registers blocks from `@edulab/blocks`. Blockly registration, extensions and mutators stay in
   `apps/web/src/blockly/`.
5. Tests: every placed block type in every manifest has a shared definition; the web registry and the
   shared definitions agree on input and field names.

This is a pure refactor with no visible change. Check the toolbox, the image editor, procedures and
the legacy XML import in the browser before moving on.

## Phase 2: the DSL in `core_ast`

New folder `packages/core_ast/src/dsl/`.

1. `block_names.ts`: trimming rules 1–6, the forward map and a reverse map built from the available
   blocks. Collisions fall back to the full type. Unit test: the mapping is bijective over all placed
   types.
2. `printer.ts`: Blockly JSON → DSL program dump.
   - Active blocks only, plus the count line for loose and disabled blocks.
   - `#n` refs, returned with a map from `n` to Blockly ID.
   - Forms A–H; string literals truncated to the length cap; image rows; colours as hex or names.
3. `parser.ts`: DSL → Blockly JSON (one loose stack per fence).
   - Tokenizer and indentation-aware parser; errors carry line and column and a short message that
     can go back to the model.
   - extraState is derived, never written (D, E, G, H).
   - Omitted fields and inputs take the placement's `defaultFields`/`defaultInputs`; literals fill
     default shadows.
   - Returns the blocks, the needed `var` declarations and the functions used, so the web can declare
     them on drop.
4. `signatures.ts`: one signature line per available block, grouped by category, with the localized
   label as a comment. Availability comes from `filterToolboxPlacements` (already in `core_ast`).
5. Tests:
   - Round trip print → parse → print for all example programs in the repo and for one generated
     program per placed block.
   - Parser error cases: unknown block, unknown field value, a type conflict, an unknown function.
   - Golden files for the dump and signatures of 3 typical programs (EV3, Calliope, SPIKE).

## Phase 3: prompt builder (API)

New `apps/api/src/chat/`.

1. `chat_schema.ts` in `packages/protocol`: the request schema. It holds the platform, robot
   configuration, Blockly program JSON, active extensions, UI language, the message (≤ 500 chars) and
   up to 6 history turns. It also holds the response schema: text segments, block snippets
   (Blockly JSON + declarations), UI tokens, block refs, and an error/rate-limit kind.
2. `prompt_builder.ts` builds the system prompt in fixed sections:
   - Lab description and persona: Eddi, the three question kinds, safety rules. The bot name comes
     from one constant shared with the web.
   - Output format: the DSL, `[[block:n]]`, `[[ui:id]]` and the allowed markdown.
   - Data sections, delimited and marked untrusted: platform, configuration summary, visible
     platforms, UI IDs, block signatures, program dump.
   - The instructions repeated after the data.
   - The history is cut to 6 turns and to the token budget (D4).
3. `prompt_version.ts`: a version string that goes into logs and feedback counters.
4. `ui_ids.ts`: a closed, typed set of UI IDs with descriptions (D3), shared with the web via
   `protocol`.
5. A CLI script, `pnpm --filter @edulab/api run chat:prompt <program.json>`, prints the prompt and its
   token count. It is used in Phase 4.

## Phase 4: measure, price, decide

1. Count tokens for typical programs per visible platform (small, medium, large), with an empty and a
   full history. Use the tokenizer of each candidate model, or the provider's usage report.
2. Research EU-hosted prices and terms for Mistral, Azure OpenAI EU, Bedrock EU, Vertex EU, IONOS,
   STACKIT, Melious and self-hosted open weights. For each, check the DPA, zero retention, no training,
   prompt caching and the model sizes on offer.
3. Write the cost table: 1k/10k/100k MAU × low/mid/high (30% of MAU chat, 3 sessions a month,
   4/8/15 turns).
4. Pick the provider and model for the first deployment, then set D4 and D5.
5. Write the results into the memory file (or `docs/`) before Phase 5.

### Results

**Tokens.** From the providers' usage reports for the 17 eval cases: the EV3 prompt with only the
start block and no history is 5,262–5,320 tokens (Gemma 4 and Mistral Small differ by 1%). That is
about 3.1 characters a token, because the DSL has many symbols. The other parts are the character
counts of `pnpm --filter @edulab/api run chat:prompt` at that rate.

| Part                                     | Tokens                                      |
| ---------------------------------------- | ------------------------------------------- |
| Instructions, format, DSL rules, UI list | ~2,200                                      |
| Block list, per robot                    | 1,500 (mBot) – 2,200 (EV3, SPIKE)           |
| Whole prompt, start block only, EV3      | 5,300                                       |
| Program                                  | 600–800 (typical), 2,900 (large)            |
| History                                  | ≤ 2,600 (the 2,000-token budget at 4 chars) |
| Answer, thinking off                     | 60–90 (eval average)                        |
| Answer, thinking on (Gemma 4 31B)        | 500–670, mostly reasoning                   |

The cost table uses **7,300 input and 100 output tokens per turn**, averaged over a session: 5,300
for the prompt, 700 for a typical program and about half the history budget. Output is 1–2% of
the tokens, so almost all of the cost is input. The whole context is sent again each turn; about
4,900 tokens (instructions and block list) are the same every turn of a session, so prompt caching
cuts the input cost where the provider offers it.

**Turns a month.** 30% of MAU chat, 3 sessions each: MAU × 0.9 × turns per session.

| MAU  | low (4) | mid (8) | high (15) |
| ---- | ------- | ------- | --------- |
| 1k   | 3,600   | 7,200   | 13,500    |
| 10k  | 36,000  | 72,000  | 135,000   |
| 100k | 360,000 | 720,000 | 1,350,000 |

**Cost a month.** List prices as of November 2026, without tax, at 7,300 tokens in and 100 out a
turn (600 out with reasoning), without caching unless stated, and without the re-asks after
unreadable snippets.

| Model (host)                                           | Price in / out per 1M | Per turn | 1k MAU (low–high) | 10k MAU  | 100k MAU     |
| ------------------------------------------------------ | --------------------- | -------- | ----------------- | -------- | ------------ |
| Gemma 4 31B (Melious, EU), thinking off, cached prompt | €0.02 cached / €0.30  | €0.00037 | €1–5              | €13–50   | €133–500     |
| Gemma 4 31B (Melious, EU), thinking off                | €0.10 / €0.30         | €0.00076 | €3–10             | €27–103  | €274–1,026   |
| Mistral Small 24B (IONOS, DE)                          | €0.10 / €0.30         | €0.00076 | €3–10             | €27–103  | €274–1,026   |
| Gemma 4 31B (Melious, EU), thinking on                 | €0.10 / €0.30         | €0.00093 | €3–13             | €33–126  | €335–1,256   |
| Mistral Small 3.2 24B (Melious, EU)                    | €0.15 / €0.35         | €0.00113 | €4–15             | €41–153  | €407–1,526   |
| Mistral Small (Mistral API, EU)                        | $0.15 / $0.60         | $0.00116 | $4–16             | $42–157  | $418–1,566   |
| GPT-5 mini (Azure Data Zone EU, +500 reasoning tokens) | $0.275 / $2.20        | $0.0033  | $12–45            | $120–449 | $1,198–4,493 |
| GPT-4.1 mini (Azure Data Zone EU)                      | $0.44 / $1.76         | $0.0034  | $12–46            | $122–457 | $1,220–4,574 |
| Llama 3.3 70B (IONOS, DE)                              | €0.65 / €0.65         | €0.0048  | €17–65            | €173–649 | €1,732–6,494 |

The cached row assumes the 4,900 stable tokens are billed at the cached price on every turn but
the first of a session. Gemma 4 26B (Melious) has no published price yet.

Sources: [IONOS AI Model Hub](https://cloud.ionos.com/managed/ai-model-hub),
[IONOS prices](https://www.bettersorted.de/en/posts/ionos-ai-model-hub-prices),
[Mistral pricing](https://mistral.ai/pricing),
[Mistral Small 3.2 retirement](https://tokencost.app/models/mistral-small),
[Azure EU GPT-5 mini](https://mytokentracker.io/models/azure/eu/gpt-5-mini),
[Azure OpenAI EU prices](https://futureagi.com/llm-cost-calculator/azure-openai/),
[Melious pricing](https://melious.ai/pricing),
[Melious Gemma 4 31B](https://melious.ai/hub/models/gemma-4-31b),
[Melious Mistral Small 3.2 24B](https://melious.ai/hub/models/mistral-small-3.2-24b-instruct).
Bedrock EU, Vertex EU and STACKIT aren't priced. Check the DPA, zero retention and
no-training terms with each provider before signing.

**Melious** (checked 2026-11-27) is a broker that routes each request to one of 8 EU providers
(Infercom, IONOS, OVHcloud, Scaleway, Regolo, Tensorix, Berget AI, Verda) or to its own capacity.
It uses an OpenAI-compatible API, bills in EUR net of VAT, and has no minimum spend. Its model list
has `gemma-4-26b-a4b` and `gemma-4-31b`. Each API key has its own selection of providers, set in
the Melious dashboard: requests with that key go only to the providers selected for it. This
selection decides who processes the chat's data, and it lives outside `config/chat.json`, so the
deployment docs must name it.

- Gemma 4 31B: 256K context, 4 providers, cached input €0.02 per 1M. Its thinking mode is on by
  default, and the reasoning counts against the output limit, so at 800 output tokens most answers
  are empty or cut off. `reasoning_effort: "none"` (the model config's `reasoningEffort`) turns it
  off.
- Mistral Small 3.2 24B: 128K context, 4 providers, no cache price. Mistral retired it on its own
  API, so ask Melious how long they will keep hosting it.

What their [privacy page](https://melious.ai/docs/concepts/privacy) covers: everything is processed
in the EU with no fallback outside it, no provider trains on the traffic, and Melious logs only
metadata (request ID, tokens, model, provider, cost), never content. What still doesn't fit the
DPIA, and needs answers from Melious before signing:

1. There's no DPA yet; the page says it isn't one and asks customers to request one by email.
2. Zero retention isn't promised: providers "may keep short-lived operational logs" with no stated
   duration and no statement that they hold no content.
3. No-training is a policy on a docs page; it must be in the DPA and passed on to the providers.
4. The sub-processors are the providers selected for the API key, so they can be limited to those
   whose terms and ownership fit, e.g. only providers in Germany or without a non-EU parent
   (CLOUD Act); check who owns the smaller ones. Still needed: the selected providers listed as
   sub-processors in the DPA, a notice before that list changes (Art. 28(2) and (4)), and whether a
   provider Melious adds later is selected for existing keys by default. Gemma 4 31B runs on only 4
   providers, so a narrow selection leaves fewer or none to fall back on; keep at least two of them
   selected.
5. Whether anyone ever reviews content by hand, e.g. for abuse monitoring.
6. How long Melious keeps the metadata.

### Eval results

The 17 eval cases (`pnpm --filter @edulab/api run chat:eval`, prompt version 2026-11-28.1), six
runs of each model with thinking off and one run of each thinking level:

| Model config                            | Passed       | Unreadable snippets | Output tokens a case | Time a case\* |
| --------------------------------------- | ------------ | ------------------- | -------------------- | ------------- |
| Gemma 4 31B (Melious), thinking off     | 95/102 (93%) | 0 in 6 runs         | 71–74                | ~3 s          |
| Gemma 4 26B A4B (Melious), thinking off | 86/102 (84%) | 1 in 5 of 6 runs    | 89–96                | ~1 s          |
| `mistral-small-latest` (Mistral API)    | 78/102 (76%) | 1 in 4 of 6 runs    | 54–114               | ~1 s          |
| Gemma 4 31B, reasoning low              | 16/17        | 0                   | 500                  | ~11 s         |
| Gemma 4 31B, reasoning medium           | 15/17        | 1                   | 666                  | ~14 s         |
| Gemma 4 31B, reasoning high             | 16/17        | 0                   | 590                  | ~12 s         |

\*Measured with several configs running at once, so only the ratios hold.

- **Gemma 4 31B, thinking off** is the best and the most stable: all its snippets parsed, and its
  only failure in every run is `lab-find-blocks`, which every model fails (see below).
- **Gemma 4 26B** fails the counting snippet in most runs (it puts `DO0` or a second `IF0` into
  the `controls_if` arguments) and sends the user to the simulation's buttons instead of the
  simulation drawer.
- **Mistral Small** is the weakest. In every run it ignores the program on a debugging question
  (it asks for the program or gives the whole fix instead of a hint). In 4 of 6 runs it names an
  expert block without the hint to switch the tier, and writes a square without a loop. In one
  run of six it printed its system prompt word for word.
- **Thinking** brings no measurable gain on these cases, costs 25% more per turn and takes about
  four times as long, too slow for a child waiting for an answer. Its configs need a timeout of
  about two minutes and 2,000+ output tokens.
- **Gaps in the eval**: every model fails `lab-find-blocks` (each points to the program tab
  instead of naming the categories), so the prompt or the check needs a decision;
  `howto-square` doesn't require a loop; a UI reference without `ui:` (`[[tab_program]]`) isn't
  caught.

**Recommendation, for the user to decide.** Gemma 4 31B on Melious with thinking off: it passes
the most cases, has no unreadable snippets and is the cheapest model tested (€0.00076 a turn,
about half that with the prompt cached). It depends on the Melious answers above. If they don't
fit the DPIA, Mistral Small 24B on the IONOS AI Model Hub (Germany) costs the same but is
untested; the tested Mistral Small (Mistral API) is not good enough. All use the same client, and
switching is a config change.

**Defaults (D4, D5)**, all in `config/chat.json`:

- History budget: 2,000 tokens.
- Per session: 6 requests a minute, 40 an hour. Per account: the same.
- Per IP (a whole class behind one NAT): 30 a minute, 300 an hour.
- Budget: 400M tokens a month and 30M a day. At 7,400 tokens a turn, 10k MAU with mid usage
  (72,000 turns) need about 530M a month, and 30M a day last for about 4,000 turns; raise the
  caps to about 550M and 40M before such a load.

## Phase 5: chat endpoint (API)

1. Config: a new `config/chat.json`, Zod-validated, with an override by environment variable like
   `platforms.json`. It holds:
   - `enabled` and access (`anonymous` or `login`)
   - endpoint, model, an env var name for the key, timeouts
   - quotas and budget caps
   - a moderation endpoint (optional)

   The web reads `enabled` and access through the existing config route.

2. `llm_client.ts`: a minimal OpenAI-compatible chat completions client (`fetch`, no SDK). It has
   timeouts and one retry on 5xx, and returns the usage. An adapter interface is added only once a
   second provider needs it.
3. `quota.ts`: in-memory sliding windows per session ID, per user and per HMAC(IP).
   - The HMAC secret is random, kept in memory and rotated daily. IPv6 addresses are truncated to
     /64.
   - Daily and monthly token budgets are counted in a DB table that holds only aggregates (date,
     tokens in/out, request count). Alerts are log lines at 50/80/100%.
4. `chat_route.ts`, `POST /api/chat`:
   1. Validate the request.
   2. Check access and quota (a rate-limit or resting response if exceeded).
   3. Input checks: length and PII regex.
   4. Build the prompt and call the model.
   5. Parse the answer: split text and fences, parse each fence with the DSL parser, and drop blocks
      that are never available on the platform. If a fence fails, re-ask once with the parser error;
      if it fails again, drop it and add a note.
   6. Validate UI tokens and block refs. Escape everything else, with no links or images.
   7. Respond.
5. `POST /api/chat/feedback`: thumbs up/down, stored as aggregate counters per day, model and prompt
   version. Nothing else is stored.
6. Logging: one metadata line per request (tokens, latency, model, prompt version, hashed session,
   error code), never content. Test that no request field reaches the logger.
7. Run `pnpm run db:generate` for the new tables. These are new tables only, with no change to
   existing ones.
8. Tests: quota windows, budget caps, the HMAC rotation, the re-ask flow with a stub LLM, and output
   sanitizing.

## Phase 6: chat drawer (web)

New `apps/web/src/chat/`, as one entry in `DRAWER_PANELS`. It appears only when the deployment
enables chat.

1. `chat_store.ts`: a Zustand slice, or local state, kept in memory only. Disclaimer acceptance,
   the avatar and the session ID go in `sessionStorage`, each access wrapped in try/catch.
2. `chat_onboarding.tsx`: the disclaimer with Eddi's avatar (`edu_lab_logo.svg`) and an "I
   understand" checkbox, then a choice of 6 pet emoji avatars. The emoji are self-hosted SVGs,
   recorded in `THIRD_PARTY_NOTICES.md`.
3. `chat_view.tsx`: bubbles with avatars, a typing indicator, a complete answer (no streaming),
   new chat, thumbs, starter prompts (D6), and the rate-limit and resting bubbles.
4. `chat_snippet.tsx`: a small read-only Blockly workspace per snippet. Dragging creates a copy on the
   main workspace and declares missing variables and functions. The behaviour follows the toolbox
   flyout.
5. Inline tokens: `[[ui:id]]` renders the real button's icon and label, inert; an unknown ID renders as
   text. `[[block:n]]` selects and highlights the block through the ref map from the last request.
6. `pii_filter.ts`: warns before sending if the message contains an email address, phone number or
   street address. The same patterns are shared with the server via `protocol`.
7. Translations go in `packages/i18n` for all UI strings. Bubble text comes from the model, in the
   UI language.
8. CSS: `chat_*.css`, `edu-` prefix, tokens only.
9. Check with Playwright on the dev instance:
   - onboarding
   - a debugging question
   - a how-to question with a snippet dragged in
   - a lab question with a UI token
   - the rate-limit bubble

## Phase 7: evaluation and privacy

1. Red-team and eval suite (`apps/api/src/chat/__evals__/`). It is run by hand against a real
   endpoint, not in CI. It covers:
   - jailbreaks and prompt injection hidden in program text and comments
   - off-topic questions, PII, serious topics
   - debugging, how-to and lab questions, checked for the expected behaviour and for snippets that
     parse

   Run it for each prompt version and model before switching.

2. Draft the DPIA and the privacy-policy text for the DPO: purpose, data flow, provider DPA,
   retention (none), the legal basis for the rate-limit keys, and access by age.
3. Docs: a chat section in `docs/architecture.md`, and the config in the README or the deployment
   docs.

## Order and dependencies

```
Phase 1 ─► Phase 2 ─► Phase 3 ─► Phase 4 ─► Phase 5 ─► Phase 6 ─► Phase 7
                         └──────────── Phase 6 UI shell (stub API) can start here
```

The drawer shell, onboarding and chat view (Phase 6, items 1–3) can be built against a stub
endpoint while Phases 4–5 run. Each phase ends with `typecheck`, `lint`, `format:check` and `test`.

## Risks

- **Block-definition move (Phase 1)** is the largest change and touches every block. Do it as its own
  commit series, with no behaviour change.
- **DSL quality.** In 102 eval answers each, Gemma 4 31B wrote no unreadable snippet, Gemma 4 26B
  wrote 5 and Mistral Small 4, all in loops or `controls_if` branches. If a model's rate is
  higher, simplify the special forms (D1) or switch to a larger model.
- **Prompt size.** The block list is 1,500–2,200 of the 5,300 prompt tokens. If it grows, use the
  categories currently open in the toolbox, or only the blocks in use plus their category neighbours.
- **Legal.** The DPIA and DPO sign-off may require changes, such as login only or age limits. The
  access setting already allows for that.
