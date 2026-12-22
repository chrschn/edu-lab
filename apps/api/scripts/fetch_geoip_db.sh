#!/usr/bin/env bash
# Fetches the unified IPv4 + IPv6 user-country MMDB from sapics/ip-location-db GitHub Releases
# and verifies its SHA-256 checksum before moving it into place.
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DEST_FILE="${1:-${SCRIPT_DIR}/../resources/geoip/user-country.mmdb}"
DEST_DIR=$(dirname "$DEST_FILE")
BASE_URL="https://github.com/sapics/ip-location-db/releases"
FILE_URL="${BASE_URL}/download/latest/user-country.mmdb"
SUM_URL="${BASE_URL}/download/checksum/user-country.mmdb.sha256"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

curl -fsSL -o "${TMP_DIR}/user-country.mmdb" "$FILE_URL"
curl -fsSL -o "${TMP_DIR}/user-country.mmdb.sha256" "$SUM_URL"
(cd "$TMP_DIR" && sha256sum --check user-country.mmdb.sha256)

mkdir -p "$DEST_DIR"
mv "${TMP_DIR}/user-country.mmdb" "$DEST_FILE"
echo "Fetched ${DEST_FILE}"
