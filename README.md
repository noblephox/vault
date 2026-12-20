# Vault

Zero-knowledge encrypted credentials and TOTP vault with a Rust (`axum` + `rusqlite` SQLite) backend and a Next.js 16 + Ashy frontend.

## Features

- **Zero-knowledge encrypted storage:** All encryption, decryption, and TOTP generation happen strictly in the browser. The Rust server stores only the opaque encrypted blob, KDF parameters, a server-issued gate seed, and `SHA-256(gate_proof)` in SQLite.
- **Brute-force resistant key derivation:** Uses memory-hard **Argon2id** (WebAssembly in a dedicated Web Worker so the UI stays responsive) tuned so a 10-12 character passphrase is strong against offline attacks:
  - Standard: `64 MiB` / `8` passes (~0.5-1s)
  - **Strong (default):** `128 MiB` / `14` passes (~1-2.5s)
  - Paranoid: `256 MiB` / `16` passes (~2.5-5s)
- **Server-gated vault lifecycle:**
  1. **First-time initialization:** The server issues a fresh 32-byte random `gate_seed`. The browser generates an empty vault template, derives two HKDF-SHA256 domain-separated keys (`encKey` for AES-256-GCM and `gateKey` for HMAC-SHA256), encrypts the vault blob, computes `gate_proof = HMAC-SHA256(gateKey, gate_seed)`, and uploads both. The server stores only `SHA-256(gate_proof)`.
  2. **Unlock & mutations:** On every subsequent load, the server provides `kdf_salt`, `kdf_params`, and `gate_seed` (never the ciphertext). The browser derives `gate_proof` from the user's passphrase; only after constant-time verification does the server return the encrypted blob or accept updates, rekeys, revision fetches, or a vault reset.
  3. **Reset protection:** Without the current passphrase, the vault cannot be edited, overwritten, or reset through the API. Repeated invalid attempts trigger persistent progressive rate-limit lockouts in SQLite.
- **Strictly separate stores:**
  - **Credentials (`/credentials`):** Store logins, passwords (with built-in CSPRNG password generator), URLs, tags, favorites, and notes.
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
- The Next.js `/api/*` route handler proxies browser requests to the internal Rust server (`BACKEND_URL`), attaching an optional server-only `BACKEND_TOKEN`.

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

## Production Deployment (Docker Compose)

```bash
cd deploy
cp .env.example .env
# Edit .env to set VAULT_API_TOKEN and PROXY_SECRET
docker compose up -d --build
```

Put your TLS reverse proxy (e.g., Caddy or Nginx) in front of `127.0.0.1:3000` and forward `X-Proxy-Secret` matching `PROXY_SECRET`.

## Testing & Verification

```bash
# Rust backend tests + clippy
cd backend
cargo test
cargo clippy --all-targets -- -D warnings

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
