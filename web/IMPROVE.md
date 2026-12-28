# Improving Ashy (Upstream Kit Maintenance & Versioning)

Every real application built on **Ashy** (`noblephox/ashy`) will surface edge cases — a subtle component bug, a table alignment quirk, or a recurring mistake that coding agents make when composing screens. This guide defines:

1. **What belongs upstream in Ashy vs. what stays in your project** (strictly fix kit-level bugs only).
2. **Two separate upstream contribution flows**:
   - **Flow 1: Code Bug** (components, hooks, CSS, proxy, ESLint rules).
   - **Flow 2: Instructions Bug** (agentic skills, design guidelines, and static guardrails).
3. **Free GitHub versioning & update tracking** using GitHub Releases, `ashy.manifest.json`, `.ashy-version.json`, and `scripts/ashy.mjs`.

---

## 1. Project-Level Bug vs. Kit-Level Bug

**Rule:** Upstream fixes to `noblephox/ashy` are **strictly limited to kit-level issues**. Never copy domain concepts, backend endpoints, custom product pages, or one-off business logic into Ashy.

### Kit-Owned Boundary (`ashy.manifest.json`)

The authoritative boundary of the kit is the file list tracked in `ashy.manifest.json`:

| Scope | Paths | Upstream to Ashy? |
|---|---|---|
| **Kit primitives, UI & widgets** | `components/kit/**`, `components/ui/**`, `components/widgets/**`, `components/theme-provider.tsx` | **Yes** |
| **Kit hooks & utilities** | `hooks/**`, `lib/**` (excluding project-customized `lib/ashy-meta.ts`) | **Yes** |
| **Kit styling & tokens** | `app/kit.css`, `scripts/palette/**` (generates `app/themes.css`, `lib/palette.generated.ts`), `app/globals.css`, `components.json` | **Yes** |
| **Hardened shell, proxy & studio** | `app/layout.tsx`, `app/login/page.tsx`, `app/studio/layout.tsx`, `components/studio/**`, `app/healthz/route.ts`, `app/api/[...path]/route.ts`, `proxy.ts`, `next.config.ts` | **Yes** |
| **Lint & agent instructions** | `eslint.config.mjs`, `tests/screen-rules.test.ts`, `VISION.md`, `.agents/skills/ashy/**`, `.agents/skills/ashy-align/**`, `.agents/skills/ashy-color/**` and their copies in `.claude/skills/`, `docs/DESIGN_GUIDELINES.md`, `docs/COLOR.md`, `docs/THEMES.md`, `docs/BUILDING_WITH_ASHY.md`, `docs/AUTH.md`, `docs/AGENT_SETUP.md`, `docs/KIT_MAP.md`, `IMPROVE.md` | **Yes** |
| **Kit versioning & check tooling** | `scripts/ashy.mjs`, `scripts/kit-map.mjs`, `scripts/look.mjs`, `scripts/polish/browser.mjs`, `scripts/palette.mjs`, `scripts/studio.mjs` (manifest itself `ashy.manifest.json` & `CHANGELOG.md` live at repo root outside the hashed file list) | **Yes** |
| **Project identity & overrides** | `lib/ashy-meta.ts`, `kit.config.ts`, `app/ashy.css` | **No** (customizable per project — only schema changes go upstream) |
| **Project screens & backend** | `app/(your-app)/**`, project API clients, domain types, domain tests, project E2E | **No** (project-level only) |

### Decision Matrix

