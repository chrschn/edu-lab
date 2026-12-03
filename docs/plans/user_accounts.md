# User accounts, groups and cloud programs

> Status 2026-12-03: implemented as planned, except the read-only Blockly preview in the versions panel and per-account chat quotas. See docs/architecture.md (Accounts, Groups & Cloud Programs) for how it works now.

## Context

EDU Lab today works only anonymously: the program lives in the store until the tab closes, and
the top bar's **Log in** button is a disabled placeholder (nav plan A, commit 9c78c4e). The goal is
full account support:

- sign-up, optional email verification, and password reset for verified emails;
- teacher groups (verified email only) with a modern student sign-in;
- templates (programs and robot configurations) that teachers share with a group;
- cloud save and load with a file name, autosave, and a new version on each changed run.

Decisions (2026-12-03):

- **Student sign-in:** a globally unique class code plus a picture password.
- **Group templates:** programs and robot configurations.
- **Sign-up:** open to anyone, with a "16 or older" question.
- **Versions:** all are kept.
- **Database:** changed destructively, with no migration history yet.
- **Legacy groups:** not migrated; teachers create new ones.
- **Anonymous users:** no nudges.

**Workflow:** one commit per logical change, with the message written using the `/commitmsg` skill
and no Co-Authored-By trailer.

## What exists (reuse) and what's missing

| Area                                                            | Exists                                                                                                                                                                                                                                                                | Missing                                                                                                                           |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| DB (`apps/api/src/db/schema.ts`, `apps/api/drizzle/0000_*.sql`) | `users` (account, email, role, `userGroupId`, `isActivated`, `youngerThan14`, `lastLoginAt`), `user_groups`, `programs`, `configurations`, `program_shares`, `user_group_programs`, `pending_confirmations`, `lost_passwords`                                         | sessions, versions, group config shares, token hashes and expiry, `emailVerifiedAt`, `lastSeenAt`, picture passwords, class codes |
| Passwords (`apps/api/src/auth/password.ts`)                     | `hashPassword`, `verifyPassword` (scrypt, legacy upgrade)                                                                                                                                                                                                             | — (also used for picture passwords and reset codes)                                                                               |
| Routes                                                          | `user_routes.ts` register/login (no session), `program_routes.ts`, `configuration_routes.ts`                                                                                                                                                                          | **Security hole:** they take `ownerId` from the body, and `GET` lists every user's data. No auth, no mail                         |
| Rate limiting                                                   | `apps/api/src/chat/rate_limiter.ts`                                                                                                                                                                                                                                   | generalize for auth and save routes                                                                                               |
| Legacy migrator (`apps/api/src/cli/migrate_legacy_db.ts`)       | migrates users, groups (`USERGROUP`), group links, `USERGROUP_PROGRAM`                                                                                                                                                                                                | must skip groups, their members and the members' programs                                                                         |
| Web                                                             | `program_slice.ts` (`programName`, `workspaceState`, `configuration`, `savedConfigurations`, `labChanged`), `program_chip.tsx`, `leave_guard.ts`, `SharedProgramSchema`. Views come from store state; no path routing yet. Vite proxies `/api` and `/rest` to `:3000` | API client, session slice, path routes, every dialog and view                                                                     |
| Design                                                          | Security model in `~/.claude/plans/analyze-the-entire-codebase-breezy-russell.md`; login dialog and account view mockups in memory `nav-layout/s1.png`, `s2.png`                                                                                                      | —                                                                                                                                 |

## Phase 0: Foundations

1. **Schema reset (destructive).**
   - Rework `schema.ts` freely, then delete `apps/api/drizzle/` and regenerate a single `0000_*.sql` with `pnpm run db:generate`.
   - Wipe the dev database (PGlite data dir / Postgres DB), which the user allowed for this task.
   - Global unique `users.account` for own accounts; group members are unique by (`user_group_id`, `account`) through two partial unique indexes.
   - Add `users.lastSeenAt`, updated by the session hook at most once a day, since "remember me" makes `lastLoginAt` rare. It's the field a later account-pruning job will use; that job isn't built now.
