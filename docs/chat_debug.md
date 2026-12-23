# Chat Debug Tools and the `chat_debug_feedback` Table

The dev instance records every chat answer, together with the developer's rating of it and the
reason, so that failures of the prompt can be read back, grouped into categories and fixed one by
one. None of this exists in production.

## Enabling

- **API**: enabled when started with `--dev` (`pnpm run dev` via `apps/api/package.json`), when
  `"debug": true` is set in `config/chat.json`, or when `EDU_LAB_CHAT_DEBUG=true` is set in the
  environment (recommended for a deployed test instance so hardened production startup and compiler
  isolation remain active). `server.ts` then passes `debug: true` to `ChatService`, logs that the
  chat debug tools are on, and advertises `chatDebug: true` (plus `productionUrl`, defaulting to
  `https://lab.example.org`, overridable via `EDU_LAB_PRODUCTION_URL` or `chat.json`) on
  `GET /api/account/me` and `GET /api/init`. `tsx watch` doesn't reread its command line on a
  reload, so after changing the dev script, restart `pnpm run dev`.
- **Web**: driven at runtime by `chatDebug` from the API (so the same production build works on
  both `dev` and `prod`). When `chatDebug` is `true`, the top bar displays a centered **Test
  instance** warning badge opening an info modal, `/privacy` renders a test-instance addendum above
  the policy, and chat onboarding requires a second unchecked 16+ consent checkbox (with a direct
  link to the production Lab for users under 16 or declining data collection).
- **Privacy & retention**: `POST /api/chat` rejects requests without `debugConsent: true` when
  debug mode is on. Obvious email, phone, and street-address patterns are redacted in stored
  `request.message`, `request.history`, `comment`, and `transcript`. The daily sweep deletes
  unrated rows after **30 days** and rated rows after **90 days** (skipping databases where the
  table does not exist).

## What the drawer shows

- Under each answer: input and output tokens (summed over a re-ask) and the round trip time
  measured in the browser, a toggle for the raw answer, and a button that copies the chat up to that
  answer. The copied chat starts with a line naming the robot, tier, locale, model and prompt
  version. Each message comes under `=== User ===` or `=== Eddi ===`, and each answer is followed by
  a line like `[stats, re-asked, rated down, reason: …]`.
- Next to each question: a toggle and a copy button for the prompt its answer was given: the
  messages of the last model call, each under `=== system|user|assistant ===`. These marks exist
  only in this view. The model gets a list of messages with roles.
- Rating: a thumb only chooses the rating. The same thumb again drops the choice, and the other
  one changes it. While a rating is chosen, an optional reason field shows. Sending stores the
  rating with the exchange and only then counts it in `chat_feedback`. After that, the rating is
  final, in the drawer and on the server.

## The table

`chat_debug_feedback` is defined in `apps/api/src/chat/chat_debug_store.ts` (`ChatDebugStore`).
It holds the users' messages, so it is **deliberately not in `apps/api/src/db/schema.ts` or the
drizzle migrations**: only a server with chat debug mode enabled creates it, with
`CREATE TABLE IF NOT EXISTS` on first use, and a production database never has it. When you change a
column, change both the
`pgTable` definition and the `CREATE TABLE` statement in that file. For a new column, also add
statements to `UPGRADE_TABLE` there that add it to an existing dev table with `ADD COLUMN IF NOT
EXISTS` and fill it in for the rows already kept, so no dev data is lost.

Each answer adds one row when it's sent, so rows survive API restarts. Errors, rate limits and
resting answers are not recorded.

| Column                          | Content                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                            | UUID, sent to the web app as `debug.exchangeId`                                                                                                                                                  |
| `created_at`                    | When the answer was recorded                                                                                                                                                                     |
| `session`                       | Hash of the browser tab's session ID, to tell chats apart                                                                                                                                        |
| `model`, `prompt_version`       | The model and `CHAT_PROMPT_VERSION` that answered                                                                                                                                                |
| `locale`                        | The language of the chat, `en` or `de` (also in `request`)                                                                                                                                       |
| `request`                       | The `ChatRequest` (with obvious contact details in `message` and `history` redacted): robot configuration, program as Blockly JSON, active extensions, tier, locale, the message and the history |
| `prompt`                        | The messages of the last model call (`[{role, content}]`); after a re-ask, these end with the first answer and the re-ask request                                                                |
| `answer`                        | The final answer as the model wrote it                                                                                                                                                           |
| `input_tokens`, `output_tokens` | Summed over all model calls of the answer                                                                                                                                                        |
| `latency_ms`                    | Server time from request to answer                                                                                                                                                               |
| `reasked`, `dropped_snippet`    | Whether a block snippet needed a second call, and whether one was still unreadable and dropped                                                                                                   |
| `rating`                        | `up`, `down`, or null if not rated                                                                                                                                                               |
| `comment`                       | The developer's reason, or null                                                                                                                                                                  |
| `transcript`                    | The chat up to this answer in the copy format above, including its rating and reason                                                                                                             |
| `rtt_ms`                        | Round trip time measured in the browser                                                                                                                                                          |
| `rated_at`                      | When the rating was stored                                                                                                                                                                       |

## Endpoint (only when chat debug mode is enabled)

`POST /api/chat/debug/feedback` (`ChatDebugFeedbackSchema`: `exchangeId`, `rating`, optional
`comment`, `transcript`, optional `rttMs`) rates an unrated exchange (IP-throttled via
`CHAT_FEEDBACK_IP_LIMIT`). It answers 204, or 404 if the exchange doesn't exist or already has a
rating.