| Symptom you hit in a downstream project | Classification | Action |
|---|---|---|
| `Pager` jumps vertically when changing pages with different row heights | **Kit — Code Bug** | Fix in Ashy (`components/kit/pager.tsx`), release, pull into project |
| `EntityChip` bottom border clips inside a truncated table cell | **Kit — Code Bug** | Fix in Ashy (`app/kit.css`), release, pull into project |
| `/api/*` proxy drops a header or mishandles a timeout | **Kit — Code Bug** | Fix in Ashy (`app/api/[...path]/route.ts`), release, pull into project |
| Agent leaves every table column widthless, creating huge empty gaps | **Kit — Instructions Bug** | Add explicit rule in `.agents/skills/ashy/SKILL.md` + `docs/DESIGN_GUIDELINES.md`, release |
| Agent uses raw `<select>` or `text-destructive` instead of kit tokens | **Kit — Instructions Bug (+ Lint)** | Strengthen ESLint AST rule in `eslint.config.mjs` + skill guidance, release |
| The owner sends a screen back for a reason that is not in `VISION.md` | **Kit — Instructions Bug** | Add it to `VISION.md`, marked *(picked)*, and its sign to the list in `.agents/skills/ashy-align/SKILL.md`, release |
| Your `/orders` endpoint returns `422` because `currency` is required | **Project-Level** | Fix only in your downstream project repo |
| Your project's Orders page needs a custom invoice PDF download action | **Project-Level** | Implement in your downstream project repo |
| A component needs a genuinely reusable generic capability (e.g. `DateRangeField` `minDays`) | **Kit — Feature (`minor`)** | Follow **Flow 1**, bump `minor`, release |

**Litmus test:** *"If we start a brand-new unrelated Ashy project tomorrow with a completely different backend and domain, would it hit this exact same bug or make this exact same agent mistake?"*
- **Yes** → Kit-level. Contribute upstream via Flow 1 or Flow 2.
- **No** → Project-level. Keep the fix strictly inside the downstream project.

---

## 2. Two Contribution Flows

Always isolate upstream work in the **`noblephox/ashy`** repository on a dedicated branch (`fix/<slug>`, `feat/<slug>`, or `docs/<slug>`). Never mix domain-specific code from a downstream project into an Ashy commit.

### Flow 1 — Code Bug (or Reusable Kit Enhancement)

Use this flow when the bug lives in **runtime code, CSS, accessibility, security, or ESLint rules**.

1. **Triage & confirm boundary:** Verify the faulty file is inside the kit-owned paths listed in `ashy.manifest.json`.
2. **Reproduce neutrally in Ashy:**
   - Write a failing unit test (`tests/*.test.ts(x)`, or `tests/showcase/` when it needs the demo, the docs or an example: a panel deletes that folder with them) or Playwright check (`e2e/*.spec.ts`), OR reproduce the exact state on the domain-neutral `/demo` showcase — never paste proprietary domain data or internal names (checked by `tests/showcase/neutrality.test.ts`).
3. **Implement the minimal, backwards-compatible fix:**
   - Fix the root cause in `components/kit/*`, `components/ui/*`, `hooks/*`, `lib/*`, `app/kit.css`, `scripts/palette/spec.mjs` (never `app/themes.css`: it is generated), `app/api/[...path]/route.ts`, `proxy.ts`, or `eslint.config.mjs`.
   - If you edited a `components/ui/*` file, mark the change with a `// Local edit:` comment so future `npx shadcn@latest add --diff` checks preserve it.
   - If the fix changes component props or behavior, update its JSDoc and the corresponding showcase page under `app/(docs)/`.
4. **Add a regression test:** Ensure the new test fails without your fix and passes with it.
5. **Bump SemVer & refresh the manifest:**
   - `patch` (`1.0.x`) for bug fixes, accessibility/CSS repairs, or internal hardening.
   - `minor` (`1.x.0`) for new optional props, components, hooks, themes, or non-breaking improvements.
   - `major` (`x.0.0`) for breaking prop removals, renamed exports, or breaking CSS/cookie contract changes (include migration notes in `CHANGELOG.md`).
   - Update `"version"` in `package.json`, run `npm run ashy:manifest`, and add an entry to `CHANGELOG.md`.
