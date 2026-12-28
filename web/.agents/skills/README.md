# Workspace Agent Skills

This directory holds progressive-disclosure `SKILL.md` packages for coding agents working in this repository.

## What Is Committed vs. Restored Locally

| Folder | Tracked in Git? | Source |
|---|---|---|
| `ashy/` | **Yes** | Repo-owned skill for operating `ashy` (`components/kit/*`, anti-slop rules, verification loop, `IMPROVE.md` upstream boundary). |
| `ashy-align/` | **Yes** | Required for every new or changed screen, here and in every project built on Ashy: pictures beside an approved screen (`scripts/look.mjs`), a fresh reviewer with the owner's own complaints as its list, fix, repeat. |
| `ashy-color/` | **Yes** | Colour designer: applies `docs/COLOR.md` to any colour, contrast or theme change and decides instead of offering options. |
| `ashy-fix/` | **Yes** | Maintainer-only procedure for fixing the kit in this repository (not shipped in `ashy.manifest.json`). |
| `ashy-iterate/` | **Yes** | Maintainer-only autonomous polish loop: scopes, researchers, a skeptic, one fix at a time, open questions settled from `VISION.md`. Its gates and memory are `scripts/polish.mjs`. |
| `shadcn/` | No (gitignored) | Pinned in `skills-lock.json` (`shadcn-ui/ui`). Restore with `npx --yes skills@1.12.2 install -a antigravity --copy`. |
| `getting-started/`, `table-state/` | No (gitignored) | Bundled in `node_modules/@tanstack/react-table`. Sync with `npx --yes skills@1.12.2 sync --include '@tanstack/react-table#getting-started' --include '@tanstack/react-table#table-state' -a antigravity --copy -y`. |

Claude Code reads `.claude/skills/` instead. The `ashy*` skills stand there too, committed, as exact copies: edit the one here, then `node scripts/ashy.mjs skills` (`npm run ashy:manifest` does it as well; `npm run ashy:verify` fails when they differ).

See [docs/AGENT_SETUP.md](../../docs/AGENT_SETUP.md) for full multi-agent setup instructions (Antigravity, Claude Code, Codex, Cursor, OpenCode).
