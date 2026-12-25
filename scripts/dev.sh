#!/usr/bin/env bash
set -euo pipefail

# Runs Vault from source for local development: scripts/dev.sh backend|web
# Settings come from local.env (copy local.env.example). A variable that is
# already set in the environment wins. Production never reads local.env.

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [ -f local.env ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      name="${BASH_REMATCH[1]}"
      if [ -z "${!name+set}" ]; then
        export "$name=${BASH_REMATCH[2]}"
      fi
    fi
  done < local.env
fi

case "${1:-}" in
  backend) exec cargo run --locked --manifest-path backend/Cargo.toml ;;
  web) cd web && exec npm run dev ;;
  *)
    echo "usage: scripts/dev.sh backend|web" >&2
    exit 2
    ;;
esac
