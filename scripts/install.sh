#!/usr/bin/env bash
set -euo pipefail

# Vault one-line Linux server installer
# Usage (Docker Compose stack, recommended):
#   curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
#     | sudo bash
#
# Usage (bare-metal vault-server binary + systemd unit, without the web app):
#   curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
#     | sudo bash -s -- --binary

REPO="${VAULT_REPO:-noblephox/vault}"
VAULT_VERSION="${VAULT_VERSION:-latest}"
INSTALL_DIR="/opt/vault"
LISTEN_PORT="3300"
PORT_ASKED=0
INSTALL_BINARY=0
SKIP_PULL=0

usage() {
  cat <<'EOF'
Usage: install.sh [options]

Options:
  --version <tag|latest>  Vault release tag to install (default: latest)
  --dir <path>            Install directory for Docker stack (default: /opt/vault)
  --port <port>           Host loopback port for vault-web (default: 3300)
  --skip-pull             Do not run `docker compose pull` during install
  --binary                Install only the storage server, as a static
                          `vault-server` binary + systemd unit, without
                          Docker and without the web app
  -h, --help              Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version)
      if [ $# -lt 2 ]; then
        echo "error: --version requires a value" >&2
        exit 1
      fi
      VAULT_VERSION="$2"
      shift 2
      ;;
    --dir)
      if [ $# -lt 2 ]; then
        echo "error: --dir requires a value" >&2
        exit 1
      fi
      INSTALL_DIR="$2"
      shift 2
      ;;
    --port)
      if [ $# -lt 2 ]; then
        echo "error: --port requires a value" >&2
        exit 1
      fi
      LISTEN_PORT="$2"
      PORT_ASKED=1
      shift 2
      ;;
    --skip-pull)
      SKIP_PULL=1
      shift
      ;;
    --binary)
      INSTALL_BINARY=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "error: install.sh must be run as root (use sudo)" >&2
  exit 1
fi

OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
if [ "$OS" != "linux" ]; then
  echo "error: Vault server installer supports Linux only (detected: $OS)" >&2
  exit 1
fi

if ! printf '%s' "$LISTEN_PORT" | grep -Eq '^[0-9]+$' || [ "$LISTEN_PORT" -lt 1 ] || [ "$LISTEN_PORT" -gt 65535 ]; then
  echo "error: invalid --port: $LISTEN_PORT" >&2
  exit 1
fi

RAW_ARCH="$(uname -m)"
case "$RAW_ARCH" in
  x86_64|amd64) ARCH="amd64" ;;
  aarch64|arm64) ARCH="arm64" ;;
  *)
    echo "error: unsupported architecture: $RAW_ARCH" >&2
    exit 1
    ;;
esac

for bin in curl sha256sum; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "error: required command not found: $bin" >&2
    exit 1
  fi
done

generate_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  elif [ -r /dev/urandom ]; then
    od -An -tx1 -N32 /dev/urandom | tr -d ' \n'
    printf '\n'
  else
    echo "error: neither openssl nor /dev/urandom available to generate secrets" >&2
    exit 1
  fi
}

# The value of a variable in an env file, as Compose and systemd read it: the last one counts.
env_value() {
  sed -nE "s/^[[:space:]]*$1=(.*)/\1/p" "$2" | tail -n 1 | sed -E "s/[[:space:]]*\$//; s/^([\"'])(.*)\1\$/\2/"
}

TMPDIR="$(mktemp -d)"
trap 'rm -rf "$TMPDIR"' EXIT

if [ "$VAULT_VERSION" = "latest" ]; then
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
else
  BASE_URL="https://github.com/${REPO}/releases/download/${VAULT_VERSION}"
fi

echo "==> Fetching SHA256SUMS (${VAULT_VERSION})..."
curl --proto '=https' --tlsv1.2 -fsSL "${BASE_URL}/SHA256SUMS" -o "${TMPDIR}/SHA256SUMS"

verify_file() {
  local name="$1"
  (
    cd "$TMPDIR"
    awk -v f="$name" '$2 == f { found=1; print } END { exit !found }' SHA256SUMS | sha256sum -c -
  )
}

