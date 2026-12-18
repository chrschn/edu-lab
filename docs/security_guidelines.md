# Security Guidelines

Defensive coding rules for humans and agents working on `edu-lab`, derived from recurring vulnerability anti-patterns across the isomorphic AST/codegen core, the web IDE, the Fastify API, and the compiler workers.

---

## 1. Bound Every Untrusted Size, Count, and Stream

Blockly JSON, legacy XML, `#share=` URL fragments, API bodies, and robot-daemon payloads are untrusted input—even when they match a basic structural type.

- **Never allocate from untrusted counts**: never pass numbers from `extraState` (`itemCount`, `elseIfCount`, `waitCount`), input key suffixes (`ADD<i>`, `IF<i>`), legacy XML (`networkShape`), or bytecode operands straight to `Array.from({ length })` or `Buffer.alloc`. Clamp counts to small domain constants (e.g. `MAX_BLOCK_ITEMS`, `NN_MAX_LAYER_SIZE`) and ignore out-of-range keys.
- **Put `.max()` on every Zod collection and string**: every request schema field (`z.string()`, `z.array()`, `z.record()`) needs an explicit `.max()`, including login/lookup inputs (where oversized strings still hit rate-limit Maps, `scrypt`, or logs) and nested metadata (`configuration` types/ports fed into LLM prompts). Pair route schemas with an explicit Fastify `bodyLimit`.
- **Cap decompression byte-by-byte**: never call `new Response(decompressionStream).text()` or `zlib.gunzipSync` on client-supplied compressed data without both an input byte limit and a streaming output byte counter that cancels decompression as soon as the limit (e.g. `PROGRAM_BODY_LIMIT`) is exceeded.

## 2. Treat Workspace State and AST Fields as Untrusted at Every Sink

A program loaded from a `#share=` link, an XML import, a group template, or a student's cloud draft (`ADMIN_READ`) must not break out of the Blockly sandbox or inject into headers or exported files.

- **Never store executable code templates in workspace JSON**: `extraState` belongs to the caller. Extension blocks (`pxt_*`) must resolve their Python/C++ templates from a trusted registry of loaded extensions by block type, never from `block.extraState.codeTemplate`, and validation must emit an error diagnostic for unloaded or unsupported extension blocks so execution is refused.
- **Validate or deterministically mangle all generated identifiers**: variable names, loop variables, function and parameter names, component names, and pin/timer ports must be validated as safe identifiers (or deterministically mangled into `[A-Za-z0-9_]+`, rejecting newlines and syntax characters) before reaching Python or C++ codegen.
- **Escape every emitted literal and validate extra properties**: never interpolate AST fields as `'${port}'` or `"${mode}"`; emit string literals via `JSON.stringify(...)` (or target-specific escaping) and validate hardware `properties` against closed schemas (rejecting unknown keys).
- **Use domain schemas for filenames and headers**: validate program and download names with `ProgramNameSchema` (never bare `z.string().min(1)`) before placing them in `Content-Disposition`, `Filename`, or archive paths, preventing path traversal (`../`) on robot daemons and header injection.
- **Sanitize file exports and raw DOM sinks**:
  - **CSV exports** (`nnCsv`, reports): quote/strip `\r`, `\n`, and delimiters, and prefix non-numeric cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'` to prevent spreadsheet formula injection.
  - **SVG / HTML sinks**: avoid `dangerouslySetInnerHTML`. Where raw bundled SVGs are injected (e.g. `BoardPicture`), strip `<script>`, `<foreignObject>`, `on*` handlers, and external URLs, and enforce the same check in `pnpm run validate:svg`.

## 3. Fail Closed by Default

Misconfigured or minimal production deployments must refuse risky operations rather than silently falling back to development conveniences.

- **Never gate dangerous behavior on `NODE_ENV !== 'production'`**: `NODE_ENV` is unset unless a process manager provides it. Dangerous local fallbacks—in-process C++ compilation (`compileCpp`), `LogMailer` printing reset codes/tokens to `stdout`, debug routes/tables, wildcard CORS, and `0.0.0.0` dev server bindings—must default to **off** (`false` / `127.0.0.1`) and activate only on an explicit `--dev` flag or dedicated opt-in variable.
- **Require TLS on outbound credentials**: SMTP (`nodemailer`) with `secure: false` must set `requireTLS: true` so active network attackers cannot strip `STARTTLS`; remote PostgreSQL connections should use `sslmode=verify-full`.
- **Enforce platform availability everywhere**: every route accepting or returning a robot ID (including `?robot=` filters, drafts, versions, copies, and groups) must check `isLoadableRobot(robot)` so `"disabled"` platforms in `config/platforms.json` cannot be used via direct API calls.
- **Never leak raw internal errors**: Fastify error handlers must log unexpected 5xx errors server-side and return a generic error payload—never `reply.send(error)`, which serializes Drizzle SQL queries, bound parameters, and SMTP host details to the client. Catch outbound mail errors so SMTP outages do not become an account-existence oracle.

