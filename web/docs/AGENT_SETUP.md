# Agentic Setup & Tooling Guide

How to equip coding agents (**Antigravity**, **Claude Code**, **Codex**, **Cursor**, **OpenCode**) to work reliably on `ashy` and downstream projects built from it — without Base UI / Radix confusion, TanStack Table v8 hallucinations, or context bloat.

---

## 1. Instrument Verdict (Tested Locally)

Every tool below was installed and tested against this repo (`Next.js 16.4.6`, `Tailwind v4`, `base-nova`, `shadcn 4.24.1`, `@tanstack/react-table 9.2.8`).

| Instrument | Verdict | Why |
|---|---|---|
| **Repo skill (`.agents/skills/ashy/`)** | **Keep (committed)** | Teaches `components/kit/*` routing, overrides generic shadcn defaults where `ashy` is stricter, and encodes anti-slop UI rules. |
| **`shadcn` CLI v4 (`npx shadcn@latest`)** | **Keep (always use)** | Zero always-on context cost. `info --json`, `docs`, `search`, `view`, `add --dry-run`, `add --diff`, and `preset decode` all work cleanly against `components.json`. |
| **Upstream `shadcn` skill (`shadcn-ui/ui`)** | **Keep (pinned in `skills-lock.json`)** | High-signal `base-vs-radix.md`, `styling.md`, `forms.md`, `composition.md`, and `icons.md` rules. Eliminates Radix `asChild` / `Select` / `ToggleGroup` / `Slider` / `Accordion` mistakes. |
| **TanStack Table v9 skills (`npx skills sync`)** | **Keep (sync from `node_modules`)** | `@tanstack/react-table` already bundles official v9 skills (`getting-started`, `table-state`) in `node_modules` — prevents agents from writing broken v8 code. |
| **Next.js 16 bundled docs** | **Keep (already in `node_modules`)** | `node_modules/next/dist/docs/index.md` ships with `next` (`proxy.ts`, async `params`/`cookies`/`headers`). |
| **`shadcn` MCP server (`npx shadcn@latest mcp`)** | **Optional (off by default)** | Works cleanly over stdio (7 tools), but duplicates CLI v4 while adding 7 tool schemas to every turn's context and cold-start latency. Enable only if your client lacks shell access or queries authenticated multi-registries. |
| **`migrate-radix-to-base` skill (`shadcn-ui/ui`)** | **Skip** | `ashy` is already on Base UI (`base-nova`). |
| **`migrate-v8-to-v9` skill (`@tanstack/react-table`)** | **Skip** | `ashy` is already on TanStack Table v9. |

---

## 2. Local Setup (One-Time per Clone)

Install npm dependencies first (`npm install`), then restore the pinned upstream skills and sync bundled package skills locally.

### Universal (Antigravity, Codex, OpenCode — reads `.agents/skills/`)

```bash
# 1. Restore pinned upstream skills from skills-lock.json (shadcn)
#    Pass -a <agent> (e.g. antigravity, codex, opencode) so skills doesn't link unrelated detected clients.
npx --yes skills install -a antigravity --copy -y

# 2. Sync TanStack Table v9 skills bundled in node_modules (skip v8 migration skill)
npx --yes skills sync \
  --include '@tanstack/react-table#getting-started' \
  --include '@tanstack/react-table#table-state' \
  -a antigravity --copy -y
```

### Claude Code / Cursor (if your client reads `.claude/skills/` or `.cursor/skills/`)

```bash
# 1. Restore pinned upstream skills from skills-lock.json for your client
npx --yes skills install -a claude-code --copy -y

# 2. Sync TanStack Table v9 skills for your client
npx --yes skills sync \
  --include '@tanstack/react-table#getting-started' \
  --include '@tanstack/react-table#table-state' \
  -a claude-code --copy -y

# 3. Optional: copy repo-owned ashy skills if your client doesn't scan .agents/skills/
mkdir -p .claude/skills
cp -R .agents/skills/ashy .claude/skills/ashy
cp -R .agents/skills/ashy-color .claude/skills/ashy-color
# Also mirror maintainer-only skills if maintaining the kit itself:
# cp -R .agents/skills/ashy-fix .claude/skills/ashy-fix
# cp -R .agents/skills/ashy-iterate .claude/skills/ashy-iterate
```