if [ "$INSTALL_BINARY" -eq 1 ]; then
  for bin in tar systemctl; do
    if ! command -v "$bin" >/dev/null 2>&1; then
      echo "error: required command not found for --binary mode: $bin" >&2
      exit 1
    fi
  done

  SERVER_TAR="vault-server-linux-${ARCH}.tar.gz"
  echo "==> Downloading vault-server (${VAULT_VERSION}, linux/${ARCH})..."
  curl --proto '=https' --tlsv1.2 -fsSL "${BASE_URL}/${SERVER_TAR}" -o "${TMPDIR}/${SERVER_TAR}"
  verify_file "$SERVER_TAR"

  tar -C "$TMPDIR" -xzf "${TMPDIR}/${SERVER_TAR}" vault-server
  install -o root -g root -m 0755 "${TMPDIR}/vault-server" /usr/local/bin/vault-server

  if ! getent group vault >/dev/null 2>&1; then
    groupadd --system vault
  fi
  if ! id -u vault >/dev/null 2>&1; then
    useradd --system --gid vault --no-create-home --home-dir /var/lib/vault --shell /usr/sbin/nologin vault
  fi

  install -d -o vault -g vault -m 0700 /var/lib/vault
  install -d -o root  -g vault -m 0750 /etc/vault

  if [ ! -f /etc/vault/server.env ]; then
    TOKEN="$(generate_secret)"
    (
      umask 077
      cat <<EOF > /etc/vault/server.env
VAULT_BIND=127.0.0.1:18080
VAULT_DB_PATH=/var/lib/vault/vault.db
VAULT_API_TOKEN=${TOKEN}
VAULT_MAX_REVISIONS=20
RUST_LOG=vault_server=info,tower_http=warn
EOF
    )
    chown root:vault /etc/vault/server.env
    chmod 0640 /etc/vault/server.env
    echo "==> Created /etc/vault/server.env with a fresh VAULT_API_TOKEN."
  else
    echo "==> Existing /etc/vault/server.env preserved."
  fi

  cat <<'EOF' > /etc/systemd/system/vault-server.service
[Unit]
Description=Vault Zero-Knowledge Encrypted Storage Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=vault
Group=vault
EnvironmentFile=/etc/vault/server.env
ExecStart=/usr/local/bin/vault-server
Restart=on-failure
RestartSec=2s
NoNewPrivileges=true
UMask=0077
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictNamespaces=true
LockPersonality=true
MemoryDenyWriteExecute=true
ReadWritePaths=/var/lib/vault

[Install]
WantedBy=multi-user.target
EOF
  chmod 0644 /etc/systemd/system/vault-server.service

  systemctl daemon-reload
  systemctl enable vault-server.service
  # After many failed starts systemd refuses to try again until told to forget them.
  systemctl reset-failed vault-server.service 2>/dev/null || true
  systemctl restart vault-server.service || true

  # systemd reports a start even when the server ends at once, so ask the server itself.
  # Twice in a row: it is restarted when it fails, and another program may hold its address.
  BIND="$(env_value VAULT_BIND /etc/vault/server.env)"
  BIND="${BIND:-127.0.0.1:8080}"
  echo "==> Waiting for vault-server to answer on ${BIND}..."
  ANSWERS=0
  for _ in $(seq 1 20); do
    sleep 1
    if systemctl is-active --quiet vault-server.service \
      && VAULT_BIND="$BIND" /usr/local/bin/vault-server --healthcheck; then
      ANSWERS=$((ANSWERS + 1))
      if [ "$ANSWERS" -eq 2 ]; then
        break
      fi
    else
      ANSWERS=0
    fi
  done
  if [ "$ANSWERS" -lt 2 ]; then
    echo "" >&2
    echo "error: vault-server is installed but does not run on ${BIND}. To see why:" >&2
    echo "  sudo journalctl -u vault-server.service -n 50" >&2
    exit 1
  fi

  echo ""
  echo "vault-server is installed and running on ${BIND}."
  echo "Version: $(/usr/local/bin/vault-server --version)"
  echo "Env file: /etc/vault/server.env"
  echo ""
  echo "This is only the storage server. It has no page to open: you also need the web app."
  echo "See the --binary section in the README: https://github.com/${REPO}#readme"
  exit 0
fi