## Reading the feedback: `chat:feedback`

```sh
pnpm --filter @edulab/api run chat:feedback --rating down --with-reason --limit 10
pnpm --filter @edulab/api run chat:feedback --id <uuid> --full
```

`apps/api/src/cli/chat_feedback.ts` prints the exchanges newest first, with how many match in all
and the `--offset` of the next chunk. It works in the sandbox and while `pnpm run dev` runs: the
dev server holds the PGlite directory (`apps/api/.local-data/pgdata`) open, so the tool copies it
to a temporary directory and reads the copy, which never touches the live database. With a
`postgres://` `DATABASE_URL`, it connects directly.

| Option                        | Effect                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| `--rating <r>`                | `up`, `down`, `rated` (the default: up or down), `unrated` or `all`                                       |
| `--with-reason`               | Only exchanges with a reason                                                                              |
| `--without-reason`            | Only exchanges without one                                                                                |
| `--model <name>`              | Only answers of this model config, e.g. `mistral-small-latest`                                            |
| `--prompt-version <v>`        | Only answers of this prompt version; `current` is the code's                                              |
| `--locale <l>`                | Only chats in this language: `en` or `de`                                                                 |
| `--id <uuid>`                 | Only this exchange                                                                                        |
| `--limit <n>`, `--offset <n>` | A chunk of at most n exchanges (default 20), after skipping n                                             |
| `--full`                      | Adds the prompt's messages, the program and the copied chat                                               |
| `--stats`                     | Instead of exchanges, their number per model, prompt version and locale: up, down, unrated, with a reason |
| `--json`                      | JSON: `{total, offset, next, rows}`, `next` null on the last chunk                                        |

Without `--full`, a record has the rating, reason, model, prompt version, robot, tier, locale,
tokens, times, the re-ask flags, the question and the answer, which is enough to sort many
records. Then read `--full` only for the ones you look into, since each prompt is several
thousand tokens.

To compare models, add a model config for each one to its provider in `config/chat.json`: a name of
your choice with the API's model ID and its settings (a new provider names the environment
variable of its key). One model can have several configs, e.g. with different reasoning efforts.
Start the dev server with one of them:
`EDU_LAB_CHAT_MODEL=melious/gemma-4-31b pnpm run dev`. Rate a few chats
with each, then see `--stats` and filter with `--model`, and with `--locale` to see how a config
does in each language. Every exchange keeps the name of the config that answered. For the eval
cases, run
`pnpm --filter @edulab/api run chat:eval --chat-model mistral/mistral-small-latest,melious/gemma-4-31b`,
which ends with a comparison of the configs.

To group failures:

- Only compare rows of the current `prompt_version`, unless you're checking whether a fix helped.
- Start from `comment` and `rating`, then check `answer` against `prompt`: whether the system
  prompt lacked the information, the model ignored it, or the parser dropped a snippet
  (`reasked`, `dropped_snippet`).
- `transcript` shows the chat as the developer saw it. `request.history` is what was sent, and
  the prompt's history may be shorter, because `historyTokenBudget` limits it.
- A failure worth keeping fixed can become a case in `apps/api/src/chat/eval_cases.ts`. Take the
  robot from `request.configuration.robot`, `locale`, `tier` and `message` from the request, and
  the statements below the start block of `request.program` as `program`. The start block's
  variable declarations go in `globals`, and the turns the answer depends on from
  `request.history` in `history`. For a bad answer after a re-ask (`reasked`), the first answer
  from `prompt` goes in `firstAnswer`: the eval then sends the same re-ask and checks the answer to
  it. The cases built from rated chats sit at the end of the file, grouped by what was rated good
  or bad. Then run it with `pnpm --filter @edulab/api run chat:eval`.
- Behavior that blocks, UI references and keywords can't tell, such as whether an answer sees a
  bug or gives the solution away, gets a `judge` with a one- or two-sentence `criterion`, taken
  from the rating's reason. A judge model grades the answer against it. Its `fallback` checks the
  same behavior with keywords, roughly, and runs instead when the eval has no judge.

### The judge

`chat:eval` judges with the model configuration that `judgeModel` in `config/chat.json` names, as
`<provider>/<config>` like `chatModel`; `--judge-model <provider>/<config>` picks another, and
`--judge-model none` runs only the static checks. The judge gets the robot, the program as the chat model saw it, the earlier
turns, the question, the answer and the criterion, and replies with a verdict and its reasoning;
`--answers` prints the reasoning below each answer. `--parallel <n>` runs n cases at once, 8 by
default; the report keeps the order of the cases. `--cases <prefix>[,…]` runs only the cases
whose IDs start with one of the prefixes, e.g. `--cases nn-` for the neural network cases. A failed verdict shows as `judge: <reasoning>`.
The eval checks the judge once before it runs the cases and stops if the judge fails. If the judge
fails later, e.g. a 503 from the provider, the case shows `judge failed: <error>` and counts as
failed, and the eval names the other judge configs. It never falls back to another judge on its
own, so that results stay comparable. `melious/qwen3.8-max` is the backup, for when GLM 5.3 is down.
The judge should come from another model family than the chat models it grades, and run at
temperature 0 (a model config's `temperature` overrides its provider's). GLM 5.3 judged all of a
set of hand-graded answers right, where the Gemma models and smaller models passed an answer that
colours the Calliope's display with its RGB LED.
