# Production Deployment Guide

This guide describes how to run EDU Lab in production on a single host with `podman compose`
(the same `compose.yaml` also works with `docker compose`).

## Architecture

All four services run in separate containers so that each keeps its own security boundary,
lifecycle, and scaling profile:

```mermaid
flowchart LR
    Browser["Browser"] -->|HTTPS| Proxy["Host TLS Proxy\n(Nginx / Caddy / Traefik)"]
    Proxy -->|"HTTP :8080"| Web["web\n(unprivileged Nginx)"]
    Web -->|"/api/, /rest/"| Api["api\n(Fastify + Node 24)"]
    Api -->|"app network"| Db["db\n(PostgreSQL 17)"]
    Api -->|"compiler network\n(internal: true)"| Compiler["compiler\n(Arm + AVR toolchains)"]
```

| Container  | Dockerfile / Image                        | Network(s)                    | Responsibility                                                                                                            |
| :--------- | :---------------------------------------- | :---------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| `web`      | `apps/web/docker/Dockerfile`              | `app`                         | Serves `apps/web/dist`, applies security headers and edge rate limits, proxies `/api/` and `/rest/` to `api:3000`.        |
| `api`      | `apps/api/docker/Dockerfile`              | `app`, `compiler`             | Handles REST API, accounts, sessions, database migrations, MicroPython HEX merging, and robot token-daemon pairing.       |
| `db`       | `docker.io/library/postgres:17`           | `app`                         | Stores accounts, groups, programs, and sessions in the `pgdata` volume.                                                   |
| `compiler` | `apps/compiler_workers/docker/Dockerfile` | `compiler` (`internal: true`) | Rootless, read-only container with no internet access or secrets; compiles C++ programs for Calliope mini and AVR boards. |

> **Why separate?** The `compiler` container runs native C++ toolchains on user-editable code, so it
> must never share a container or network secrets with `api` or `db`. `db` stays on the official
> PostgreSQL image so restarts and upgrades of `api` do not affect storage.

## Prerequisites

- **Podman** with `podman compose` (or Docker Engine with `docker compose`).
- A reverse proxy on the host (Nginx, Caddy, or Traefik) terminating **HTTPS** and forwarding to
  `http://127.0.0.1:8080`. WebUSB, WebHID, WebSerial, and WebBluetooth require a secure context
  (HTTPS or `localhost`).

## 1. Configure Environment Variables

Create `.env` based on `.env.example` filling in freshly generated secrets:

```bash
sed -e "s@^\(POSTGRES_PASSWORD\)=.*\$@\1=$(openssl rand -hex 24)@" \
    -e "s@^\(COMPILER_WORKER_SECRET\)=.*\$@\1=$(openssl rand -hex 24)@" \
    -e "s@^\(EDU_LAB_PICTURE_KEY\)=.*\$@\1=$(openssl rand -base64 32)@" \
    .env.example > .env
```

Review the remaining variables in `.env`:

- `EDU_LAB_PUBLIC_BASE_URL`: external HTTPS URL (e.g. `https://lab.example.org`).
- `TRUST_PROXY`: set to `1` when only the `web` container proxies requests to `api`, or `2` (or
  the proxy IP/CIDR list) when a host TLS proxy sits in front of `web`. Do **not** set
  `TRUST_PROXY=true` behind a proxy that appends to `X-Forwarded-For`.
- `COOKIE_SECURE`: keep `true` in production over HTTPS. Set `false` only for plain-HTTP testing
  on a non-`localhost` host.
- `EDU_LAB_DISABLE_MAIL`: defaults to `true` so the stack starts without SMTP. To enable email
  verification and password resets, set `EDU_LAB_DISABLE_MAIL=false` and mount `config/mail.json`
  (see `config/mail.example.json`) into the `api` container.
- `EDU_LAB_BIND_ADDR` / `EDU_LAB_HTTP_PORT`: defaults to `127.0.0.1:8080`. Keep loopback binding
  when a host TLS proxy sits in front of `web`.

## 2. Build and Start the Stack

From the repository root:

```bash
podman compose up -d --build
```

The first build compiles the frontend bundle and installs the Arm GNU and AVR toolchains inside the
`compiler` image, so it takes several minutes. Subsequent rebuilds reuse cached layers.

Check container status and logs:

```bash
podman compose ps
podman compose logs -f api compiler web db
```

The `api` container automatically applies pending Drizzle SQL migrations to PostgreSQL on startup.

## 3. Configure the Host TLS Proxy

