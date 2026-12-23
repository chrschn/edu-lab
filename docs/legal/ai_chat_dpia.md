# Data Protection Impact Assessment: Eddi, the AI chat buddy

Status: reference assessment template for an EU-hosted EDU Lab deployment (e.g.
`https://lab.example.org/`; adapt controller details and active processor records to your own
deployment). It documents the implementation in this repository (`apps/api/src/chat/`,
`apps/web/src/chat/`) and its risk-balancing safeguards (Art. 5(2) and Art. 35 GDPR).

## 1. Why a risk assessment

The chat buddy processes free text from users who are mostly children, about 10 years and older,
and sends it to an AI model run by a processor. New technology, a vulnerable group of data
subjects, and the chance that children type personal data make a documented assessment advisable
under Art. 35 GDPR, even though the processing is designed to keep no personal data and conducts no
profiling, scoring, or automated decision-making.

## 2. The processing

**Purpose.** Help children with their robot programs and with using EDU Lab: explain, give hints,
and suggest blocks. The buddy never changes the program itself.

**Data subjects.** Users of EDU Lab who open the chat drawer: students (mostly children), teachers,
and hobbyists.

**What the browser sends with each message** (`ChatRequestSchema` in `packages/protocol/src/chat.ts`):

| Data                                                     | Personal?                                                   | Notes                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Message (≤ 500 characters) and recent turns of the tab   | Possibly, if the child types personal data                  | Warned about in the browser, redacted on the server (§ 5)  |
| Robot program (blocks) and robot configuration           | Normally not; texts in the program could hold personal data | Texts are cut to 60 characters before they reach the model |
| UI language, active extensions                           | No                                                          |                                                            |
| Session ID: random, per browser tab, in `sessionStorage` | Pseudonymous                                                | Only used for rate limits; deleted when the tab closes     |
| IP address (from the connection)                         | Yes                                                         | Never stored for chat, see § 4                             |

**What is stored**

| Where                         | What                                                                                                                             | How long                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Browser `sessionStorage`      | Session ID, disclaimer accepted, chosen avatar                                                                                   | Until the tab closes                                                             |
| Browser memory                | The conversation                                                                                                                 | Until reload or "New chat"                                                       |
| Server memory                 | Request times per session ID and per HMAC of the IP (rate limits); ephemeral `answerId` map (5-min TTL, no user/IP/session/text) | At most 1 hour (rate limits), 5 min (pending rating); HMAC secret changes daily  |
| Database `chat_usage`         | Daily tokens, requests, block/block-ref counts, and re-ask/dropped counters per model, prompt version and robot                  | Indefinitely (anonymous daily UTC aggregates only, no personal data)             |
| Database `chat_dsl_errors`    | Daily DSL parser error counts per model, prompt version, robot, phase (`initial`/`reask`) and error kind                         | Indefinitely (anonymous daily UTC aggregates only, no personal data)             |
| Database `chat_feedback`      | Thumbs up/down counts per day, model, prompt version, robot, block state (`none`/`shown`/`dropped`) and block-ref flag           | Indefinitely (anonymous daily UTC aggregates only, no personal data)             |
| Database `chat_feedback_refs` | Daily marginal thumbs up/down counts per model, prompt version, robot, and referenced UI element or toolbox category             | Indefinitely (anonymous daily UTC aggregates only, no personal data)             |
| Server log                    | Per request: outcome, model, prompt version, a 12-char hash of the session ID, tokens, cost, latency                             | Up to 5 years for cost and quality evaluation; never message content or user IPs |

The server keeps no conversations in production (`ChatDebugStore` is disabled by default and the
table is never created in production databases). Each request carries the history it needs. A
separate non-production evaluation instance (such as `dev.example.org`) may explicitly enable
`chat.debug` / `EDU_LAB_CHAT_DEBUG=true` only behind a permanent top-bar warning badge, a `/privacy`
addendum, an explicit **16+** opt-in consent gate (Art. 6(1)(a) GDPR, § 25(1) TDDDG) enforced
server-side with a direct link back to the production Lab (`productionUrl`), PII redaction on stored
requests/feedback, and automatic deletion after 30 days (unrated) or 90 days (rated).

