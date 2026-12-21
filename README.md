# Vault

Zero-knowledge encrypted credentials and TOTP vault with a Rust (`axum` + `rusqlite` SQLite) storage server and a Next.js 16 + Ashy UI frontend.

## Features

- **Zero-knowledge encrypted storage:** All encryption, decryption, and TOTP generation happen strictly in the browser. The Rust server stores only the opaque encrypted blob, KDF parameters, a server-issued gate seed, and `SHA-256(gate_proof)` in SQLite.
- **Brute-force resistant key derivation:** Uses memory-hard **Argon2id** (WebAssembly in a CSP-isolated Web Worker so the UI stays responsive) tuned so a 10-12 character passphrase is strong against offline attacks:
  - Standard: `64 MiB` / `8` passes (~0.5-1s)
  - **Strong (default):** `128 MiB` / `14` passes (~1-2.5s)
  - Paranoid: `256 MiB` / `16` passes (~2.5-5s)
- **Server-gated vault lifecycle:**
  1. **First-time initialization:** The server issues a fresh 32-byte random `gate_seed`. The browser generates an empty vault template, derives two HKDF-SHA256 domain-separated non-extractable keys (`encKey` for AES-256-GCM and `gateKey` for HMAC-SHA256), encrypts the vault blob with KDF-bound AAD, computes `gate_proof = HMAC-SHA256(gateKey, gate_seed)`, and uploads both. The server stores only `SHA-256(gate_proof)`.
  2. **Unlock & mutations:** On every subsequent load, the server provides `kdf_salt`, `kdf_params`, and `gate_seed` (never the ciphertext). The browser derives `gate_proof` from the user's passphrase; only after constant-time verification does the server return the encrypted blob or accept updates, rekeys, revision fetches, or a vault reset.
  3. **Reset protection:** Without the current passphrase, the vault cannot be edited, overwritten, or reset through the API. Repeated invalid attempts trigger persistent progressive rate-limit lockouts in SQLite.
- **Strictly separate stores:**
  - **Credentials (`/credentials`):** Store logins, passwords (with built-in CSPRNG password generator), URLs, tags, and notes.
  - **Authenticator (`/authenticator`):** Store Base32 TOTP secrets (with `otpauth://totp/...` URI import and export) and generate live RFC 6238 verification codes (`SHA-1` / `SHA-256` / `SHA-512`, `6` or `8` digits, configurable period) with countdown progress bars.
- **Encrypted backups & revisions:** Every save archives the previous encrypted blob as a server revision snapshot (restorable in Settings), plus manual `.encrypted.json` export and import.

## Architecture

```
Browser (Next.js + Ashy UI)               Rust Backend (Axum + SQLite)
───────────────────────────               ────────────────────────────
Passphrase
  └─ Argon2id (Web Worker WASM)
       └─ Master Key (wiped after HKDF)
            ├─ HKDF("enc")  ─▶ AES-256-GCM ──▶ opaque encrypted_blob ──▶ SQLite
            └─ HKDF("gate") ─▶ HMAC(seed)  ──▶ gate_proof ─────────────▶ SHA-256 == stored_hash
```

- Plaintext keys and decrypted entries exist **only in browser memory** and are cleared on lock, idle auto-lock, or page reload.
- The Next.js `/api/*` route handler allowlists Vault endpoints and proxies requests to the internal Rust server (`BACKEND_URL`), attaching the server-only `VAULT_API_TOKEN` while requiring `X-Proxy-Secret` from your TLS reverse proxy.

## Production Server Install

### Quick Start (Linux + Docker + Aegis / Reverse Proxy)

Install the prebuilt Docker Compose release (`ghcr.io/noblephox/vault-backend` + `ghcr.io/noblephox/vault-web`) into `/opt/vault` with SHA-256 verification and an auto-generated `VAULT_API_TOKEN`:

```bash
curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
  | sudo bash
```

Then enroll Vault in [Aegis](https://github.com/noblephox/aegis) (or your TLS reverse proxy):

```bash
sudo aegis projects add vault \
  --host vault.example.com \
  --upstream 127.0.0.1:3300 \
  --auth mtls \
  --groups admins
```

Copy the printed `PROXY_SECRET` (and `AUTH_MODE` / `AUTH_LOGIN_URL` if using SSO) into `/opt/vault/.env`, then start Vault:

```bash
sudo docker compose -f /opt/vault/docker-compose.yml up -d
```

### Bare-Metal `vault-server` Binary (Optional)

To install the static `vault-server` Linux binary (`amd64` / `arm64`) as a hardened `systemd` unit (`vault-server.service` on `127.0.0.1:18080`, data in `/var/lib/vault/vault.db` mode `0700`):

```bash
curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
  | sudo bash -s -- --binary
```

### Upgrading & Backups

- **Upgrade:** Re-run `install.sh` (preserves `/opt/vault/.env`) or bump `IMAGE_TAG` in `/opt/vault/.env` and run `sudo docker compose -f /opt/vault/docker-compose.yml pull && sudo docker compose -f /opt/vault/docker-compose.yml up -d`.
- **Backup:** Use **Settings → Export encrypted backup** in the UI, or snapshot the `vault_data` Docker volume (`/data/vault.db` is strictly encrypted ciphertext; if mounting a host directory at `/data`, own it as `10001:10001` mode `0700`).

### Release Assets

Every GitHub Release publishes:
- `vault-server-linux-amd64.tar.gz` and `vault-server-linux-arm64.tar.gz` (static musl binaries)
- `install.sh`, `docker-compose.yml`, `env.example`, and `SHA256SUMS`
- Multi-arch (`linux/amd64`, `linux/arm64`) container images: `ghcr.io/noblephox/vault-backend` and `ghcr.io/noblephox/vault-web`

## Local Development

### 1. Start the Rust backend

```bash
cd backend
VAULT_BIND=127.0.0.1:8080 VAULT_DB_PATH=../data/vault.db cargo run
```

### 2. Start the Next.js frontend

```bash
cd web
npm install
BACKEND_URL=http://127.0.0.1:8080 npm run dev
```

Open `http://127.0.0.1:3000`.

### Local Docker Build from Source

```bash
docker compose -f deploy/compose.dev.yml up -d --build
```

## Testing & Verification

```bash
# Rust backend format, clippy & tests
cd backend
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked

# Next.js frontend typecheck, lint, unit tests & production build
cd web
npm run typecheck
npm run lint
npm test
npm run palette:check
npm run studio:check
NEXT_DIST_DIR=.next-check npx next build && rm -rf .next-check
```

## License

MIT — see [LICENSE](./LICENSE).
