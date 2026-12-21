#!/bin/sh
# Generates /etc/nginx/conf.d/00-realip.conf from EDULAB_REAL_IP_FROM (comma- or space-separated
# trusted proxy IPs/CIDRs). When unset, Nginx ignores X-Forwarded-For (fail-closed).
set -eu

CONF="/etc/nginx/conf.d/00-realip.conf"
VALUE="${EDULAB_REAL_IP_FROM:-}"

: > "$CONF"
if [ -z "$VALUE" ]; then
  exit 0
fi

# Split on commas or whitespace and emit only valid IPv4/IPv6 addresses or CIDRs.
ENTRIES=$(printf '%s' "$VALUE" | tr ',' ' ')
for ENTRY in $ENTRIES; do
  case "$ENTRY" in
    *[!0-9a-fA-F.:/]*)
      echo "Invalid EDULAB_REAL_IP_FROM entry: $ENTRY" >&2
      exit 1
      ;;
  esac
  printf 'set_real_ip_from %s;\n' "$ENTRY" >> "$CONF"
done

cat >> "$CONF" <<'EOF'
real_ip_header X-Forwarded-For;
real_ip_recursive on;
EOF
