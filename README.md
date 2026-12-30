# Vault

Zero-knowledge encrypted credentials and TOTP vault with a Rust (`axum` + `rusqlite` SQLite) storage server and a Next.js 16 + Ashy UI frontend.

## Features

- **Zero-knowledge encrypted storage:** All encryption, decryption, and TOTP generation happen strictly in the browser. The Rust server stores only the opaque encrypted blob, KDF parameters, a server-issued gate seed, and `SHA-256(gate_proof)` in SQLite.
- **Brute-force resistant key derivation:** Uses memory-hard **Argon2id** (WebAssembly in a CSP-isolated Web Worker so the UI stays responsive) so every offline guess is slow. This does not make a weak passphrase strong: use four or more random words. The settings:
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
- **Encrypted backups and snapshots:** Every save keeps the version before it as an encrypted snapshot on the server (restorable in Settings; the latest 20 stay, `VAULT_MAX_REVISIONS`). A new passphrase deletes them. Plus manual `.encrypted.json` export and import.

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
- A hostile server cannot read the vault, but it can hand back an older copy of it.
- The Next.js `/api/*` route handler allowlists Vault endpoints and proxies requests to the internal Rust server (`BACKEND_URL`), attaching the server-only `VAULT_API_TOKEN` while requiring `X-Proxy-Secret` from your TLS reverse proxy.

## Production Server Install

### Quick Start (Linux + Docker + Aegis / Reverse Proxy)

Install the prebuilt Docker Compose release (`ghcr.io/noblephox/vault-backend` + `ghcr.io/noblephox/vault-web`) into `/opt/vault` with SHA-256 verification and an auto-generated `VAULT_API_TOKEN`:

```bash
curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
  | sudo bash
```

