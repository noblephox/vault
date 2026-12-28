# Vault

Zero-knowledge encrypted credentials and TOTP vault with a Rust (`axum` + `rusqlite` SQLite) storage server and a Next.js 16 + Ashy UI frontend.

`AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` are three identical real files in this git repo: when editing one, copy the exact change to the other two in the same commit.

## Repository Layout

- `backend/` — Rust HTTP API (`vault-server`) storing only the opaque AES-256-GCM encrypted vault blob, KDF parameters, server-issued gate seed, SHA-256 gate proof hash, encrypted revision snapshots, and persistent brute-force rate-limit state in SQLite. Includes `backend/Dockerfile` (`FROM scratch` static musl build with `--healthcheck` / `--version` / `--backup` / `--restore` CLI flags).
- `web/` — Next.js 16 + Ashy UI frontend performing all cryptography client-side (Argon2id WASM in a Web Worker, HKDF-SHA256 key separation, AES-256-GCM AEAD, HMAC-SHA256 server gate proof, RFC 6238 TOTP generation, CSPRNG password generator). Includes `web/Dockerfile` (`node:24-alpine` standalone build).
- `deploy/` — Production Docker Compose stack (`docker-compose.yml`, `.env.example`) pulling pinned GHCR images (`ghcr.io/noblephox/vault-backend`, `ghcr.io/noblephox/vault-web`), plus standalone `compose.dev.yml` for local build-from-source Docker testing.
- `scripts/install.sh` — One-line Linux server installer (Docker Compose stack in `/opt/vault` with `SHA256SUMS` verification, or `--binary` bare-metal systemd `vault-server.service`). `scripts/dev.sh` runs the backend or the web app from source with the settings in `local.env`.
- `.github/workflows/` — `ci.yml` (Rust + Next.js + Docker checks) and `release.yml` (static musl Linux `amd64`/`arm64` binaries, multi-arch GHCR images, `SHA256SUMS`, and GitHub Release).

## Frontend Guidelines (`web/`)

Built with Ashy. Before building: read `web/VISION.md` (what the owner wants) and
`web/.agents/skills/ashy/SKILL.md` (which parts to use). Before calling a new or changed screen
done: go through `web/.agents/skills/ashy-align/SKILL.md` until a reviewer that did not build it
says ready. Without that say "not aligned yet", not "done".

Details: `web/docs/DESIGN_GUIDELINES.md`, `web/docs/COLOR.md`, `web/docs/BUILDING_WITH_ASHY.md`.

## Security Invariants

1. **Zero-knowledge server:** Plaintext credentials, TOTP secrets, search queries, tag filters, and the master passphrase must never leave the browser or be written to `localStorage`, `sessionStorage`, URLs, cookies, or server logs.
2. **Slow memory-hard KDF:** Argon2id (`>= 32 MiB` floor enforced both server- and client-side; default `128 MiB` / `14` passes) runs inside a Web Worker with bounded KDF params and `connect-src 'none'` Worker CSP.
3. **Passphrase-gated server operations:** On vault creation (and rekey), the server issues a 32-byte random `gate_seed`. The client derives a domain-separated `gateKey` via HKDF-SHA256 and submits `gate_proof = HMAC-SHA256(gateKey, gate_seed)`. The server stores only `SHA-256(gate_proof)` and verifies it in constant time (with persistent progressive cooldowns on failures) before returning the encrypted blob or allowing updates, rekeys, revision fetches, or vault resets.
4. **Fail-closed production boundaries:** `vault-server` requires `VAULT_API_TOKEN` on non-loopback binds; Next.js requires `PROXY_SECRET` in production (`X-Proxy-Secret` + `X-Forwarded-User` for Aegis SSO), allowlists `/api/v1/vault/*`, sets `Cache-Control: no-store` on all vault responses, and isolates `backend` on an `internal: true` Docker network.
5. **Separate stores:** `credentials` and `totps` are strictly separate collections inside the encrypted vault schema (`web/lib/crypto/vault-schema.ts`).
6. **No per-entry lookups:** Brand icons come from the bundled `simple-icons` set, loaded whole as one lazy chunk and matched in the browser (`web/lib/brand-icons.ts`). Never fetch an icon per entry (from this server, the site, or a favicon service): each request would reveal which services the vault holds.

## Verification

- Backend: `cd backend && cargo fmt --check && cargo clippy --all-targets --locked -- -D warnings && cargo test --locked`
- Frontend: `cd web && npm run typecheck && npm run lint && npm test && npm run palette:check && npm run studio:check && NEXT_DIST_DIR=.next-check npx next build && rm -rf .next-check`
- Packaging: `bash -n scripts/install.sh && bash -n scripts/dev.sh && VAULT_API_TOKEN=test-token-1234567890 PROXY_SECRET=test-secret-1234567890 docker compose -f deploy/docker-compose.yml config -q`
- Instructions sync: `cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md`