6. **Run the full Ashy verification gate:**
   ```bash
   npm run palette:check
   npm run typecheck
   npm run lint
   npm test
   npm run kit:check
   npm run studio:check
   npm run ashy:verify
   cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md
   NEXT_DIST_DIR=.next-check npx next build && rm -rf .next-check
   npm run e2e
   ```
7. **Merge, tag, and publish a GitHub Release:**
   ```bash
   git tag -a vX.Y.Z -m "Ashy vX.Y.Z"
   git push origin main --tags
   gh release create vX.Y.Z --repo noblephox/ashy --title "vX.Y.Z" --notes-file - <<'EOF'
   <paste CHANGELOG.md section for vX.Y.Z>
   EOF
   ```

---

### Flow 2 — Instructions / Agentic-Rule Bug

Use this flow when the kit code itself works fine, **but coding agents repeatedly misuse it** (for example: creating unbalanced table columns, putting switches inside bordered pills, calling `afterPageChange`, importing client modules from RSC pages, or misusing a component prop).

1. **Capture the failure pattern:** Note the exact mistake the agent made, why the existing docs/skill left room for it, and the concrete Do / Don't rule that eliminates the ambiguity.
2. **Check whether static enforcement is possible first:**
   - If the mistake can be caught deterministically by syntax/AST (e.g., forbidden JSX attribute, banned utility class, disallowed HTML element), add an ESLint rule in `eslint.config.mjs` (and cover it in a test) alongside the docs update. Static lint errors beat prose instructions every time.
