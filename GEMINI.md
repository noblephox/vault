# Vault

Zero-knowledge encrypted credentials and TOTP vault with a Rust (`axum` + `rusqlite` SQLite) storage server and a Next.js 16 + Ashy UI frontend.

`AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` are three identical real files in this git repo: when editing one, copy the exact change to the other two in the same commit.

## Repository Layout

- `backend/` — Rust HTTP API (`vault-server`) storing only the opaque AES-256-GCM encrypted vault blob, KDF parameters, server-issued gate seed, SHA-256 gate proof hash, encrypted revision snapshots, and persistent brute-force rate-limit state in SQLite.
- `web/` — Next.js 16 + Ashy UI frontend performing all cryptography client-side (Argon2id WASM in a Web Worker, HKDF-SHA256 key separation, AES-256-GCM AEAD, HMAC-SHA256 server gate proof, RFC 6238 TOTP generation, CSPRNG password generator).
- `deploy/` — Production Docker Compose stack (`compose.yml`, `.env.example`).

## Frontend Guidelines (`web/`)

Before editing any UI or component in `web/`, read:
- `web/.agents/skills/ashy/SKILL.md`
- `web/docs/DESIGN_GUIDELINES.md`
- `web/docs/BUILDING_WITH_ASHY.md`

## Security Invariants

1. **Zero-knowledge server:** Plaintext credentials, TOTP secrets, and the master passphrase must never leave the browser or be written to `localStorage`, `sessionStorage`, cookies, or server logs.
2. **Slow memory-hard KDF:** Argon2id (`>= 32 MiB` server-enforced floor; default `128 MiB` / `14` passes) runs inside a Web Worker.
3. **Passphrase-gated server operations:** On vault creation (and rekey), the server issues a 32-byte random `gate_seed`. The client derives a domain-separated `gateKey` via HKDF-SHA256 and submits `gate_proof = HMAC-SHA256(gateKey, gate_seed)`. The server stores only `SHA-256(gate_proof)` and verifies it in constant time (with persistent progressive cooldowns on failures) before returning the encrypted blob or allowing updates, rekeys, revision fetches, or vault resets.
4. **Separate stores:** `credentials` and `totps` are strictly separate collections inside the encrypted vault schema (`web/lib/crypto/vault-schema.ts`).
5. **No per-entry lookups:** Brand icons come from the bundled `simple-icons` set, loaded whole as one lazy chunk and matched in the browser (`web/lib/brand-icons.ts`). Never fetch an icon per entry (from this server, the site, or a favicon service): each request would reveal which services the vault holds.

## Verification

- Backend: `cd backend && cargo test && cargo clippy --all-targets -- -D warnings`
- Frontend: `cd web && npm run typecheck && npm run lint && npm test && npm run palette:check && npm run studio:check && NEXT_DIST_DIR=.next-check npx next build && rm -rf .next-check`
- Instructions sync: `cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md`