echo "==> Downloading Vault Docker Compose release files (${VAULT_VERSION})..."
curl --proto '=https' --tlsv1.2 -fsSL "${BASE_URL}/docker-compose.yml" -o "${TMPDIR}/docker-compose.yml"
curl --proto '=https' --tlsv1.2 -fsSL "${BASE_URL}/env.example" -o "${TMPDIR}/env.example"

echo "==> Verifying SHA-256 checksums..."
verify_file "docker-compose.yml"
verify_file "env.example"

install -d -o root -g root -m 0750 "$INSTALL_DIR"
install -o root -g root -m 0644 "${TMPDIR}/docker-compose.yml" "${INSTALL_DIR}/docker-compose.yml"
install -o root -g root -m 0644 "${TMPDIR}/env.example" "${INSTALL_DIR}/.env.example"

if [ ! -f "${INSTALL_DIR}/.env" ]; then
  API_TOKEN="$(generate_secret)"
  IMAGE_TAG_VALUE="${VAULT_VERSION}"
  (
    umask 077
    cat <<EOF > "${INSTALL_DIR}/.env"
IMAGE_TAG=${IMAGE_TAG_VALUE}
VAULT_LISTEN=127.0.0.1:${LISTEN_PORT}
VAULT_API_TOKEN=${API_TOKEN}
AUTH_MODE=headers
PROXY_SECRET=
EOF
  )
  chown root:root "${INSTALL_DIR}/.env"
  chmod 0600 "${INSTALL_DIR}/.env"
  echo "==> Created ${INSTALL_DIR}/.env (mode 0600) with a generated VAULT_API_TOKEN."
else
  echo "==> Existing ${INSTALL_DIR}/.env preserved."
fi

# An existing .env decides, not the options of this run.
IMAGE_TAG_VALUE="$(env_value IMAGE_TAG "${INSTALL_DIR}/.env")"
IMAGE_TAG_VALUE="${IMAGE_TAG_VALUE:-latest}"
LISTEN_VALUE="$(env_value VAULT_LISTEN "${INSTALL_DIR}/.env")"
ENV_PORT="${LISTEN_VALUE##*:}"
ENV_PORT="${ENV_PORT:-3300}"

if [ "$SKIP_PULL" -eq 0 ] && command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "==> Pulling prebuilt Vault container images..."
  # Pass placeholder values solely to satisfy compose interpolation during `pull`
  # (which only reads IMAGE_TAG from --env-file).
  VAULT_API_TOKEN="pull-placeholder" PROXY_SECRET="pull-placeholder" \
    docker compose -f "${INSTALL_DIR}/docker-compose.yml" --env-file "${INSTALL_DIR}/.env" pull
fi

echo ""
echo "Vault release files are installed in ${INSTALL_DIR}."
if [ "$IMAGE_TAG_VALUE" != "$VAULT_VERSION" ]; then
  echo ""
  echo "NOTE: Vault stays on version ${IMAGE_TAG_VALUE}, not ${VAULT_VERSION}: ${INSTALL_DIR}/.env says so."
  echo "      To change it, set IMAGE_TAG=${VAULT_VERSION} in that file and run this installer again."
fi
if [ "$PORT_ASKED" -eq 1 ] && [ "$ENV_PORT" != "$LISTEN_PORT" ]; then
  echo ""
  echo "NOTE: Vault stays on port ${ENV_PORT}, not ${LISTEN_PORT}: ${INSTALL_DIR}/.env says so."
  echo "      To change it, set VAULT_LISTEN=127.0.0.1:${LISTEN_PORT} in that file."
fi
if ! grep -Eq '^PROXY_SECRET=.+' "${INSTALL_DIR}/.env"; then
  echo ""
  echo "Next steps:"
  echo "  1. Enroll Vault in Aegis (or your reverse proxy):"
  echo "       sudo aegis projects add vault --host vault.example.com --upstream 127.0.0.1:${ENV_PORT} --auth mtls --groups admins"
  echo "  2. Set PROXY_SECRET (and AUTH_MODE if needed) in ${INSTALL_DIR}/.env"
  echo "  3. Start Vault:"
  echo "       sudo docker compose -f ${INSTALL_DIR}/docker-compose.yml up -d"
else
  echo ""
  echo "Start or update Vault with:"
  echo "  sudo docker compose -f ${INSTALL_DIR}/docker-compose.yml up -d"
fi