3. **Update the canonical instruction files (keep them concise and non-contradictory):**
   - **`.agents/skills/ashy/SKILL.md`** — tight, actionable imperative rule (what to use, what NOT to use, exact prop/pattern).
   - **`docs/DESIGN_GUIDELINES.md`** — visual/UX rationale and contract (when it's a design/layout/interaction rule).
   - **`docs/BUILDING_WITH_ASHY.md`** — if it's a Next.js 16 / Base UI / TanStack Table / setup gotcha.
   - **`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`** — only if it's a top-level repo invariant; always keep all three byte-for-byte identical (`cp AGENTS.md CLAUDE.md && cp AGENTS.md GEMINI.md`).
4. **Verify there are zero conflicting rules:** Search the skill and docs (`git grep`) to ensure no older paragraph contradicts the new instruction.
5. **Bump SemVer & refresh the manifest:**
   - `patch` (`1.0.x`) for clarifying existing guidance or fixing stale doc examples.
   - `minor` (`1.x.0`) for adding a new design rule, layout rule, or ESLint guardrail.
   - Update `"version"` in `package.json`, run `npm run ashy:manifest` (instruction files are hashed in `ashy.manifest.json` so downstream repos automatically detect instruction updates too!), and record the change under `### Instructions` in `CHANGELOG.md`.
6. **Verify & publish a GitHub Release:**
   ```bash
   npm run lint
   npm test
   npm run ashy:verify
   cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md
   ```
   Then merge, tag `vX.Y.Z`, and run `gh release create vX.Y.Z` so every downstream project running `npm run ashy:check` sees the new release.

---

## 3. Free GitHub Versioning & Update Tracking

Ashy tracks versions and downstream updates using **100% free GitHub features** — zero paid registries, zero npm publishing fees, and zero external SaaS dependencies:

- **GitHub Releases + Git Tags (`vX.Y.Z`)** on `noblephox/ashy` act as the version registry.
- **`ashy.manifest.json`** (committed in `noblephox/ashy`) records the kit's SemVer version, repository slug, customizable file list, and deterministic sorted SHA-256 hashes of every kit-owned file (both code and agent instructions).
- **`.ashy-version.json`** (committed in each downstream project) snapshots the Ashy version and file hashes that the project was created from or last upgraded to.
- **`scripts/ashy.mjs`** (zero-dependency Node ESM CLI) inspects versions, detects local kit drift, compares against the latest GitHub Release, and diffs kit files cleanly.

### CLI Commands

| Command | Where to run | What it does |
|---|---|---|
| `npm run ashy:manifest` | `noblephox/ashy` | Recomputes sorted SHA-256 hashes for all kit-owned files and writes `ashy.manifest.json`. |
| `npm run ashy:verify` | `noblephox/ashy` (and CI) | Fails with exit code `1` if `ashy.manifest.json` is out of date with `package.json` or any kit file. |
| `npm run ashy:check` | Downstream project or Ashy | Checks local kit files for drift against `.ashy-version.json` (or `ashy.manifest.json`) **and** queries GitHub Releases on `noblephox/ashy` to report if a newer `vX.Y.Z` release is available. |
| `npm run ashy:diff` | Downstream project or Ashy | Lists exact modified/missing kit files vs. the recorded manifest (or runs `git diff <ref> -- <kit-paths>` when passed a git tag/ref like `npm run ashy:diff -- ashy/v1.1.0`). |
| `node scripts/ashy.mjs init-downstream` | New downstream project | Snapshots the current `ashy.manifest.json` into `.ashy-version.json` when bootstrapping a project from the template. |

### Downstream Project Setup (One-Time)

When creating a new project from the `noblephox/ashy` template:

1. Create `.ashy-version.json` from the initial manifest:
   ```bash
   node scripts/ashy.mjs init-downstream
   ```
2. *(Optional)* Add `noblephox/ashy` as a read-only git remote so you can inspect or cherry-pick kit releases directly:
   ```bash
   git remote add ashy git@github.com:noblephox/ashy.git
   # The kit's tags land under ashy/ (ashy/vX.Y.Z), apart from your own.
   git config remote.ashy.tagOpt --no-tags
   git config --add remote.ashy.fetch '+refs/tags/*:refs/tags/ashy/*'
   git fetch ashy
   ```

### Checking for & Applying Kit Updates in a Downstream Project

1. Check current version, local drift, and latest upstream GitHub Release:
   ```bash
   npm run ashy:check
   ```
2. Fetch the release tag and inspect only kit-owned changes:
   ```bash
   git fetch ashy
   npm run ashy:diff -- ashy/vX.Y.Z
   ```
3. Review `CHANGELOG.md` for `vX.Y.Z` (especially any breaking notes or newly added kit files). `next.config.ts` is a kit file: a panel that keeps its own must take over new options by hand. Since the line for a page on its way (`PageOpening`) that is `instrumentationClientInject: ["./lib/page-opening.ts"]`; without it the panel works, without the line.
4. Bring the updated kit files into your downstream branch (via `git checkout ashy/vX.Y.Z -- <changed-kit-files>` or cherry-picking the kit commits; the kit's tests go with them: `git checkout ashy/vX.Y.Z -- tests ':!tests/showcase'` — never overwriting your project's `lib/ashy-meta.ts`, `kit.config.ts`, or `app/ashy.css` unless intentionally adopting a schema update).
5. Pin the new version (`git checkout ashy/vX.Y.Z -- ashy.manifest.json && node scripts/ashy.mjs init-downstream`), then run `npm run ashy:verify` and your project's `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`.

---

## 4. CI Enforcement (`.github/workflows/release.yml`)

GitHub Actions (free tier) validates every PR and `v*` tag push on `noblephox/ashy`:
- `npm run palette:check` (verifies all generated palette rules R1–R23)
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run studio:check` (`/studio`, the scratch page, is empty)
- `npm run kit:check` (every kit file is in one family in `docs/KIT_MAP.md` and is used)
- `npm run ashy:verify` (ensures no kit code or instruction file changed without refreshing `ashy.manifest.json`)
- `cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md`
- On `v*` tags: checks tag matches `package.json` version
- `npm run serve:build` (builds standalone `.next-serve/standalone/`)
- Playwright matrix (`desktop` in four parts, `phone` in two, `webkit`, side by side: layout, table/cell geometry, accessibility on every route)