Point your host reverse proxy (for `lab.example.org`) at `http://127.0.0.1:8080` and preserve
standard forwarding headers (`Host`, `X-Forwarded-For`, `X-Forwarded-Proto`). Reference rules for
the container Nginx (rate limits, security headers, and the 320 s timeout / disabled buffering on
`/rest/`) live in:

- [apps/web/docker/nginx.conf](../apps/web/docker/nginx.conf)
- [apps/web/docker/nginx_security_headers.conf](../apps/web/docker/nginx_security_headers.conf)

Notice that `/rest/pushcmd` holds long-polling connections open for up to 300 s, so the outer proxy
must also allow at least `320s` read timeout on `/rest/`.

> **Shortcut:** If your host already runs Nginx and you prefer not to run the `web` container, you
> can serve `apps/web/dist` directly from the host Nginx and proxy `/api/` and `/rest/` to the
> `api` container (publishing `127.0.0.1:3000:3000` on `api`).

## 4. Customizing Deployment Configs

To override `config/platforms.json`, `config/chat.json`, or `config/mail.json` without rebuilding
images, mount them read-only in `compose.yaml` (or a `compose.override.yaml`):

```yaml
services:
  api:
    volumes:
      - ./config/platforms.json:/repo/config/platforms.json:ro,Z
      - ./config/mail.json:/repo/config/mail.json:ro,Z
      - ./config/chat.json:/repo/config/chat.json:ro,Z
    environment:
      EDU_LAB_DISABLE_MAIL: 'false'
  web:
    volumes:
      - ./config/platforms.json:/usr/share/nginx/html/platforms.json:ro,Z
```

Note that `config/platforms.json` is served directly by `web` and read by `api` at startup.

## 5. Operations

### Updating

```bash
podman compose build
podman compose up -d
```

### Backups

All user data (accounts, groups, programs, versions, and configs) lives in the PostgreSQL database
(`edulab_pgdata`). Do not copy the raw volume while PostgreSQL is running; use logical dumps in
Postgres's compressed custom format (`-Fc`) instead.

Save a backup script (e.g. `~/.local/bin/edulab-backup.sh`, marked executable with `chmod +x`):

```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${HOME}/backups/edulab"
PROJECT_DIR="/path/to/edu-lab"
mkdir -p "$BACKUP_DIR"

TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="${BACKUP_DIR}/edulab-${TIMESTAMP}.dump"

podman compose -f "${PROJECT_DIR}/compose.yaml" exec -T db \
  pg_dump -U "${POSTGRES_USER:-edulab}" -d "${POSTGRES_DB:-edulab}" -Fc > "$OUT"

# Keep the last 14 days locally.
find "$BACKUP_DIR" -name 'edulab-*.dump' -mtime +14 -delete
```

Schedule it daily with a systemd user timer (which works cleanly with rootless Podman):

```ini
# ~/.config/systemd/user/edulab-backup.service
[Unit]
Description=EDU Lab PostgreSQL backup

[Service]
Type=oneshot
ExecStart=%h/.local/bin/edulab-backup.sh
```

```ini
# ~/.config/systemd/user/edulab-backup.timer
[Unit]
Description=Run EDU Lab backup daily

[Timer]
OnCalendar=daily
Persistent=true

[Install]
WantedBy=timers.target
```

Enable the timer and allow user services to run when logged out:

```bash
systemctl --user daemon-reload
systemctl --user enable --now edulab-backup.timer
loginctl enable-linger "$USER"
```

- Copy the dumps off-host (encrypted) with a tool such as `restic`, `borg`, or `rclone`.
- Store `.env` (especially `EDU_LAB_PICTURE_KEY`) separately from database backups so picture
  passwords remain decryptable after a restore.
- Periodically verify restores against a throwaway PostgreSQL container:

```bash
podman compose exec -T db \
  pg_restore -U "${POSTGRES_USER:-edulab}" -d "${POSTGRES_DB:-edulab}" \
  --clean --if-exists < edulab-YYYYMMDDTHHMMSSZ.dump
```

### Scaling Compiler Workers

Each `compiler` container serializes C++ builds (`MAX_PARALLEL = 1`). For concurrent student
compiles, run multiple replicas with `podman compose up -d --scale compiler=N` (containers are named
`edulab-compiler-1`, `edulab-compiler-2`, …) and point `COMPILER_WORKER_URL` at an internal
round-robin alias.

The `api` container currently holds in-memory state (rate limiters, `scrypt` queue, and robot
token-daemon pairing), so keep `api` at **1 replica**.

### Stopping

```bash
podman compose down        # keeps the pgdata volume
podman compose down -v     # removes volumes too (destroys database data!)
```
