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
- `TRUST_PROXY`: keep `1` when using the `web` container (`web` rewrites `$remote_addr` via
  `ngx_http_realip_module` when `EDULAB_REAL_IP_FROM` is set, so `api` only ever trusts 1 hop). Do
  **not** set `TRUST_PROXY=true` behind a proxy that appends to `X-Forwarded-For`.
- `EDULAB_REAL_IP_FROM`: comma- or space-separated IP/CIDR list of the outer TLS reverse proxy
  (e.g. host Apache/Nginx/Caddy) whose `X-Forwarded-For` header the `web` container should trust.
  When unset, `web` ignores incoming `X-Forwarded-For` headers (fail-closed). To find the exact
  source IP that `web` sees, send one request through your outer proxy and inspect
  `podman compose logs web` (or narrow from the `app` network gateway reported by
  `podman network inspect <project>_app --format '{{range .Subnets}}{{.Gateway}} {{end}}'`).
  Prefer that single IP over a wide CIDR.
- `COOKIE_SECURE`: keep `true` in production over HTTPS. Set `false` only for plain-HTTP testing
  on a non-`localhost` host.
- `EDU_LAB_DISABLE_MAIL`: defaults to `true` so the stack starts without SMTP. To enable email
  verification and password resets, set `EDU_LAB_DISABLE_MAIL=false` and mount `config/mail.json`
  (see `config/mail.example.json`) into the `api` container.
- `EDU_LAB_GEOIP_MMDB`: defaults to `/data/geoip/user-country.mmdb` in `compose.yaml` (backed by
  the small writable `geoip` volume). The `api` container ships a build-time seed database and
  refreshes it weekly in-process from `sapics/ip-location-db` GitHub Releases with SHA-256
  verification, atomically replacing the file only on success.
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

## 4. Customizing Deployment Configs and Legal Pages

To override `config/platforms.json`, `config/features.json`, `config/chat.json`, or `config/mail.json`—and to provide your operator-specific `/privacy` and `/imprint` pages (`config/privacy.md` and `config/imprint.md`, adapted from `docs/legal/privacy.example.md` and `docs/legal/imprint.example.md`)—without rebuilding
images, mount them read-only in a `compose.override.yaml` next to `compose.yaml` (preserved across
CI/CD deploys and loaded automatically by `edulab-deploy`):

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
      - ./config/features.json:/usr/share/nginx/html/features.json:ro,Z
      - ./config/privacy.md:/usr/share/nginx/html/privacy.md:ro,Z
      - ./config/imprint.md:/usr/share/nginx/html/imprint.md:ro,Z
