#!/usr/bin/env bash
# Forced-command SSH entrypoint for GitHub Actions deployments on Debian Trixie.
#
# Install as root (never writable by the deploy user):
#   sudo install -o root -g root -m 0755 deploy/edulab_deploy.sh /usr/local/bin/edulab-deploy
#
# Configure ~/.ssh/authorized_keys for the dedicated unprivileged deploy user:
#   command="/usr/local/bin/edulab-deploy",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA...
#
# Accepted commands (via SSH_ORIGINAL_COMMAND):
#   dev sha-<hex>     Deploy that image tag to /srv/edulab-dev (optional compose.yaml on stdin)
#   prod sha-<hex>    Deploy that image tag to /srv/edulab-prod (optional compose.yaml on stdin)
#   current-dev       Print the image tag currently deployed to dev
set -euo pipefail

CMD="${SSH_ORIGINAL_COMMAND:-}"
DEV_DIR="${EDULAB_DEV_DIR:-/srv/edulab-dev}"
PROD_DIR="${EDULAB_PROD_DIR:-/srv/edulab-prod}"
LOCK_FILE="${XDG_RUNTIME_DIR:-/tmp}/edulab-deploy.lock"

read -r ACTION TAG EXTRA <<<"$CMD" || true
if [[ -n "${EXTRA:-}" ]]; then
  echo "Rejected command: too many arguments" >&2
  exit 2
fi

case "${ACTION:-}" in
  current-dev)
    if [[ -n "${TAG:-}" ]]; then
      echo "Rejected command: unexpected argument" >&2
      exit 2
    fi
    if [[ ! -f "${DEV_DIR}/.deployed_tag" ]]; then
      echo "No deployed dev tag found in ${DEV_DIR}/.deployed_tag" >&2
      exit 1
    fi
    cat "${DEV_DIR}/.deployed_tag"
    ;;
  dev | prod)
    if [[ ! "${TAG:-}" =~ ^sha-[0-9a-f]{7,40}$ ]]; then
      echo "Rejected image tag: ${TAG:-<empty>}" >&2
      exit 2
    fi
    STACK_DIR="$DEV_DIR"
    PROJECT="edulab-dev"
    if [[ "$ACTION" == "prod" ]]; then
      STACK_DIR="$PROD_DIR"
      PROJECT="edulab-prod"
    fi
    if [[ ! -f "${STACK_DIR}/.env" ]]; then
      echo "Missing .env in ${STACK_DIR}" >&2
      exit 1
    fi
    exec 9>"$LOCK_FILE"
    flock -w 300 9
    # If compose.yaml is piped over stdin, validate and atomically replace it before deploying.
    if [[ ! -t 0 ]]; then
      TMP_COMPOSE=$(mktemp "${STACK_DIR}/.compose.yaml.XXXXXX")
      trap 'rm -f "$TMP_COMPOSE"' EXIT
      head -c 65537 > "$TMP_COMPOSE"
      if [[ -s "$TMP_COMPOSE" ]]; then
        if [[ $(wc -c < "$TMP_COMPOSE") -gt 65536 ]]; then
          echo "Rejected compose.yaml: exceeds 64 KiB limit" >&2
          exit 2
        fi
        if ! grep -q '^services:' "$TMP_COMPOSE"; then
          echo "Rejected compose.yaml: missing top-level services block" >&2
          exit 2
        fi
        chmod 0644 "$TMP_COMPOSE"
        mv "$TMP_COMPOSE" "${STACK_DIR}/compose.yaml"
        trap - EXIT
      else
        rm -f "$TMP_COMPOSE"
        trap - EXIT
      fi
    fi
    if [[ ! -f "${STACK_DIR}/compose.yaml" ]]; then
      echo "Missing compose.yaml in ${STACK_DIR}" >&2
      exit 1
    fi
    COMPOSE_ARGS=(-f "${STACK_DIR}/compose.yaml")
    if [[ -f "${STACK_DIR}/compose.override.yaml" ]]; then
      COMPOSE_ARGS+=(-f "${STACK_DIR}/compose.override.yaml")
    fi
    COMPOSE_ARGS+=(--env-file "${STACK_DIR}/.env")
    echo "Deploying ${PROJECT} with EDULAB_IMAGE_TAG=${TAG}..."
    EDULAB_IMAGE_TAG="$TAG" COMPOSE_PROJECT_NAME="$PROJECT" \
      podman compose "${COMPOSE_ARGS[@]}" pull
    EDULAB_IMAGE_TAG="$TAG" COMPOSE_PROJECT_NAME="$PROJECT" \
      podman compose "${COMPOSE_ARGS[@]}" up -d --no-build --remove-orphans
    printf '%s\n' "$TAG" > "${STACK_DIR}/.deployed_tag"
    echo "Deployed ${PROJECT} (${TAG})"
    ;;
  *)
    echo "Rejected command: ${ACTION:-<empty>}" >&2
    exit 2
    ;;
esac