## 4. Bound In-Memory State and Throttle Symmetrically

The API server and browser tabs run in fixed memory; every in-memory structure and public endpoint can be hit repeatedly by unauthenticated clients.

- **Every `Map`, queue, and cache needs a size cap and a TTL in all states**:
  - Do not leave terminal or active states exempt from expiry (e.g. `'busy'` robot sessions or unconsumed binary buffers when a device powers off).
  - Clean up waiting state (`register` holds, compiler queue slots) immediately when the client socket closes (`reply.raw.on('close')` / `response.on('close')` / `AbortSignal`).
  - Prune sliding-window rate-limit Maps on a periodic `.unref()` timer rather than scanning all keys (`O(N)`) on every request, and evict oldest keys at a hard `MAX_KEYS` ceiling.
  - Bound browser caches and stream buffers (simulator SVG `HTMLImageElement` caches, single-line serial monitor buffers without `\n`).
- **Throttle before work, and don't let outsiders lock out legitimate groups**:
  - Apply `Throttle` checks **before** database lookups, compilers, or LLM calls—and cover every sibling route (e.g. if `GET /api/class/:code` is IP-throttled, `POST /api/class/login` must be IP-throttled before `groupByCode` too, or it becomes an unthrottled enumeration oracle).
  - Rate-limit resource-heavy public routes (`/api/projectWorkflow`, `/api/legacy/migrate-xml`, `/api/robot/*`, `/rest/*`, `/api/chat/feedback`) as well as authenticated password-checking routes (`/api/account/password`, `DELETE /api/account`, group creation).
  - Key group-wide failure limits by `(groupId, ipKey)` (in addition to per-member limits) so an external attacker who learns a class code cannot lock an entire classroom out of logging in.

## 5. Keep the Event Loop Non-Blocking, Regexes Linear, and Traversal Depth-Bounded

Fastify runs on a single Node.js main thread: one slow synchronous call stalls every classroom, autosave, and robot heartbeat at once.

- **No synchronous heavy crypto or large buffer churn on the request path**: use async `crypto.scrypt` (bounded by a concurrency semaphore and executed _outside_ open DB transactions) instead of `crypto.scryptSync`. Precompute and cache static runtime images rather than re-splitting megabyte strings per request.
- **Write linear-time (`O(N)`) parsers and regexes**: never combine overlapping adjacent quantifiers (such as `([a-zA-Z0-9_:-]+)([^>]*?)` or repeated `[\s\S]*?` without anchors) that backtrack quadratically when a closing `>` or quote is missing. Use disjoint character classes, sticky (`/y`) sequential tokenizers, or `indexOf` loops.
- **Cap tree depth and iterate linear chains**: Blockly `.next.block` sequences can be thousands of blocks long; traverse chains with `while` loops, not recursion. Put a `MAX_TREE_DEPTH` guard on every recursive XML, Blockly JSON, canonicalizer, and Zod `z.lazy` walker so deep inputs return `400` instead of `RangeError: Maximum call stack size exceeded`. Never spread untrusted typed arrays into arguments (`arr.push(...bytes)` overflows the call stack above ~65k elements).

## 6. Guard Prototype Keys on Plain Objects

Untrusted strings from JSON or XML (`"__proto__"`, `"constructor"`, `"toString"`, `"valueOf"`) collide with `Object.prototype`.

- **Lookup tables**: check `Object.hasOwn(TABLE, key)` before reading `TABLE[key]` (or store dynamic dictionaries in a `Map` / `Object.create(null)`). Without it, `TABLE['constructor']` is truthy and returns `Object`.
- **Dynamic record building**: reject `__proto__`, `constructor`, and `prototype` keys whenever populating plain objects (`fields`, `inputs`, `extraState`, `components`, PXT attributes) from external input.

## 7. Make Security State Changes Atomic and Constant-Time

Concurrent HTTP/2 requests arrive in the same millisecond and interleave across every `await`.