2. **Legacy migrator.** Skip `USERGROUP`, `USERGROUP_PROGRAM`, users with a `USERGROUP_ID`, and those users' programs. Report the skipped counts, and update its tests.
3. **Sessions** (`apps/api/src/auth/session.ts`, new `@fastify/cookie` dependency).
   - `sessions` table: token SHA-256, `userId`, `kind` (`account` | `group`), `persistent`, `createdAt`, `expiresAt`, `lastSeenAt`.
   - Cookie `edu_session`: `HttpOnly; Secure; SameSite=Lax`. It is set **only at login**, never for anonymous visitors.
   - **No cookie banner needed.** A login cookie the user asked for by logging in is "strictly necessary" for a service the user explicitly requested (§25(2) No. 2 TDDDG, Art. 5(3) ePrivacy Directive, EDPB Guidelines 2/2023). The cookie must therefore carry only the session (no analytics), and the privacy page names it. The banner question comes back only with tier-2 telemetry (memory: usage-telemetry-design).
   - Own accounts: with **"Remember me"** (a checkbox in the login dialog, checked by default) a persistent cookie with a 30-day sliding expiry. Without it, a browser-session cookie capped at 12 h on the server.
   - Group students: a browser-session cookie with a **2 h** cap.
   - An `onRequest` hook sets `request.user`. Add `requireUser()` and `requireVerified()` guards and an `Origin` check on mutating requests.
4. **Lock down the existing routes.**
   - `ownerId` comes only from the session; remove it from `SaveProgramRequestSchema` and `SavedItemsQuerySchema`.
   - `GET` returns own items, shares and group templates; it returns 401 without a session.
5. **Throttling** (`apps/api/src/auth/throttle.ts`, generalized from the chat limiter).
   - Login, sign-up and reset are limited per account and per IP HMAC, generously, since a whole class shares one NAT.
   - Save and version routes are limited per user and reply **429 with `Retry-After`**.
6. **Mailer** (`apps/api/src/mail/mailer.ts`, `nodemailer`).
   - `config/mail.json`: SMTP host, port, from address, `passwordEnv`, and **`publicBaseUrl`**.
   - Without a config, the dev server logs the mail instead of sending it.
   - Mail links point to **web routes** (`/verify`, `/reset`) on `publicBaseUrl`. Those pages call `/api/account/*`, which Vite proxies in dev and the web container's reverse proxy forwards in production. That proxy also needs an SPA fallback to `index.html` for the new paths; document this in `docs/architecture.md`.
7. **Tokens.** `pending_confirmations` and `lost_passwords` store a hash, `expiresAt` (verify: 48 h, reset: 1 h) and a single-use flag.
8. **`/api/init`** returns `user` (id, name, kind, verified, group) or `null`.
9. **Web.**
   - `apps/web/src/api/api_client.ts`: `request(schema, path, body)` with `credentials: 'same-origin'`.
   - `store/session_slice.ts`: `user`, `authStatus`.
   - Minimal path routing in `start_app.tsx`, read once at startup: `/privacy`, `/verify`, `/reset`, `/join/<code>`. Each route is a small standalone view, so the lab doesn't load there.
10. **Privacy page stub.**
    - `/privacy` view, `components/privacy_page.tsx`: headings for controller, data stored (account, programs and versions, nicknames), retention, rights and contact, with placeholder text marked "to be completed".
    - Linked from the sign-up dialog and the avatar popover.
11. **Chat buddy.**
    - Once sessions exist, `access: login` turns the chat on for logged-in users.
    - Update `docs/architecture.md` (the chat deployment paragraph).
    - Update the memory files `ai-chat-buddy-design.md` and `ai-chat-buddy-open-issues.md`. Per-account quotas remain open.

## Phase 1: Own accounts

