---
name: ashy-iterate
description: >-
  Structured multi-agent QA, design-review, and refinement iteration workflow
  for Ashy. Use when running an audit/polish iteration over a domain (colors,
  tables, forms, layouts, motion, accessibility, etc.): fan out read-only
  researchers by scope, converge into minimal rule-aligned fixes via a fixer
  agent, stage interactive specimens + options + comments + JSON export in
  /studio, review, and apply only the user's selected JSON decisions.
---

# Ashy Iteration Workflow

Every refinement iteration follows this exact 9-step loop. Do not collapse steps
or let researchers propose fixes.

## Finding & Fix Types

Every finding and every proposed fix has one of three types:

| Type | Meaning | Options in Studio |
|---|---|---|
| `bug` | Something is genuinely broken, contradicts a rule, or fails contrast/layout/a11y invariants. | Single concrete fix (no menu of options). |
| `better-option` | Not broken, works today, but looks ugly, feels off, or could be cleaner/calmer/sharper. | 2–3 concrete options/directions to choose from (with live visual specimens when visual). |
| `rule-change` | Not a kit code bug — a missing/unclear rule, lint check, or test needed so builder agents use the kit correctly. | Single rule/guardrail proposal (or options when a design trade-off exists). |

## The 9 Steps

### 1. Identify Scopes
Split the iteration's focus area into clear, non-overlapping review scopes
(typically 3–6 scopes — e.g. for colors: modes & base/accent harmony, contrast
levels, layout separations/elevations, hover/highlight/selection states,
infographics/charts/status colors).

### 2. Deploy Researchers (One Per Scope)
Launch one read-only reviewer subagent per scope in parallel. Give each
researcher:
- Its exact scope and relevant files/rulebooks (`docs/COLOR.md`,
  `docs/DESIGN_GUIDELINES.md`, `scripts/palette/*`, `app/kit.css`, etc.).
- Strict instructions to report **everything** in three buckets:
  1. **What's broken** (`bug`)
  2. **What works but looks ugly / feels off** (`better-option`)
  3. **What can bite builder agents** (`rule-change`)

### 3. Plain Findings Only (No Fix Proposals)
Each researcher returns **plain observations only**:
- Exact file paths, tokens, selectors, modes/levels/themes affected, and
  measured values (e.g. contrast ratios, lightness deltas, pixel sizes).
- **Zero proposals on how to fix.** Researchers diagnose; they never prescribe.

### 4. Spool Up Fixer Agent
Deploy a dedicated Fixer subagent with:
- All raw researcher reports + any user screenshots/notes.
- Project rulebooks (`docs/DESIGN_GUIDELINES.md`, `docs/COLOR.md`,
  `.agents/skills/ashy/SKILL.md`, `.agents/skills/ashy-color/SKILL.md`,
  `docs/KIT_MAP.md`).

The Fixer converges all reports into **N proposed fixes**:
- Every fix must fit existing project rules — or explicitly propose a new/updated
  rule that does not violate other rules.
- **Minimal, clean fix count:** merge findings that share one root cause into a
  single fix, but **do not over-compress** — if 2 separate fixes are cleaner and
  easier to judge/toggle than 1 overloaded fix, keep 2. Compress only when two
  fixes duplicate or redo the same mechanism.
- For `bug` fixes: propose the single right fix.
- For `better-option` fixes: propose concrete options (A, B, optionally C) to
  choose between (this `/studio` multi-option flow takes precedence over
  `ashy-color`'s single-decision rule during design explorations).
- For `rule-change` fixes: specify the exact doc/skill/ESLint/test change.

### 5. Build Studio Workbench + Changelog
The Fixer produces two deliverables:
1. **Convergence changelog** (markdown artifact or doc):
   - Every issue found (grouped by scope/ID)
   - Every proposed fix (`FIX-01`, `FIX-02`, …) with type (`bug` / `better-option` / `rule-change`)
   - Explicit coverage matrix showing which issues each fix covers (and any
     researcher findings intentionally excluded with reason).
2. **Interactive `/studio` workbench** (`app/studio/page.tsx` + helper files in
   `app/studio/`):
   - Renders inside the real Ashy shell (`Studio`, `Specimen`, `SpecimenGrid`) so
     the live `ThemeSwitcher` (Light/Dark, 8 bases, 14 accents,
     crisp/balanced/soft) works across every specimen.
   - Each proposed fix is its own card/section with:
     - **Checkbox**: apply this fix (`enabled: boolean`).
     - **Type badge** (`bug` / `better-option` / `rule-change`), summary, and
       covered issue IDs.
     - **Visual specimens**: live Before vs. After (or Option A / B / C) previews
       using real Ashy components and inline scoped CSS custom properties where
       previewing token changes.
     - **Option picker** (radio group / segmented control) whenever the fix has
       multiple options.
     - **Comment field** (`Textarea` or `Input`) for per-fix user notes/tweaks.
   - **Copy JSON button** (`CopyButton` / `Button` at top and bottom) exporting a
     clean JSON payload the user can paste right back:
     ```json
     {
       "iteration": "<slug>",
       "decisions": [
         {
           "id": "FIX-01",
           "apply": true,
           "option": "A",
           "comment": ""
         }
       ]
     }
     ```
   - Remember: `/studio` is temporary scratch UI (`npm run studio:reset` cleans
     it back to empty before committing).

### 6. Coordinator Review
Before handing off to the user, the coordinator independently reviews:
- Every researcher issue vs. every proposed fix (nothing dropped silently, no
  rule violations, options make sense, compression is clean).
- Studio builds cleanly (`npm run typecheck`, `npm run lint` — note `app/studio/**/*.tsx`
  is subject to all `SCREEN_RULES` in `eslint.config.mjs`: no `font-semibold`, raw
  `<h1>`–`<h6>`, arbitrary `w-[...]`/`h-[...]`, or padding overrides on `Card*`) and
  renders cleanly at `/studio`.

### 7. Signal Studio Ready
Notify the user that `/studio` is ready (with the URL, convergence changelog
link, and brief count of fixes by type) and wait for their JSON response.

### 8. Receive User JSON Decisions
Parse the user's pasted JSON (`apply`, `option`, `comment` per fix) and honor
every selection and comment verbatim.

### 9. Implement Selected Fixes & Run Affected Tests
- Implement only the selected fixes with the chosen options and comments.
- Clean `/studio` back to empty (`npm run studio:reset`) when ready to commit.
- Run **only the tests/checks affected** by the changes (e.g. `npm run palette`,
  `npm run palette:check`, `tests/theme-colours.test.ts`, `tests/themes.test.tsx`,
  `e2e/hover-direction.spec.ts`, `npm run typecheck`, `npm run lint`,
  `npm run ashy:manifest` / `ashy:verify` — plus any component-specific specs).