**Recipients.** An EU-hosted AI inference processor bound by a data processing agreement (Art. 28
GDPR) that rules out training on inputs/outputs and prohibits permanent content storage (allowing at
most short-lived, automatically deleted operational or abuse-prevention logs where required by an EU
infrastructure sub-processor). For example, when using the `melious` provider in `config/chat.json`,
the processor is **Melious AI GmbH** (Saarbrücken, Germany; privacy architecture at
https://melious.ai/docs/concepts/privacy, Art. 28 DPA at https://melious.ai/legal/dpa). In the
public privacy notice template (`docs/legal/datenschutzerklaerung.md`, § 3d and § 4, mounted
at `/privacy.md`), the recipient is disclosed by category under Art. 13(1)(e) GDPR so the EU
inference provider in `config/chat.json` can be switched without amending the notice; concrete
processor details are provided on any Art. 15 access request.

**Transfers to third countries.** None: inference requests, prompts, and outputs are processed
exclusively within the European Union with no non-EU fallback.

## 3. Legal basis

- **Answering chat messages:** **Art. 6(1)(f) GDPR** (legitimate interest in offering a low-barrier,
  registration-free educational programming assistant, including for classroom use where Art. 8
  parental consent would block anonymous students), balanced by the safeguards in § 5 and § 6.
- **Rate limits by IP and session:** **Art. 6(1)(f) GDPR**, preventing abuse and cost overruns. The
  session ID in `sessionStorage` is strictly necessary for the chat feature explicitly opened by the
  user (§ 25(2) no. 2 TDDDG), so no cookie/storage banner is needed.
- **Usage counters and ratings:** anonymous daily UTC aggregates without personal data.

`access` in `config/chat.json` defaults to `"anonymous"`. Setting `access: "login"` restricts the
chat to logged-in users (both own accounts and group members).

## 4. IP addresses

Client IPs are never stored by the chat service and never forwarded to the AI processor (outbound
API calls originate from the EDU Lab server). Rate limits count requests under
`HMAC-SHA256(secret, network)` for IPv4 (`/32` and `/24`) and IPv6 (`/64` and `/48`) prefixes. The
secret is random, lives only in the server's memory, and changes every day, when all counters are
dropped. A plain hash would not be enough, because all IPv4 addresses can be enumerated. Counters
older than one hour are removed. Behind a reverse proxy, the API takes the client's address from
`X-Forwarded-For` only when configured via `TRUST_PROXY`.

## 5. Risks and measures

| Risk                                                   | Measures                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Children type personal data (names, addresses, school) | Mandatory onboarding disclaimer before the first chat in each tab (Art. 12 GDPR, Art. 50(1) EU AI Act); warning before sending text that looks like an email address, phone number or street address; the server replaces such text before the model sees it; the model is instructed never to ask for personal data and to remind users not to share it; nothing is stored by EDU Lab. Names without a pattern are not caught (accepted residual risk given strict Art. 28 purpose limitation, no training, and no permanent storage). |
| The provider keeps or trains on inputs                 | EU-hosted processor under Art. 28 DPA with contractual no-training commitment and no permanent content storage; no user IPs, usernames, or account IDs are sent to it                                                                                                                                                                                                                                                                                                                                                                   |
| Harmful or unsuitable answers                          | Persona rules (stay on topic, serious topics → trusted adult, no counseling); answers shown only as text with simple markdown, without links, images or HTML; red-team suite (`pnpm --filter @edulab/api run chat:eval`) for each prompt version and model                                                                                                                                                                                                                                                                              |
| Prompt injection through the program or the message    | Program data in a marked `<data>` section, rules repeated after it, unknown block types renamed, string literals cut to 60 characters, block comments and loose/disabled blocks omitted; answers are parsed and only known UI elements and valid platform blocks are shown                                                                                                                                                                                                                                                              |
| Children trust the AI too much                         | Onboarding disclaimer ("computer program, not a human; can make mistakes") and persona rule repeating this when asked                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Logs reveal content                                    | Only content-free metadata is logged; automated tests check that message text and IPs never reach the log                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Profiling across sessions                              | Session IDs are per browser tab and not linked to user accounts in the database; IP HMAC keys rotate daily                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Cost-driven pressure to keep data                      | Daily and monthly token caps enforced via aggregate counters in `chat_usage`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## 6. Balancing (Art. 6(1)(f) GDPR)

The legitimate interest: helping learners (especially beginners and school students without an
account) understand programming mistakes through Socratic hints, while protecting a paid inference
budget against abuse. Data subjects' interests—particularly minors'—are protected by strict data
minimisation (no conversation storage, client warning + server PII redaction, stripped workspace
DSL, pseudonymous in-memory rate limits), clear age-appropriate transparency (in-app onboarding
notice + child-friendly summary in `docs/legal/datenschutzerklaerung.md`), EU-only Art. 28
processing without model training or permanent content storage, and complete optionality (EDU Lab
works in full without opening the chat).

## 7. Operational checklist when changing providers

1. Verify EU-only inference residency (no third-country fallback) and conclude an Art. 28 GDPR DPA.
2. Verify contractual no-training terms and absence of permanent prompt/output storage across all
   enabled EU sub-processors (any technical or abuse-prevention logs must be strictly purpose-bound
   and short-lived).
3. Run `pnpm --filter @edulab/api run chat:eval` against the target model before enabling it in
   production.
