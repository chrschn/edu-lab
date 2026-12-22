# Data protection impact assessment (draft): Eddi, the AI chat buddy

Status: draft for the data protection officer (DPO), 2026-11-26. It describes the implementation in
this repository (`apps/api/src/chat/`, `apps/web/src/chat/`). Points marked **To decide** need the
DPO or the operator.

## 1. Why a DPIA

The chat buddy processes free text from users who are mostly children, about 10 years and older,
and sends it to an AI model run by a processor. New technology, a vulnerable group of data
subjects, and the chance that children type personal data make a DPIA advisable under Art. 35 GDPR,
even though the processing is designed to keep no personal data.

## 2. The processing

**Purpose.** Help children with their robot programs and with using EDU Lab: explain, give hints,
and suggest blocks. The buddy never changes the program itself.

**Data subjects.** Users of EDU Lab who open the chat drawer: students (mostly children), teachers.

**What the browser sends with each message** (`ChatRequestSchema` in `packages/protocol/src/chat.ts`):

| Data                                                     | Personal?                                                   | Notes                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------- |
| Message (≤ 500 characters) and up to 6 earlier turns     | Possibly, if the child types personal data                  | Warned about in the browser, redacted on the server (§ 5)  |
| Robot program (blocks) and robot configuration           | Normally not; texts in the program could hold personal data | Texts are cut to 60 characters before they reach the model |
| UI language, active extensions                           | No                                                          |                                                            |
| Session ID: random, per browser tab, in `sessionStorage` | Pseudonymous                                                | Only used for rate limits; deleted when the tab closes     |
| IP address (from the connection)                         | Yes                                                         | Never stored, see § 4                                      |

**What is stored**

| Where                         | What                                                                                                                             | How long                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Browser `sessionStorage`      | Session ID, disclaimer accepted, chosen avatar                                                                                   | Until the tab closes                                                            |
| Browser memory                | The conversation                                                                                                                 | Until reload or "New chat"                                                      |
| Server memory                 | Request times per session ID and per HMAC of the IP (rate limits); ephemeral `answerId` map (5-min TTL, no user/IP/session/text) | At most 1 hour (rate limits), 5 min (pending rating); HMAC secret changes daily |
| Database `chat_usage`         | Daily tokens, requests, block/block-ref counts, and re-ask/dropped counters per model, prompt version and robot                  | **To decide** (aggregates only, no personal data)                               |
| Database `chat_dsl_errors`    | Daily DSL parser error counts per model, prompt version, robot, phase (`initial`/`reask`) and error kind                         | **To decide** (aggregates only, no personal data)                               |
| Database `chat_feedback`      | Thumbs up/down counts per day, model, prompt version, robot, block state (`none`/`shown`/`dropped`) and block-ref flag           | **To decide** (aggregates only)                                                 |
| Database `chat_feedback_refs` | Daily marginal thumbs up/down counts per model, prompt version, robot, and referenced UI element or toolbox category             | **To decide** (aggregates only)                                                 |
| Server log                    | Per request: outcome, model, prompt version, a hash of the session ID, tokens, latency                                           | **To decide**; never message content or IPs                                     |

The server keeps no conversations. Each request carries the history it needs.

**Recipients.** The AI model provider as processor, hosted in the EU (requirement of the operator).
The provider must sign a data processing agreement (Art. 28) that rules out training on the inputs
and keeps no inputs or outputs beyond processing (zero retention). **To decide:** the provider;
candidates and prices are in `docs/plans/ai_chat_buddy.md` (Phase 4).

**Transfers to third countries.** None, if the provider and its sub-processors process in the EU
only. **To check** in the provider's DPA and sub-processor list.

## 3. Legal basis (proposal)

- **Answering chat messages:** Art. 6(1)(e) GDPR for public operators (education), or Art. 6(1)(f)
  for private ones, with the balancing in § 6. **To decide** by the DPO, also whether schools need
  their own basis or consent when they use the lab in class.
- **Rate limits by IP and session:** Art. 6(1)(f), preventing abuse and cost overruns. The session
  ID in `sessionStorage` is strictly necessary for the service the user asks for (§ 25(2) no. 2
  TDDDG), so no consent is needed for it.
- **Usage counters and ratings:** aggregates without personal data.

A deployment can require login for the chat (`access` in `config/chat.json`). The API has no
login sessions yet, so with `login` the chat is currently off for everyone.

## 4. IP addresses

IPs are never stored. Rate limits count requests under `HMAC-SHA256(secret, network)`, where
`network` is the IPv4 address or the /64 prefix of an IPv6 address. The secret is random, lives
only in the server's memory, and changes every day, when all counters are dropped. A plain hash
would not be enough, because all IPv4 addresses can be tried. Counters older than one hour are
removed. Behind a reverse proxy, the API takes the client's address from `X-Forwarded-For` only
when the deployment names the proxy in `TRUST_PROXY`; otherwise all users would share one limit.

## 5. Risks and measures

| Risk                                                   | Measures                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Children type personal data (names, addresses, school) | Disclaimer to accept before the first chat; warning before sending text that looks like an email address, phone number or street address; the server replaces such text before the model sees it; the model is told never to ask for personal data and to remind users not to share it; nothing is stored. Names without a pattern are not caught (residual risk). |
| The provider keeps or trains on inputs                 | EU-hosted provider with DPA, zero retention and no training (contract); no account or user IDs are sent to it                                                                                                                                                                                                                                                      |
| Harmful or unsuitable answers                          | Persona rules (stay on topic, serious topics → trusted adult, no counseling); answers shown only as text with simple markdown, without links, images or HTML; red-team suite (`pnpm --filter @edulab/api run chat:eval`) for each prompt version and model                                                                                                         |
| Prompt injection through the program or the message    | Program data in a marked data section, rules repeated after it, unknown block types renamed, texts cut; answers are parsed and only known UI elements and blocks are shown                                                                                                                                                                                         |
| Children trust the AI too much                         | Disclaimer: a computer, not a human, makes mistakes; the buddy says so when asked                                                                                                                                                                                                                                                                                  |
| Logs reveal content                                    | Only metadata is logged; a test checks that message text and IPs don't reach the log                                                                                                                                                                                                                                                                               |
| Profiling across sessions                              | Session IDs are per tab and not linked to accounts; IP keys change daily                                                                                                                                                                                                                                                                                           |
| Cost-driven pressure to keep data                      | Budgets are counted as daily token totals only                                                                                                                                                                                                                                                                                                                     |

## 6. Balancing (Art. 6(1)(f), if used)

The interest: helping children learn programming, and preventing abuse of a costly service. The
children's interests are protected by data minimisation (no storage, redaction, pseudonymous
limits), transparency (disclaimer), and the fact that using the chat is optional; the lab works
fully without it.

## 7. Open points for the DPO

1. Legal basis per operator type (public, private, school use).
2. Retention of `chat_usage`, `chat_feedback` and the server logs.
3. Wording of the privacy notice and of the disclaimer (age-appropriate, in German and English).
4. Whether a minimum age or a teacher setting is required, e.g. chat only with login.
5. Review of the provider's DPA, sub-processors and retention terms.
6. Whether the residual risk of unrecognised personal data in messages is acceptable.
