# Accounts, Groups and Cloud Programs

EDU Lab works without an account: an anonymous visitor's program lives in the browser until the tab
closes, and nothing is stored about them. Logging in adds:

- **own accounts** with an optional, verifiable email address and password reset;
- **groups**: a teacher's class, whose members log in with a class code and a picture password;
- **templates**: programs and robot configurations a teacher offers to a group;
- **cloud programs**: named programs that are autosaved, with a version for each changed run.

| Where                         | What                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `apps/api/src/auth/`          | sessions and guards (`session.ts`), rate limits (`throttle.ts`), passwords, picture passwords, class codes       |
| `apps/api/src/routes/`        | `account_routes.ts`, `group_routes.ts`, `program_routes.ts`, `configuration_routes.ts`                           |
| `apps/api/src/storage/`       | the content store (`content_store.ts`) and its sweep (`content_sweep.ts`)                                        |
| `apps/api/src/daily_sweep.ts` | the daily job: the content sweep, then expired sessions and account tokens                                       |
| `apps/api/src/mail/mailer.ts` | SMTP mail, or a log of the mails without a config                                                                |
| `apps/api/src/db/schema.ts`   | all tables; see [Data model](#data-model)                                                                        |
| `packages/protocol/src/`      | `accounts.ts` (requests, replies, error codes, class codes, pictures), `api.ts` (programs, versions)             |
| `packages/core_ast/src/`      | `program_canonical.ts`: the canonical form of programs, also used by share links                                 |
| `apps/web/src/account/`       | login dialog, account view, program dialogs, login cards, the standalone pages, account menu                     |
| `apps/web/src/api/`           | `api_client.ts`, `cloud_programs.ts` (autosave, versions, conflicts), `cloud_configurations.ts`, `save_queue.ts` |
| `apps/web/src/store/`         | `cloud_slice.ts`: the logged-in user, the open cloud program and its save status                                 |

## Who can do what

| User                                   | Can                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Anonymous                              | everything in the lab, nothing stored; no prompts to sign up                                        |
| Own account                            | cloud programs and configurations, password change, account deletion, an email address              |
| Own account with a verified email      | additionally reset a forgotten password                                                             |
| … and 16 or older                      | additionally create groups and offer templates                                                      |
| Group member (`users.userGroupId` set) | cloud programs and configurations, the group's templates; no email, no password change, no deletion |

There is no teacher role: an own, verified email unlocks groups for anyone of 16 or older. Under 16,
the address is the parents' (see below), which allows password resets but no groups.

## Sessions

- Logging in sets one cookie, `edu_session` (`HttpOnly; Secure; SameSite=Lax`). Anonymous visitors
  get no cookie at all, so the lab needs no cookie banner: the login cookie is strictly necessary
  for a service the user asked for (§25(2) No. 2 TDDDG, Art. 5(3) ePrivacy Directive). It must stay
  the only cookie and carry only the session; the privacy page names it.
- **Lifetimes** (`SESSION_LIFETIME_MS`):
  - own account with "Remember me" (checked by default): a 30-day cookie; the server's expiry slides
    forward, at most once a day;
  - own account without it: a browser-session cookie that the server ends after 12 h;
  - group member: a browser-session cookie that the server ends after 2 h.
- The `sessions` table stores only the token's SHA-256. An `onRequest` hook looks it up, sets
  `request.user` (an `AuthUser`), and deletes the session if it has expired. Sessions and account
  tokens that expire unused are deleted by the [daily sweep](#content-store)
  (`purgeExpiredLogins`).
- Route guards: `requireUser()` replies 401. `requireGroupOwner()` lets through only users who may
  own groups (`canOwnGroups()` in the protocol, which the web app uses too); it replies 403
  `email_not_verified` to a user of 16 or older without a verified address, and `forbidden` to
  everyone else.
- **CSRF**: a mutating request (anything but `GET`, `HEAD`, `OPTIONS`) whose `Origin` names another
  host than `Host` gets 403.
- `users.lastLoginAt` is set at login; `users.lastSeenAt` at most once a day by the hook, since
  "Remember me" makes logins rare. It is meant for a future rule that prunes unused accounts.
- `GET /api/init` and `GET /api/account/me` return the `SessionUser` (ID, account, kind, email,
  verified, 16 or older, group) or `null`.

## Own accounts

- **Sign-up** (login dialog → _Create account_): account name, password (8 to 200 characters, with a
  strength hint), "I am 16 or older" (`users.ageConfirmed16`) and an optional email address. The box
  switches the field between "Your email address" and "Your parents' email address". Account names
  are unique among own accounts, ignoring case. Sign-up logs in at once, with "Remember me".
- **Parents' addresses**: without the age confirmation, the stored address is the parents'; no other
  column says so. Their verification and reset mails are written to them: who the account is, what
  the address is used for, what is stored, a link to the privacy page, and that without their
  confirmation no codes are sent. The parents' confirmation is the consent GDPR Art. 8 asks for
  under 16. Addresses aren't unique, so one parent address can serve several children; resets go
  by account name. Group members still have no email at all.
- **Confirming the age later**: the account view's email card offers the same box to users under
  sixteen. Ticking it clears the field for an address of their own, which the request sends with
  `ageConfirmed16: true`. The confirmation only ever turns on. A new address must be verified again;
  the same address, if already verified, stays verified without a mail.
- **Email verification**: `POST /api/account/email` (own accounts only) stores the address
  unverified and mails a link to `/verify?token=…`, valid 48 h. That page calls
  `POST /api/account/verify`, which sets `emailVerifiedAt` only if the address is still the one the
  link was sent to. The account view can resend the link; changing the address clears the
  verification.
- **Password reset** (verified emails only), built so an anonymous user doesn't lose the open
  program:
  - _Forgot password?_ (`POST /api/account/forgot`) replies the same whether or not the account
    exists or has a verified address. It mails a 6-digit code and a link to `/reset?token=…`, both
    valid 1 h; a new request replaces the earlier one. An unverified address gets its confirmation
    link again instead, so its owner can confirm it and ask for a code once more.
  - The dialog moves on to "code + new password" in the same tab. `POST /api/account/reset` with the
    code sets the password and logs in there, without navigating or reloading. Five wrong codes end
    the code.
  - The link is for reading the mail elsewhere: the `/reset` page sets the password and says to log
    in again in the lab's tab; it doesn't open the lab.
  - A reset ends all of the account's sessions; changing the password in the account view ends all
    but the current one.
- **After logging in** the open program stays as it was. The chip shows _Not saved_; saving it is the
  user's choice.
- **Account view**: profile (own or parents' email and its verification), password, _My programs_,
  _My groups_ (for those who may own groups) and _Delete account_.
- **Deleting an account** (`DELETE /api/account`, with the password) cascades through the foreign
  keys to its sessions, tokens, programs and versions, configurations, groups, the groups' members
  and their programs. This is the GDPR erasure. The contents left without references go with the
  next [sweep](#content-store).
- An account without a verified email has no way back in after losing its password.

## Groups

- **Creating** (verified email only, account view → _My groups_): a name, an optional robot, and 1 to
  60 nicknames, one per line (commas and semicolons also separate them). Nicknames are up to 30 letters, digits, spaces and
  `_.-`; at most a first name and an initial are needed.
- **Class code**: each group gets a code of 3 consonants and 3 digits, shown as `FXK-427`. The letters
  leave out vowels and `O`/`I`-like shapes, so no words form and nothing is mistaken for a digit.
  Codes are globally unique and never handed out again, even after the group is deleted
  (`used_class_codes`). They don't rotate, since that would void the printed cards.
- **Members** are `users` rows with `userGroupId` set, unique by nickname within their group. Each has
  a **picture password**: 4 of 16 OpenMoji pictures, repeats allowed (65,536 combinations), hashed
  like a password for the login (`picture_password.ts`). For printing the cards again, it is also
  stored encrypted (`picture_secret`, AES-256-GCM) with the server's **picture key**. The pictures
  aren't chosen by the members, so no reused password can leak; the hash alone would barely slow
  down a brute force of 65,536 combinations, and the key keeps a leaked dump or backup from
  revealing them.
- **Login cards**: 8 cards per A4 page, each with a QR code of `/join/<class code>`, the class code,
  the nickname and the 4 pictures. The teacher prints them at any time, for the whole group or one
  member (`GET /api/groups/:id/cards`). A lost card is replaced with new pictures
  (`POST /api/groups/:id/members/:memberId/reset`); members whose pictures can't be decrypted, after
  the picture key was lost or replaced, need one too. The QR code is
  generated in the browser (`qrcode-generator`); the pictures are self-hosted in
  `apps/web/src/assets/pictures/` and listed in `THIRD_PARTY_NOTICES.md`.
- **Member login**, two equal ways in:
  - with a camera: the card's QR code opens `/join/FXK-427`, which opens the lab with the group's
    login and replaces the path with `/`;
  - without one: _Log in_ → _Group_ tab → the class code, typed with spaces, dashes and case ignored
    (`normalizeClassCode`). An unknown code asks to check the card.
  - The Group tab offers the class codes of the last 5 member logins on this device as buttons,
    newest first, each with × to forget it. They live only in the browser's `localStorage`
    (`recent_groups.ts`); a code the server no longer knows is forgotten when tried.

  Then the member taps their nickname and their 4 pictures. There is no forced password change.

- **Teacher's view** (account view → _My groups_): each group with its class code; members with their
  last login; add members, print the group's cards, print a member's card, give a member new
  pictures, remove a member; delete the group. The teacher can read members'
  programs (`ADMIN_READ`) and open them as unsaved copies. Removing a member or deleting a group
  deletes the members and their programs.
- Legacy groups are not migrated; teachers create new ones.

## Templates

- A teacher offers their own programs and configurations to their groups with _Share with group…_
  (`user_group_programs`, `user_group_configurations`); the groups are listed as "name · class code".
- Members see programs under **"From your teacher"** at the top of the Open dialog, and
  configurations in the configuration tab's load list. Opening one creates their own copy; the
  teacher's later changes reach only new copies.
- A copy's first version points to the template's content, so a class of 25 stores it once.

## Cloud programs

- A program row has a name (unique per owner and robot), a `revision`, and a mutable `draft`: the
  workspace as the lab left it, with block IDs, positions and sim start, as gzipped JSON. Autosaves
  only overwrite the draft, so they add no storage.
- **New program** for a logged-in user asks for a name first, prefilled with an unused one such as
  "Program 3". The program chip shows the name and a status: _Not saved_ (only in the browser), _Saving…_,
  _Saved_, _Changed_, _Not saved, retrying_, or _Changed elsewhere_ (a conflict).
- **Autosave** (`PUT /api/programs/:id/draft` with the `revision`): 5 s after the last change, at most
  30 s apart, and on `pagehide` with `fetch(…, {keepalive: true})`. A stale revision (the program
  was saved in another tab) gets 409; the lab then offers to open the saved program or to keep its
  own as a copy. `leave_guard.ts` warns only when changes are unsaved.
- **Versions** (`POST /api/programs/:id/versions`): each simulation run, each robot run, _Save
  version…_ with an optional label, and each restore send the program. The server adds a version
  only if the content hash or the sim layout differs from the latest version's. All versions are
  kept.
- **Open dialog** (also _My programs_ in the account view): search, the current robot's programs or all,
  newest change first; rename and delete; a versions panel with trigger, time and block count per version,
  and _Restore_, which adds a new version. Restoring gives fresh block IDs, puts the start stack in
  its default place and lays out the other stacks in a column beside it.
- **Write queue** (`save_queue.ts`), shared by drafts and versions: one request at a time; on 429, 5xx
  or a network error it waits the server's `Retry-After`, otherwise 1 s doubling up to 60 s, with
  ±50 % jitter. It keeps at most one pending draft and one pending version; a newer one replaces
  the older.
- **Configurations**: a logged-in user's named configurations live in the cloud (`configurations`),
  with the same save and open flow and no versions. Each points to a content row; saving a change
  points it to a new one. Programs keep their configuration inside their own content. The
  account's _Configurations_ panel lists them for all robots, to open, rename or delete; opening
  one of another robot switches the lab to that robot.

## Content store

Versions and named configurations don't hold their content; they point to `contents` rows, keyed by
the SHA-256 of a canonical JSON form. Equal content is stored once, gzipped, for all users. The
server computes all hashes; clients never send one.

**Canonical form** (`canonicalProgramDocument` in `core_ast`), so that equal logic gives an equal
hash, even between students who built the same solution independently:

- block IDs and top-level positions are dropped;
- variable IDs are renumbered by first use (`v1`, `v2`, …); variable names stay;
- unconnected stacks are kept, sorted by their canonical JSON;
- the configuration is reduced to the preset name when it equals the preset;
- the sim layout (robot pose, obstacles, background) is kept outside the hash, in the version's
  `simLayout` column;
- keys are serialized in sorted order.

**Writing** is `INSERT … ON CONFLICT (hash) DO NOTHING`, followed by the referencing row, in one
transaction (`writeWithContent`).

**Sweep** (`content_sweep.ts`): references are foreign keys with `ON DELETE RESTRICT`, and there are
no reference counts, which would be a hot row when a class copies one template and would drift on
any bug. Once a day (first run an hour after start) the API deletes contents older than one day
that no version or configuration refers to, in batches of 1,000, under a Postgres advisory lock so
only one instance sweeps. A reference inserted meanwhile locks its content row, so RESTRICT keeps
it; if the sweep wins, the writer's foreign key check fails and the write is retried once. The
sweep logs the rows and bytes freed; it deduplicates nothing, since that happens on write. The same
instance then deletes expired sessions and account tokens, also in
batches of 1,000 (`daily_sweep.ts`).

## Rate limits

Counted in the API's memory (`throttle.ts`), per minute and per hour. IP addresses are counted only
as an HMAC of their network (IPv6 by /64) with a secret that lives in memory and changes daily.
Limits are generous, since a whole class often shares one address. A refused request gets 429 with
`Retry-After`.

| What                             | Key          | Per minute | Per hour | Counts   |
| -------------------------------- | ------------ | ---------- | -------- | -------- |
| Login                            | account name | 5          | 30       | failures |
| Login                            | IP           | 60         | 600      | failures |
| Sign-up                          | IP           | 10         | 60       | requests |
| Email change, forgotten password | account      | 2          | 6        | requests |
| Email change, forgotten password | IP           | 10         | 60       | requests |
| Reset with a code                | IP           | 60         | 600      | requests |
| Class code lookup                | IP           | 30         | 300      | requests |
| Member login                     | member       | 5          | 30       | failures |
| Member login                     | group        | 60         | 600      | failures |
| Program and configuration writes | user         | 60         | 1,500    | requests |

Program bodies are limited to 2 MiB.

## API routes

| Route                                                                | Does                                                       |
| -------------------------------------------------------------------- | ---------------------------------------------------------- |
| `GET /api/account/me`                                                | the session's user or `null`                               |
| `POST /api/account/signup`, `login`, `logout`                        | sign up, log in (`remember`), log out                      |
| `POST /api/account/email`, `verify`                                  | set the email and send the link; confirm it                |
| `POST /api/account/password`                                         | change the password                                        |
| `POST /api/account/forgot`, `reset`                                  | send the reset mail; reset with the code or the link token |
| `DELETE /api/account`                                                | delete the account                                         |
| `GET`/`POST /api/programs`                                           | list own programs and templates; create a program          |
| `GET`/`PATCH`/`DELETE /api/programs/:id`                             | open; rename; delete                                       |
| `PUT /api/programs/:id/draft`                                        | autosave                                                   |
| `POST /api/programs/:id/copy`                                        | copy an own program, a template or a member's program      |
| `GET`/`POST /api/programs/:id/versions`, `GET …/:versionId`          | list, add and open versions                                |
| `GET`/`PUT /api/configurations`, `PATCH`/`DELETE …/:id`              | list (with templates), save, rename, delete                |
| `GET`/`POST /api/groups`, `GET`/`PATCH`/`DELETE …/:id`               | the teacher's groups                                       |
| `POST /api/groups/:id/members`, `…/members/:memberId/reset`          | add members; replace a card                                |
| `GET /api/groups/:id/cards`                                          | the cards to print (`?member=` for one)                    |
| `DELETE …/members/:memberId`, `GET …/members/:memberId/programs`     | remove a member; read their programs                       |
| `PUT`/`DELETE /api/groups/:id/programs/:programId`                   | offer or withdraw a program template                       |
| `PUT`/`DELETE /api/groups/:id/configurations/:configurationId`       | offer or withdraw a configuration template                 |
| `GET /api/programs/:id/groups`, `GET /api/configurations/:id/groups` | the groups an item is offered to                           |
| `GET /api/class/:code`, `POST /api/class/login`                      | a group's name and nicknames; member login                 |

Errors are `{rc: 'error', code}` with an `AccountErrorCode` from the protocol.

## Data model

| Table                                              | Holds                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `users`                                            | own accounts and group members; unique account names through two partial unique indexes |
| `user_groups`, `used_class_codes`                  | groups with owner, class code, optional robot and access right; every code ever issued  |
| `sessions`                                         | token hash, user, kind, persistence, expiry                                             |
| `account_tokens`                                   | verify and reset tokens: token hash, code hash, address, attempts, expiry               |
| `contents`                                         | canonical program and configuration contents by hash                                    |
| `programs`, `program_versions`                     | named programs with their draft and revision; versions pointing to contents             |
| `configurations`                                   | named configurations pointing to contents                                               |
| `user_group_programs`, `user_group_configurations` | templates offered to groups                                                             |
| `program_shares`                                   | shares between users, filled by the legacy migrator; no route reads it yet              |

## Deployment

- **Reverse proxy**: see `apps/web/docker/nginx.conf` (and `apps/web/docker/nginx_security_headers.conf`)
  for the production Nginx configuration. The proxy must pass the browser's `Host` (including port,
  i.e. `$http_host`) through, or every POST fails the `Origin` check (Vite's dev proxy uses `changeOrigin: false`), set `TRUST_PROXY` to the proxy's IP/CIDR so rate limits see the
  client's address, proxy `/rest/*` with `proxy_read_timeout` above 300 s, allow 3 MiB bodies on
  `/api/*`, and send `Content-Security-Policy` (including `'wasm-unsafe-eval'` for Pybricks WASM and
  `frame-ancestors 'none'`), `Strict-Transport-Security`, `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and `Permissions-Policy`.
- **SPA paths**: `/privacy`, `/verify`, `/reset` and `/join/<class code>` are pages of the web app,
  read once at startup in `start_app.tsx`; the web server must answer them with `index.html`.
  `/privacy`, `/verify` and `/reset` are small standalone pages that don't load the lab.
- **Picture key**: `EDU_LAB_PICTURE_KEY` (32 bytes, base64: `openssl rand -base64 32`); without
  it, the server creates `apps/api/.local-data/picture.key` on first start. Keep it out of the
  database's backups, but don't lose it: without it, every member needs a new card.
- **Plain HTTP test deployments**: `COOKIE_SECURE=false` drops `Secure` from the cookie. Browsers
  treat `http://localhost` as secure, so development needs no setting.
- **Mail**: `config/mail.json` (see `config/mail.example.json`; override the path with
  `EDU_LAB_MAIL_CONFIG`) sets the SMTP server, the from address, and the environment variable
  holding the password; mail links point to `EDU_LAB_PUBLIC_BASE_URL`. Without it, the server logs
  mails; the dev server also appends them to `apps/api/.local-data/dev_mail.log`. The texts are the
  `MAIL_*` messages in the language of the request's `Accept-Language`.
- **Chat buddy**: `access: "login"` in `config/chat.json` offers the chat to logged-in users only,
  own accounts and group members alike.

## Legacy migration

`pnpm run migrate:legacy` imports users and their programs:

- an activated legacy account with an email counts as verified;
- the legacy "I am younger than 16" box (column `YOUNGER_THEN_14`, despite its name) asked for the
  parents' address, so a migrated account counts as 16 or older exactly when it wasn't ticked;
- legacy salted SHA-1 passwords are wrapped and upgraded to scrypt at the first login;
- each program becomes a `programs` row, its content, and one `import` version;
- only programs and configurations of the robots EDU Lab launches with or plans to
  (`MIGRATED_ROBOTS` in `apps/api/src/cli/migrate_legacy_db.ts`) are migrated; the report counts
  the others per robot;
- groups, their members and the members' programs are skipped and counted in the report.

## Storage estimate

All versions are kept. For a 45-minute session, assuming a program growing to about 30 blocks and
≈ 25 runs, 70 % of them changed:

- ≈ 18 versions; each costs ≈ 150 B for its row and indexes, plus ≈ 1.3 KB of gzipped content
  unless that content is already stored.
- **Deduplication** happens on every write: a version whose canonical content any user has stored
  before only references the existing `contents` row. Within a class working on the same task, the
  early steps and the common solutions collide across students, as do template copies, duplicates
  and restores. Plausibly 20–40 % of versions need no new content.
- Per session: ≈ 27 KB without deduplication, ≈ 17–21 KB with 20–40 % of contents reused.
- Per active student and year (30 sessions): ≈ 0.8 MB without deduplication, ≈ 0.5–0.65 MB with it.

| Active students | Growth per year (without / with deduplication) | After 3 years    | Storage cost per month after 3 years (€0.10–0.25 per GB, ×2 for backups) |
| --------------- | ---------------------------------------------- | ---------------- | ------------------------------------------------------------------------ |
| 1,000           | 0.8 GB / 0.5–0.65 GB                           | 2.4 / 1.5–1.9 GB | < €1.50                                                                  |
| 50,000          | 40 GB / 25–32 GB                               | 120 / 75–96 GB   | €24–60 / €15–48                                                          |
| 200,000         | 160 GB / 100–128 GB                            | 480 / 300–384 GB | €96–240 / €60–192                                                        |

The real reuse ratio, which replaces the 20–40 % guess, can be read from the database: compare the
number of references (rows of `program_versions` and `configurations`) with the number of distinct
content hashes among them. That includes template copies, which reference the original's content
directly. For a trend, count a reference as new content if it is the earliest one to its hash, and
group by its `created_at`; weighting each hash by its gzipped size gives the bytes saved. The
numbers describe the data still stored, so versions of deleted programs no longer count.

Autosave adds write load, not storage: about one write every 20 s per active user, ≈ 250 writes/s at
5,000 concurrent users.

## Data protection

- The privacy page (`/privacy`) lists what is stored: accounts, programs and their versions,
  nicknames, the login cookie, and the recent class codes kept in the browser. Its controller, retention and rights sections are placeholders
  for the operator to complete.
- Members of a group need no real name and no email. Own accounts under 16 may give only their
  parents' address, which the parents confirm; the "16 or older" box is a self-declaration.
- Deleting an account, member or group removes its rows; the daily sweep removes the contents left
  without references.
- The DPIA for accounts is still to be written; `docs/plans/ai_chat_buddy_dpia.md` is the template.