- **Sign-up** (the login dialog's _Create account_ footer):
  - username, password (at least 8 characters, strength hint), and "I am 16 or older" (stored as `ageConfirmed16`);
  - only if ticked: an optional email field;
  - a privacy page link.
  - There is no "I'm a teacher" question: creating groups is unlocked by verifying an email, which anyone can do later.
- **Email verification**:
  - `POST /api/account/email` sends a link to `/verify?token=…`; the page calls `POST /api/account/verify`, which sets `emailVerifiedAt`.
  - Resend from the account view. Changing the email clears the verification.
  - Migrated `isActivated` accounts with an email count as verified.
- **Password reset without losing the open program.**
  - _Forgot password?_ (verified emails only, with the same reply whether or not the account exists) sends a mail with a **6-digit code and a link**.
  - The dialog moves straight to "Enter the code from the email + new password". The anonymous user's lab tab stays as it is: no navigation, nothing reloaded.
  - The link (`/reset?token=…`) is for opening the mail elsewhere. It sets the password and shows "Password changed, log in again in your EDU Lab tab", and it doesn't open the lab.
  - A reset ends all _existing_ sessions of that account. The anonymous tab has none, and after the code step it logs in directly.
  - The code allows 5 attempts and lives for 1 h.
- **After login** the current program stays as it is. The chip shows _Not saved_ with a **Save** action that opens the name dialog. Nothing is saved automatically and no dialog pops up.
- **Login dialog** (S1, _My account_ tab, with "Remember me" checked) and **Log out** in the avatar popover.
- **Account view** (S2): Profile, Password, My programs, My groups (verified only), Delete account. Deletion cascades through the FKs and is the GDPR erasure.
- **Routes** (`account_routes.ts`, replacing `user_routes.ts`):
  - `register`, `login`, `logout`, `me`, `email`, `verify`, `password`, `forgot`, `reset`;
  - `DELETE /api/account`.

## Phase 2: Cloud programs and configurations

**Data model (content-addressed, deduplicated).**

- **`contents`**: immutable and shared by all users.
  - `hash` (PK): the SHA-256 of the canonical JSON (sorted keys) of the document.
  - `kind` (`program` | `configuration`), `robot`, `content bytea` (gzipped JSON via `node:zlib`), `byteSize`, `blockCount`, `createdAt`.
  - A program document is `ProgramDocumentSchema` (protocol): the `SharedProgram` fields with block IDs kept, so **one hash covers program + configuration** (plus robot, extensions and sim layout). A configuration document is a `ConfigurationModel`.
  - Writing is `INSERT … ON CONFLICT (hash) DO NOTHING`, so identical documents are stored once. The client never sends hashes; the server computes them.
- **`programs`**: the user's named files.
  - `id`, `ownerId`, `authorId`, `name`, `robot`, `revision int` (optimistic concurrency), `createdAt`, `updatedAt`, plus the gallery fields carried over.
  - The **autosaved draft** sits inline as `draft bytea`, mutable. Autosaves would otherwise leave a blob every few seconds.
  - Unique index on (owner, robot, name).
- **`program_versions`**: `id`, `programId` (FK cascade), `contentHash` (FK → `contents`, **ON DELETE RESTRICT**, indexed), `trigger` (`run_sim` | `run_robot` | `save` | `restore` | `import`), optional `label`, `createdAt`. A version is added only if its hash differs from the program's latest version. All versions are kept.
- **`configurations`**: the user's named configurations. `id`, `ownerId`, `name`, `robot`, `contentHash` (FK RESTRICT), `updatedAt`, unique (owner, robot, name). Saving a change repoints the hash.
- **Canonical form, so that equal logic gives an equal hash.**
  - Programs for the same task ("drive in a square") have only a few straightforward solutions. They should collide even when built independently, so everything incidental is removed before hashing.
  - The canonicalizer is `packages/core_ast/src/program_canonical.ts`, isomorphic, used by the server. It moves the web's `mapBlocks`/`stripBlockIds`/`restoreBlockIds` from `apps/web/src/share/shared_blocks.ts` into `core_ast`, and the share link reuses them from there.
  - **Block IDs** are dropped, as in share links. On load, `restoreBlockIds` creates new ones.
  - **Variable IDs** are random too, and fields reference them (`VAR: {id}`). They are renumbered deterministically (`v1`, `v2`, … by first use). Variable _names_ stay, so `speed` and `x` remain different programs.
  - **Unconnected blocks** (every top-level stack besides the start stack) are part of the saved and hashed content, sorted by their canonical JSON.
  - **Workspace positions** (top-level `x`/`y`) are dropped and not stored at all. On loading a version, the start stack goes to its default position and the unconnected stacks are auto-laid out beside it, with Blockly's `cleanUp`-style column layout in `apps/web/src/blockly/lab_workspace.ts`.
  - **The sim layout** (robot pose, obstacles, background) goes into the version's small `layout` column, not the hash.
  - **The configuration** is reduced to the preset name when it equals the preset. This is the same rule as `currentSharedProgram()` in `share_link.ts`, done on the server with `getPresetConfiguration`.
  - **Keys** are serialized in sorted order before SHA-256.
- **`program_versions`** therefore also stores `simLayout jsonb` (the `SharedSimLayout`, ≈ 0–100 B, null when the default). Loading a version merges content + sim layout + fresh IDs + auto layout.
- **The inline draft** keeps the full workspace (IDs, positions), since it is what the open lab restores.
- **Where duplicates come from:**
  - every new program's first run;
  - template copies;
  - _Duplicate_ and _Restore_;
  - **the many students solving the same task the same way**, including their identical intermediate steps ("drive forward", then "turn").
- **Measuring it.** The content store counts dedupe hits against new rows per day, and the daily sweep logs the ratio, so the real figure replaces the estimate.
- **Legacy migrator.** Each legacy program becomes a `programs` row, its content and one `import` version.

**Pruning unreferenced contents (mark-and-sweep, no reference counts).**

- Deleting an account or a program cascades to its `programs` → `program_versions` and its `configurations`. The contents they pointed to become orphans.
- **Tracking fields needed:**
  - `contents.createdAt` (a grace period);
  - the FKs with `ON DELETE RESTRICT`;
  - indexes on `program_versions.content_hash` and `configurations.content_hash`.
- **Why no `refCount` column:** a counter becomes a hot row when a class copies one template, and it drifts on any bug. The FK is the source of truth.
- **The sweep:** a daily in-process job in the API, guarded by a Postgres advisory lock so that only one instance runs it.
  - `DELETE FROM contents c WHERE c.created_at < now() - interval '1 day' AND NOT EXISTS (versions …) AND NOT EXISTS (configurations …)`, in batches of 1,000.
- **Races:**
  - A new reference takes a key-share lock on its content row. A concurrent delete then fails on RESTRICT and the row survives.
  - If the delete wins, the writer's insert of the reference fails its FK check. The write then retries once: upsert the content, insert the reference, in one transaction.
  - The 1-day grace also covers contents uploaded but not yet referenced.
- The sweep reports the rows and bytes it freed in the API log.

**File-name-first flow.**

- A logged-in user's _New program_ asks for a name, prefilled with an unused one such as "Program 3".
- The chip shows the name and _Saved_ / _Saving…_ / _Not saved_.
- Anonymous users: unchanged, no nudges.

**Autosave.** `PUT /api/programs/:id` with `revision`:

- debounced 5 s after the last change, at most every 30 s, and on `visibilitychange`/`pagehide`;
- a 409 (changed in another tab) shows a toast with _Reload_ or _Save as copy_;
- `leave_guard.ts` warns only when there are unsaved changes.

**Versions on run.**

- `simulation_slice.setSimRunning(true)` and `hardware_runner.runProgramOnRobot()` send `POST /api/programs/:id/versions {trigger, document}`.
- _Save version…_ in the chip menu adds a label.

**Client write queue** (`apps/web/src/api/save_queue.ts`), shared by autosave and versions:

- At most one request in flight. On 429 or 5xx it backs off exponentially: honor `Retry-After`, otherwise 1 s, 2 s, 4 s … capped at 60 s, with jitter.
- **One pending slot per kind:**
  - A new autosave replaces the pending one, since only the latest state matters.
  - A new version replaces a pending version that hasn't been written yet, so only one is queued.
- On network errors the chip shows _Not saved (retrying)_. `pagehide` flushes the latest autosave with `fetch(…, {keepalive: true})`.
- Unit tests cover backoff, coalescing, and dropping the older version.

**Open dialog** ("My programs", also in the account view):

- robot filter, search, sort by last change; rename, duplicate, delete;
- a **Versions** panel: timeline (trigger icon, time, block count), a read-only Blockly preview (reuse the chat snippet preview), and _Restore_, which adds a new version.

**Configurations.** `savedConfigurations` moves to the cloud for logged-in users: same name, save and open flow, no versions. A named configuration points to a `contents` row of kind `configuration`. Programs keep embedding their configuration in their own document.

## Phase 3: Groups with class code and picture passwords

**Create a group** (verified email only):

- name, optional robot, and nicknames (paste a list, or "add 25 students"; "first name + initial" at most);
- legacy groups are not migrated, so every group is created here.

**Class code.** One code per group:

- **globally unique** for the group's lifetime and never reused, e.g. `FXK-427` (3 consonants with no vowels, so no words form, plus 3 digits);
- it is the group's handle, so a student needs nothing else to find their group;
- there is no rotation, because that would invalidate the printed cards.

**Student accounts.** One `users` row per nickname (`kind` group member, `userGroupId`, no email), each with a **picture password**: 4 of 16 pictures (65,536 combinations), stored with `hashPassword`.

**Printable cards.**

- An A4 sheet of 8 cards: QR code for `/join/FXK-427`, the class code in large letters, the nickname, and the 4 pictures.
- The plaintext exists only in this response. Reprinting a card resets that student's password.
- The QR code is generated locally, self-hosted, and recorded in `THIRD_PARTY_NOTICES.md`.

**Student sign-in**, two equal entry points:

- **With a camera:** scanning the QR code opens `/join/FXK-427`, which goes straight to the name grid.
- **Without a camera:** Log in → _Group_ tab (S1) → a large class-code field.
  - Spacing, case and the dash are ignored.
  - It accepts typing on a touch keyboard, with letters and digits in separate segments.
  - Unknown codes show "Check the code on your card".

Then the student taps their nickname in a grid and taps their 4 pictures (large targets). There's no forced password change.

- Throttles: 5 failures per student per minute, 60 per class per minute.
- The session lasts 2 h.

**Picture set.** 16 distinct, culture-neutral SVGs (e.g. an OpenMoji subset, CC BY-SA 4.0), self-hosted, recorded in `THIRD_PARTY_NOTICES.md`.

**Teacher's group view** (account view → My groups, S2):

- the group name **and class code** on each group chip;
- members with last login and lock state; add or remove a student, reprint a card, delete the group;
- read-only access to members' programs (`ADMIN_READ`).

**Group members** see Profile and their own programs only.

## Phase 4: Group templates

- Add a `user_group_configurations` table, mirroring `user_group_programs`.
- _Share with group…_ (chip menu, My programs) lists each group as **"name · class code"**, e.g. "5b Robotics · FXK-427".
- Students see **"From your teacher"** at the top of the Open dialog and in _New program_. Opening a template creates their own copy; the teacher's later edits reach only new copies.
- The copy's first version references the template's content hash, so a class of 25 stores the template once.
- Template configurations appear in the configuration tab's load list.

## Storage estimate (all versions kept)

Assumptions for a 45-minute session:

- **Program size:** grows to about 30 blocks at ≈ 350 B each, ≈ 6 KB on average over the session.
- **Configuration and sim layout:** ≈ 2 KB more.
- **Versions:** ≈ 25 runs, 70 % of them changed, so **≈ 18 versions per session**.
- **Stored size:** ≈ 1.3 KB of gzipped content plus ≈ 150 B for the version row and its indexes, ≈ 1.5 KB per new version.
- **Deduplication on the canonical form.** In a class working on the same platform task, the early steps and the common final solutions collide across students, so **≈ 20–40 % of versions** plausibly need no new content. The version row (≈ 150 B, plus the sim layout when it isn't the default) is always written. The figures below are without deduplication, an upper bound; the dedupe-hit log gives the real ratio.
- **Totals:** **≈ 27 KB per session** without deduplication (≈ 17–22 KB with it) and **≈ 0.8 MB per active student per year** (30 sessions).

| Active students | Growth per year | After 3 years | Storage cost per month after 3 years (€0.10–0.25 per GB per month, ×2 for backups) |
| --------------- | --------------- | ------------- | ---------------------------------------------------------------------------------- |
| 1,000           | 0.8 GB          | 2.4 GB        | < €1.50                                                                            |
| 50,000          | 40 GB           | 120 GB        | €24–60                                                                             |
| 200,000         | 160 GB          | 480 GB        | €96–240                                                                            |

Autosave overwrites the inline draft, so it adds no storage and no orphan contents. It does add write load: ≈ 1 write
every 20 s per active user, which at 5,000 concurrent users is ≈ 250 writes/s. That is fine for
Postgres; the 429 backoff and the coalescing queue cover peaks. Storing versions as jsonb instead
of gzipped bytea would roughly triple the storage.

**Data protection.**

- The privacy page stub lists what is stored.
- A DPIA update is needed (`docs/plans/ai_chat_buddy_dpia.md` as the template).
- Retention: deleting an account or group removes its rows, and the daily sweep removes the unreferenced contents. `lastSeenAt` is ready for a later inactive-account rule. The DPO confirms the periods.

## Files to change (representative)

- API:
  - `apps/api/src/db/schema.ts` and the regenerated `apps/api/drizzle/`;
  - new `apps/api/src/auth/{session,throttle,picture_password,class_code}.ts`, `apps/api/src/mail/mailer.ts`;
  - routes: `account_routes.ts`, `group_routes.ts`, `program_routes.ts`, `configuration_routes.ts`, `workflow_routes.ts`;
  - `app.ts`; new `apps/api/src/storage/{content_store,content_sweep}.ts`; CLI `migrate_legacy_db.ts`.
- Protocol: `packages/protocol/src/api.ts` (requests and responses, `ProgramDocumentSchema`, `VersionTriggerSchema`, `SessionKindSchema`).
- Web:
  - `apps/web/src/api/{api_client,save_queue}.ts`, `store/session_slice.ts`, `start_app.tsx` (paths);
  - `program_slice.ts`, `program_chip.tsx`, `top_navbar.tsx`, `simulation_slice.ts`, `hardware_runner.ts`, `leave_guard.ts`;
  - new `components/{login_dialog,sign_up_dialog,account_view,privacy_page,verify_page,reset_page,join_page,open_program_dialog,version_panel,group_view,group_cards}.tsx`, each with its CSS.
- `packages/i18n` (en and de); `config/mail.json`; `THIRD_PARTY_NOTICES.md`.
- Docs: `docs/architecture.md` (auth, sessions, mail links, SPA fallback, versions, chat `access`), `docs/plans/user_accounts.md` (this plan).
- Memory: the chat buddy files and `nav-layout-plan.md` (login done), plus a new `user-accounts` progress note.

## Verification

- **API tests** (`apps/api/src/__tests__/api.test.ts`, PGlite):
  - 401 without a session; owner taken from the session; no access to others' data;
  - "Remember me" on and off sets the cookie type and server expiry; group sessions expire after 2 h;
  - the reset code and token are single use, expire, and lock after 5 attempts; a reset ends other sessions;
  - throttling returns 429 with `Retry-After`;
  - sign-in by class code and picture password; class codes are unique;
  - a template copy is independent of the template;
  - a version is created only on a changed hash; a stale revision returns 409;
  - identical documents from two users share one `contents` row;
  - `program_canonical` gives the same hash for two workspaces that differ only in block IDs, variable IDs, positions, top-level stack order or sim layout, and a different hash for a renamed variable, a changed field or an added unconnected block; restoring a version keeps every block, including unconnected ones, puts the start stack at its default position with the others auto-laid out, and keeps the sim layout;
  - the sweep deletes orphans older than the grace period and keeps referenced and fresh contents; a reference inserted concurrently with the sweep either survives or is retried;
  - the migrator skips groups and their members, and imports each program as content plus an `import` version.
- **Web unit tests:** `save_queue` (backoff, coalescing, dropping the older version).
- **Mail:** in dev the code and link appear in the API log; check once with a real SMTP server.
- **Browser** (Playwright on `localhost:1999`, which the user runs with `pnpm run dev`):
  - sign up, verify, log in with and without "Remember me";
  - build a program anonymously, then forgot password → code → logged in, and the program is still there → Save;
  - run twice in the sim (with and without a change) and check the versions; check the 409 toast with two tabs;
  - create a group, print the cards, join by typed code and by `/join/<code>`, open a template; check the privacy page.
- Before each commit: `pnpm run typecheck`, `lint`, `format:check`, `test`.