> **Why `--copy`?** Keeps real files instead of symlinks (matches repo hygiene rules and avoids broken links across worktrees). Restored upstream/vendor skills and client-specific mirrors are listed in `.gitignore` so running setup never dirties `git status`.

---

## 3. Directory Layout for Skills

```text
.agents/
└── skills/
    ├── README.md           # Committed: directory conventions
    ├── ashy/               # Committed: repo-owned skill for operating this template
    │   └── SKILL.md
    ├── ashy-color/         # Committed: colour designer skill (docs/COLOR.md)
    │   └── SKILL.md
    ├── ashy-fix/           # Committed: maintainer procedure for fixing the kit itself
    │   └── SKILL.md
    ├── ashy-iterate/       # Committed: maintainer 9-step QA/polish iteration workflow
    │   └── SKILL.md
    ├── shadcn/             # Local (gitignored): restored from skills-lock.json
    ├── getting-started/    # Local (gitignored): synced from @tanstack/react-table
    └── table-state/        # Local (gitignored): synced from @tanstack/react-table
skills-lock.json            # Committed: pins exact upstream skill commit & hash
```

- **Add project-specific skills** as `.agents/skills/<name>/SKILL.md` and commit them (plain files, no symlinks).
- **Add upstream skills** via `npx skills add <owner/repo> --skill <name> --copy -y`, commit the updated `skills-lock.json`, and gitignore the installed vendor folder under `.agents/skills/<name>/`.
- **Keep root instructions synced**: `AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` are three identical real files; verify with `cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md`.

---

## 4. `shadcn` CLI v4 Workflow & Caveats

Use the CLI instead of guessing component APIs or copying raw code from memory:

```bash
npx shadcn@latest info --json            # Inspect detected config, base, and installed UI primitives
npx shadcn@latest docs item radio-group  # Fetch official Base UI docs & example URLs
npx shadcn@latest search @shadcn -q item # Search registry before building custom UI
npx shadcn@latest view @shadcn/item      # Preview upstream component source
npx shadcn@latest add item --dry-run     # Preview files + dependencies before writing
npx shadcn@latest add button --diff      # Inspect local ashy edits vs. upstream stock
npx shadcn@latest preset decode bcj0c6sa # Decode any shadcn/create preset code
```

### Observed Caveats on `ashy`

1. **`shadcn info` preset fallback:** Because `ashy` stores its 8 bases, 3 contrast levels and 14 accents in `app/themes.css` instead of inline in `app/globals.css`, `npx shadcn@latest info --json` reports fallback values (`font: "geist"`, `theme: "neutral"`). Trust `app/layout.tsx` (Inter + JetBrains Mono) and `app/themes.css` / `lib/themes.ts` as the source of truth.
2. **Never run `shadcn add --overwrite` blindly:** Several files in `components/ui/*` contain intentional `// Local edit:` hooks (`<ViewTransition default="none">` on portals, `Toast` page-change dismissal & `F6` Undo focus, `Checkbox` indeterminate dash). Always inspect with `--dry-run` / `--diff` and smart-merge.
3. **`ashy` kit overrides generic `shadcn` advice:** Where `.agents/skills/shadcn/` recommends raw `Table`, `Select`, `Empty`, `Badge`, or `text-destructive`, follow `.agents/skills/ashy/SKILL.md` (`ListTable`/`DataTable`, `SelectField`/`SearchSelect`/`MultiSelect`, `EmptyState`, `StatusBadge`, `text-danger-fg`).

---

## 5. Optional: `shadcn` MCP Server

Only enable this if you use an agent/IDE mode without terminal execution or need natural-language browsing across custom private registries:

```bash
# Supported clients: claude, cursor, vscode, codex, opencode
npx shadcn@latest mcp init --client claude
```

`.mcp.json` is gitignored so each developer can opt in locally without forcing 7 extra tool schemas on terminal-capable agents.

---

## 6. Future Option: Private `@ashy` Registry

When multiple downstream repos are spawned from this template and need shared `components/kit/*` updates, add a `registry.json` and expose `noblephox/ashy` as a private GitHub shadcn registry (`"registries": { "@ashy": ... }` in `components.json`). That lets agents in downstream repos run `npx shadcn@latest add @ashy/list-table --diff` instead of manually backporting fixes.