Vault needs a reverse proxy in front that has TLS and signs people in. With [Aegis](https://github.com/noblephox/aegis):

```bash
sudo aegis projects add vault \
  --host vault.example.com \
  --upstream 127.0.0.1:3300 \
  --auth mtls \
  --groups admins
```

Copy the printed `PROXY_SECRET` (and `AUTH_MODE` / `AUTH_LOGIN_URL` if using SSO) into `/opt/vault/.env`.

Who came in through SSO can sign out: in the account menu at the foot of the side menu, or under the lock screen. The vault locks with it. With Aegis's SSO portal one session is good for all sites of the domain; set `AUTH_SCOPE=*.example.com`, and Sign out says that it ends on all of them. A client certificate has no session, so there is nothing to sign out of.

With your own proxy, make a secret with `openssl rand -hex 32`, set it as `PROXY_SECRET` in `/opt/vault/.env`, and have the proxy send it with every request as `X-Proxy-Secret`. Without it Vault answers `Forbidden`. The proxy must also sign people in: Vault has no users of its own, so anybody it lets through sees the lock screen. For example with Caddy, which gets the certificate itself:

```
vault.example.com {
	basic_auth {
		# caddy hash-password
		alice <hash>
	}
	reverse_proxy 127.0.0.1:3300 {
		header_up X-Proxy-Secret <PROXY_SECRET>
		header_up X-Forwarded-User {http.auth.user.id}
	}
}
```

Then start Vault:

```bash
sudo docker compose -f /opt/vault/docker-compose.yml up -d
```

### Bare-Metal `vault-server` Binary (Optional)

Most people want the Docker install above. `--binary` installs only the storage server, without the web app: there is no page to open. You run the web app yourself, from the `ghcr.io/noblephox/vault-web` image or from `web/`, and set for it:

- `BACKEND_URL=http://127.0.0.1:18080`
- `BACKEND_TOKEN`: the `VAULT_API_TOKEN` in `/etc/vault/server.env`
- `PROXY_SECRET` and `AUTH_MODE`: from your reverse proxy, as above
- With the image also `HOSTNAME=127.0.0.1`, and run it with `--network host`. It then reaches the server, and only your reverse proxy reaches it, on port 3000.

To install the static `vault-server` Linux binary (`amd64` / `arm64`) as a hardened `systemd` unit (`vault-server.service` on `127.0.0.1:18080`, data in `/var/lib/vault/vault.db` mode `0700`):

```bash
curl -fsSL https://github.com/noblephox/vault/releases/latest/download/install.sh \
  | sudo bash -s -- --binary
```

### Upgrading

**Docker:** run the same `install.sh` command again, then start Vault:

```bash
sudo docker compose -f /opt/vault/docker-compose.yml up -d
```

The installer never changes `/opt/vault/.env`. If `IMAGE_TAG` there names a version, Vault stays on it, and the installer says so. Set `IMAGE_TAG=latest` (or the version you want) and run the installer again.

**`--binary`:** run the same `install.sh` command again, with `--binary`. It restarts the server by itself. Then update the web app the way you installed it.

### Backup and Restore

A backup is one file with the whole encrypted vault and its snapshots. Both commands work while Vault runs. If one says `unexpected extra arguments`, upgrade Vault first.

**Back up (Docker):**

```bash
(umask 077; sudo docker compose -f /opt/vault/docker-compose.yml run --rm -T backend --backup - > "vault-$(date +%F-%H%M%S).db")
```

**Back up (`--binary`):**

```bash
sudo VAULT_DB_PATH=/var/lib/vault/vault.db /usr/local/bin/vault-server --backup "vault-$(date +%F-%H%M%S).db"
```

The backup is good only if the last line says `Backup written`, with the vault's version and date. Keep the file on another machine. It opens with the passphrase you had when you made it, even if you change the passphrase later.

**Restore** replaces the whole vault. Back up what is there now first. On a new server, install and start Vault, then restore. Put the name of your file in place of `vault-backup.db`.

Docker:

```bash
sudo docker compose -f /opt/vault/docker-compose.yml run --rm -T backend --restore - < vault-backup.db
```

`--binary`:

```bash
sudo VAULT_DB_PATH=/var/lib/vault/vault.db /usr/local/bin/vault-server --restore vault-backup.db
```

The last line must say `Backup restored`, with the version and date of the backup. A bad file changes nothing. A backup made by an older Vault has no checksum: restore says so, and unlocking shows whether the vault in it is whole. Then reload Vault in the browser and unlock it with the passphrase of that backup.

After a restore the vault's version number is 1000 higher than before. So a page that was still open cannot save over the restored vault. If the restored vault is older than what that page holds, the page says so and keeps its own until you press **Load older**.

If restore fails because the present database is damaged, delete that database, then restore again. **This cannot be undone:**

```bash
# Docker: deletes the data volume and makes an empty one
sudo docker compose -f /opt/vault/docker-compose.yml down -v
sudo docker compose -f /opt/vault/docker-compose.yml up -d

# --binary
sudo systemctl stop vault-server
sudo rm -f /var/lib/vault/vault.db /var/lib/vault/vault.db-wal /var/lib/vault/vault.db-shm
sudo systemctl start vault-server
sleep 2
```

- Do not copy or replace `vault.db` by hand. The newest saves are in `vault.db-wal` beside it, so a copy of `vault.db` alone can be old or empty.
- **Settings → Export encrypted backup** saves the current entries only, without snapshots. Import that file in Settings.
- If you mount a host directory at `/data`, it must belong to `10001:10001` with mode `0700`.

### Release Assets

Every GitHub Release publishes:
- `vault-server-linux-amd64.tar.gz` and `vault-server-linux-arm64.tar.gz` (static musl binaries)
- `install.sh`, `docker-compose.yml`, `env.example`, and `SHA256SUMS`
- Multi-arch (`linux/amd64`, `linux/arm64`) container images: `ghcr.io/noblephox/vault-backend` and `ghcr.io/noblephox/vault-web`

## Local Development

Settings are in `local.env`, which git ignores. `scripts/dev.sh` reads it. A variable set in the environment wins.

```bash
cp local.env.example local.env
```

### 1. Start the Rust backend

```bash
scripts/dev.sh backend
```

### 2. Start the Next.js frontend

```bash
cd web
npm install
cd ..
scripts/dev.sh web
```

Open `http://127.0.0.1:3000`.

### Local Docker Build from Source

```bash
docker compose -f deploy/compose.dev.yml up -d --build
```

Open `http://127.0.0.1:3300`.

## Testing & Verification

```bash
# Rust backend format, clippy & tests
cd backend
cargo fmt --check
cargo clippy --all-targets --locked -- -D warnings
cargo test --locked
cd ..

# Next.js frontend typecheck, lint, unit tests & production build
cd web
npm run typecheck
npm run lint
npm test
npm run palette:check
npm run studio:check
NEXT_DIST_DIR=.next-check npx next build && rm -rf .next-check
cd ..
```

## License

MIT — see [LICENSE](./LICENSE).