- **Atomic SQL over read-modify-write**: increment attempt counters, check quotas, and enforce uniqueness inside PostgreSQL (`UPDATE … SET attempts = attempts + 1 WHERE attempts < 5 RETURNING *`, `INSERT … ON CONFLICT`), never by reading a row into JS and writing `row.attempts + 1`.
- **Match database indexes to query normalization**: if queries compare `lower(account)`, the PostgreSQL `UNIQUE` index must also be on `lower(account)` (catching PostgreSQL `unique_violation`, SQLSTATE `23505` / `PG_UNIQUE_VIOLATION`, as `409`), otherwise `'Ada'` and `'ada'` both insert and shadow each other.
- **Separate low-entropy and high-entropy credentials**: brute-force lockouts on a 6-digit reset code must not invalidate a 256-bit emailed reset link token.
- **Keep auth failure paths indistinguishable**: compare digests with `crypto.timingSafeEqual` and run a dummy `scrypt` verification when an account name is not found so login latency does not enumerate usernames.

## 8. Enforce Fine-Grained Authorization, Consent, and Browser/Proxy Boundaries

- **Authorize sub-resources independently**: read access to a shared group template (`GET /api/programs/:id`) must not automatically grant access to its private `program_versions` history (which leaks a teacher's earlier reference solution).
- **Re-verify on consent or privilege transitions**: changing an account's recovery email requires the current password; upgrading a `<16` account (verified by a parent for resets only) to `16+` (`canOwnGroups`) must clear `emailVerifiedAt` and verify the user's own email afresh.
- **Keep secrets out of URLs, history, referrers, and caches**:
  - Scrub `/verify?token=` and `/reset?token=` from the address bar immediately on load with `window.history.replaceState`, ship `Referrer-Policy: no-referrer`, and pass polling tokens (such as `/api/robot/status`) in headers or `POST` bodies rather than query strings that land in proxy access logs.
  - State-changing email links (`/verify`, especially GDPR Art. 8 parental consent) must require an explicit button click—never auto-POST on `GET` mount where headless mail security scanners detonate links.
  - Send `Cache-Control: no-store` on authenticated API responses (especially `GET /api/groups/:id/cards` returning decrypted picture passwords).
- **Harden cookies, CSRF, and `TRUST_PROXY`**:
  - Use `__Host-edu_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`) over HTTPS and delete any replaced `sessions` row when logging in on a shared browser.
  - Validate `Origin` **including scheme** (`https:`) on mutating requests, reject `Sec-Fetch-Site: cross-site`, and require `Origin` or `Referer` on mutating `/api/*` calls.
  - Configure `TRUST_PROXY` with the exact reverse-proxy IP/CIDR (or integer hop count), never blindly `false` (global single-bucket lockout behind a proxy) or `true` when the proxy appends untrusted `X-Forwarded-For` values.
- **Require explicit user intent before flashing hardware**: on fresh page loads, `#share=` programs, or when `nativeCodeOverride` is active, require a browser device-picker confirmation and clearly indicate when hand-edited source code overrides the visible blocks.

## 9. Isolate Compilers and Subprocesses

User-editable C++ (`compilenative`) can execute arbitrary preprocessor `#include`s, inline assembly `.incbin` file reads, and CPU/memory/tmpfs bombs inside the compiler toolchain.

- **No shells, minimal environment**: invoke binaries via `spawn` / `execFile` with explicit argument arrays (never `shell: true`) and a clean `env` (`PATH`, `LC_ALL`, `TMPDIR` only—never `process.env`).
- **Separate UIDs and namespaces per compile**: never run `g++` / `as` / `ld` under the same UID, `/proc`, and `/tmp` as concurrent compile jobs or the `worker.mjs` server process (otherwise `.incbin "/proc/1/environ"` or `/proc/<pid>/cwd/program.cpp` steals worker secrets and other students' programs). Enforce per-process `RLIMIT_AS`, `RLIMIT_FSIZE`, and `RLIMIT_CPU` so compiler bombs cannot OOM-kill PID 1 or fill `/tmp`.
- **Reap process groups cleanly**: run an init process (`tini` / `--init`) as PID 1 in compiler containers, spawn toolchains in their own process group (`detached: true`), and `SIGKILL` `-child.pid` on timeout, on process close, and on HTTP client disconnect so reparented `cc1plus` grandchildren never accumulate as zombies under `--pids-limit`.
- **Scrub internal paths from compiler output**: strip build folders, SDK paths, toolchain sysroots, and unexpected absolute paths before returning diagnostics to the client.