```

Put the corresponding secrets (`EDU_LAB_SMTP_PASSWORD`, matching `passwordEnv` in
`config/mail.example.json`, and `EDU_LAB_MELIOUS_API_KEY` for the AI chat buddy) in `.env`;
`compose.yaml` forwards both into the `api` container.

Note that `config/platforms.json` is served directly by `web` and read by `api` at startup.

### Mail server on the same host

Under rootless Podman with `pasta`, connecting to the host's public IP loops back into the
container's own network namespace (`ECONNREFUSED`). Instead, point `mail.json` at Podman's built-in
host alias and set `tlsServername` so TLS certificate verification still checks the real mail
hostname:

```json
{
  "host": "host.containers.internal",
  "tlsServername": "mail.example.org",
  "port": 587
}
```

Do not use `extra_hosts` with the public hostname for this: Nodemailer resolves normal DNS names
with `dns.resolve4`/`dns.resolve6`, which bypass `/etc/hosts`. Because `host.containers.internal`
has no public DNS record, Nodemailer falls back to `dns.lookup` and reads `/etc/hosts`. If
`tlsServername` is omitted, Nodemailer verifies the certificate against `host`.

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
export XDG_RUNTIME_DIR=/run/user/$(id -u)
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

## 6. CI/CD: Dev and Prod Instances (GitHub Actions)

The repository includes two GitHub Actions workflows and a forced-command SSH deploy script:

- [`.github/workflows/deploy_dev.yml`](../.github/workflows/deploy_dev.yml) — on every push to
  `main`, builds `api`, `web`, and (when its inputs change) `compiler`, tags them with
  `sha-<short>` and `dev`, pushes them to GitHub Container Registry (GHCR), and deploys to the dev
  instance.
- [`.github/workflows/promote_prod.yml`](../.github/workflows/promote_prod.yml) — manual
  `workflow_dispatch` (gated by the `prod` GitHub Environment). Retags the currently running dev
  `sha-<short>` images as `prod` in GHCR (no rebuild) and deploys them to the prod instance.
- [`deploy/edulab_deploy.sh`](../deploy/edulab_deploy.sh) — installed as a root-owned forced SSH
  command so GitHub can only trigger `dev <sha>`, `prod <sha>`, or `current-dev`.

### One-time Linux host setup

1. **Create an unprivileged deploy user** (no sudo, no root) and enable lingering so rootless Podman
   stays running after logout/reboot:

   ```bash
   sudo useradd -m -s /bin/bash edulab-deploy
   sudo loginctl enable-linger edulab-deploy
   sudo -u edulab-deploy XDG_RUNTIME_DIR=/run/user/$(id -u edulab-deploy) \
     systemctl --user enable --now podman.socket podman-restart.service
   ```

   `podman.socket` is required when `podman compose` delegates to `docker-compose`, and
   `podman-restart.service` starts all `restart: always` containers automatically after a reboot.

2. **Install the forced-command deploy script** (root-owned so the deploy user cannot modify it):

   ```bash
   sudo install -o root -g root -m 0755 deploy/edulab_deploy.sh /usr/local/bin/edulab-deploy
   ```

3. **Create the two stack directories** and create separate `.env` files with distinct secrets
   (`compose.yaml` is synced automatically on every deploy from the matching commit):

   ```bash
   sudo mkdir -p /srv/edulab-dev /srv/edulab-prod
   sudo chown edulab-deploy:edulab-deploy /srv/edulab-dev /srv/edulab-prod
   ```

   In `/srv/edulab-dev/.env`:

   ```env
   COMPOSE_PROJECT_NAME=edulab-dev
   EDULAB_IMAGE_REGISTRY=ghcr.io/<owner>
   EDU_LAB_PUBLIC_BASE_URL=https://dev.example.org
   EDU_LAB_HTTP_PORT=8081
   TRUST_PROXY=1
   EDULAB_REAL_IP_FROM=10.89.0.0/16
   # Optional: enable AI chat evaluation logging, 16+ consent gate, and top-bar warning badge
   # EDU_LAB_CHAT_DEBUG=true
   # EDU_LAB_PRODUCTION_URL=https://lab.example.org
   # + freshly generated POSTGRES_PASSWORD, COMPILER_WORKER_SECRET, EDU_LAB_PICTURE_KEY
   ```

   In `/srv/edulab-prod/.env`:

   ```env
   COMPOSE_PROJECT_NAME=edulab-prod
   EDULAB_IMAGE_REGISTRY=ghcr.io/<owner>
   EDU_LAB_PUBLIC_BASE_URL=https://lab.example.org
   EDU_LAB_HTTP_PORT=8080
   TRUST_PROXY=1
   EDULAB_REAL_IP_FROM=10.89.0.0/16
   # + freshly generated POSTGRES_PASSWORD, COMPILER_WORKER_SECRET, EDU_LAB_PICTURE_KEY
   ```

4. **Log in to GHCR** (only needed if the GHCR packages are private) as `edulab-deploy` using a
   read-only GitHub PAT with `read:packages`:

   ```bash
   sudo -u edulab-deploy sh -c 'mkdir -p ~/.docker && chmod 700 ~/.docker && \
     podman login --authfile ~/.docker/config.json ghcr.io -u <github-username> && \
     chmod 600 ~/.docker/config.json'
   ```

   Writing to `~/.docker/config.json` persists across reboots and ensures `docker-compose` sends
   the token when pulling through the Podman socket. (Fine-grained PATs do not support GHCR yet;
   use a classic PAT with only `read:packages`, or make the packages public.)

5. **Generate a dedicated SSH deploy key** (no passphrase) and restrict it in
   `~edulab-deploy/.ssh/authorized_keys`:

   ```bash
   ssh-keygen -t ed25519 -N "" -C "github-actions-edulab" -f /tmp/edulab_deploy_key
   sudo install -o edulab-deploy -g edulab-deploy -m 700 -d /home/edulab-deploy/.ssh
   echo 'command="/usr/local/bin/edulab-deploy",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty '"$(cat /tmp/edulab_deploy_key.pub)" \
     | sudo tee -a /home/edulab-deploy/.ssh/authorized_keys
   sudo chown edulab-deploy:edulab-deploy /home/edulab-deploy/.ssh/authorized_keys
   sudo chmod 600 /home/edulab-deploy/.ssh/authorized_keys
   ```

6. **Configure GitHub Environments, Secrets & Variables:**
   - Under **Settings → Environments**, create `dev` and `prod` (and enable **Required reviewers**
     on `prod`).
   - Store the deploy secrets in **each environment** (GitHub resolves environment secrets before
     repository secrets, so `dev` and `prod` can use completely different hosts or keys, if
     required):
     - `DEPLOY_HOST`: server hostname or IP
     - `DEPLOY_PORT`: optional SSH port (defaults to `22` if unset)
     - `DEPLOY_USER`: `edulab-deploy`
     - `DEPLOY_SSH_KEY`: contents of `/tmp/edulab_deploy_key` (then delete `/tmp/edulab_deploy_key`)
     - `DEPLOY_KNOWN_HOSTS`: output of `ssh-keyscan -p <port> -t ed25519 <server>`
     - _(Note: if `dev` and `prod` run on separate hosts with different SSH keys, pass the `tag`
       input explicitly to `promote_prod.yml`, since `current-dev` runs inside the `prod`
       environment job.)_
   - Variable (under each environment):
     - `APP_URL`: public URL of that environment (e.g. `https://dev.example.org` for `dev`,
       `https://lab.example.org` for `prod`)

7. **Configure the host TLS proxy** to forward your dev hostname → `http://127.0.0.1:8081` and
   your prod hostname → `http://127.0.0.1:8080`, preserving `Host` (`$http_host`), `X-Forwarded-For`,
   `X-Forwarded-Proto https`, and `proxy_read_timeout 320s; proxy_buffering off;` on `/rest/`.
   On the dev vhost, also add `add_header X-Robots-Tag "noindex, nofollow, noarchive" always;` so
   search engines do not index the test instance.
