# Ashy

Generic, self-contained Next.js 16 + Tailwind CSS v4 + Base UI admin UI kit and template
with dynamic shadcn OKLCH themes, a live showcase, and a multi-layer Operations Fleet demo.

`AGENTS.md`, `CLAUDE.md`, and `GEMINI.md` are three identical real files in this git repo:
when editing one, copy the exact change to the other two in the same commit.

## Before You Call a Screen Done

Passing checks is not enough: screens that passed all of them were sent back. For every new or changed screen,
card, form, dialog or layout, use **[.agents/skills/ashy-align/SKILL.md](./.agents/skills/ashy-align/SKILL.md)**:
read `VISION.md`, start from the nearest approved screen, build only what was asked for, look at pictures beside
the approved one (`node scripts/look.mjs`), and have an agent that did not build it judge them. Repeat until it
says **ready**. Without that, say "not aligned yet", not "done".

## Read First

- **[VISION.md](./VISION.md)** — Where the project is going and how to decide what the rulebooks leave open.
- **[docs/DESIGN_GUIDELINES.md](./docs/DESIGN_GUIDELINES.md)** — Typography, fonts, sizes,
  buttons, labels, badges, tables, forms, states, motion, and accessibility rules.
- **[docs/COLOR.md](./docs/COLOR.md)** & **[.agents/skills/ashy-color/SKILL.md](./.agents/skills/ashy-color/SKILL.md)** —
  The colour rulebook (strict rules R1–R23, tunable knobs, never-list) and the colour designer
  skill. The palette is generated from `scripts/palette/spec.mjs` (`npm run palette`); never
  edit `app/themes.css` by hand.
- **[docs/THEMES.md](./docs/THEMES.md)** — The theme axes (contrast level, base, accent, light/dark)
  and the zero-FOUC cookie architecture.
- **[docs/BUILDING_WITH_ASHY.md](./docs/BUILDING_WITH_ASHY.md)** — Quick-start checklist,
  Next.js 16 / Base UI / TanStack Table v9 gotchas, and snippet index.
- **[docs/AUTH.md](./docs/AUTH.md)** — The 4 `AUTH_MODE` flows (`public`, `headers`, `proxy`,
  `proxy` + `AUTH_SCOPE` SSO), upstream HTTP contract, `/login`, and `<OperatorBadge>` logout wiring.
- **[IMPROVE.md](./IMPROVE.md)** — Project-level vs. kit-level bug boundaries, code vs.
  instruction contribution flows, and SemVer GitHub Release versioning (`ashy.manifest.json`, `scripts/ashy.mjs`).
- **[docs/AGENT_SETUP.md](./docs/AGENT_SETUP.md)** & **[.agents/skills/ashy/SKILL.md](./.agents/skills/ashy/SKILL.md)** —
  Local coding-agent setup (shadcn CLI v4, pinned `shadcn` & TanStack Table v9 skills, optional MCP), kit-first routing, implementation pitfalls, and downstream cleanup checklist.
- **[docs/KIT_MAP.md](./docs/KIT_MAP.md)** & **[.agents/skills/ashy-fix/SKILL.md](./.agents/skills/ashy-fix/SKILL.md)** —
  Layers, component families, their invariants and guards; and the procedure for fixing the kit itself
  (reproduce, place, scope with `npm run kit:map -- <name>`, guard, fix at the owner, record in `CHANGELOG.md`).
- **[.agents/skills/ashy-iterate/SKILL.md](./.agents/skills/ashy-iterate/SKILL.md)** —
  The autonomous polish loop (`npm run polish`): researchers -> skeptic -> one fix at a time with before/after pictures -> open questions settled from `VISION.md`, scope by scope from colour to motion.
- **`/studio`** (`components/studio/studio.tsx`, `app/studio/`) — the scratch page for judging a look in the
  real app: build Specimens and tweaks there while deciding, never in a chat mock. It is **empty in every
  commit**: `npm run studio:reset` before committing; `npm run studio:check` (and CI) fails otherwise.
- **Next.js 16 docs**: `node_modules/next/dist/docs/` (`params`, `searchParams`, `cookies()`,
  and `headers()` are async; middleware is `proxy.ts`; there is no `next lint`).

## Stack

| Layer | Package |
|---|---|
| Framework | Next.js 16.4.6 (App Router, `output: "standalone"`), React 19.3.1, TypeScript 5.9.3 strict |
| Styling & Themes | Tailwind CSS 4.3.3, `shadcn/tailwind.css`, `tw-animate-css`, generated OKLCH palette (`scripts/palette/` → `app/themes.css`, `lib/palette.generated.ts`; `lib/themes.ts`) |
| UI Primitives | `@base-ui/react` 1.9.0 (`render={<Link />}` + `nativeButton={false}`; no Radix `asChild`) |
| Tables | `@tanstack/react-table` 9.2.8 (v9 API) |
| Charts & Editor | Recharts 3.8.0, `@uiw/react-codemirror` 4.25.12 (lazy), `cmdk` 1.1.1, `lucide-react` 1.55.0 |
| Tests & Lint | Vitest 5.0.3, Testing Library 16.3.3, Playwright 1.64.0 + `@axe-core/playwright`, ESLint 9 |

## Key Rules

- **Semantic tokens only**: use theme tokens (`bg-card`, `text-danger-fg`, `bg-ok-bg text-ok-fg`,
  `bg-backdrop`, `shadow-popup`), never raw Tailwind palette colors or hardcoded hex.
- **No clickable text, no native `<select>`, date pickers, range inputs, `asChild`, `window.confirm`, `.toLocaleString()`, or screen `Sheet`s**: enforced by
  `eslint.config.mjs`. Use `LinkButton`, `RowLink`, `EntityChip`, `Button render={<Link />} nativeButton={false}`,
  `SelectField`, `DateField`, `NumberField`, `RadioGroup`, `Slider`, `SearchInput`, `ConfirmDialog`, `Dialog`, and `lib/format.ts`. Always pair `useLeaveGuard` with
  `<LeaveGuardDialog guard={guard} />`.
- **Filters & async feedback**: use `FilterBar` for standard pill filters, `QueryFilters` (`lib/filter-engine.ts`) for structured operator/range/negation queries, `ActionButton`/`useActionBusy` for click mutations, and `usePendingPhase`/`LoadingGate` for inline refreshes (never flash spinners < 150ms). Isolate list skeletons in `(list)` route groups (`items/(list)/loading.tsx`). Pass the filter bar to what it filters (`filters` on a table or `CardList`, `<Filtered by={filterBar}>` around the rest), never as a block beside it (enforced by ESLint).
- **Keep pure server config separated**: edit `lib/ashy-meta.ts` for runtime metadata so server
  routes and `lib/utils.ts` (`cn`) never import React or `lucide-react`.
- **Auth & Security**: Ashy owns UI, safe redirects, and proxy-boundary trust only (upstream
  owns user verification and session cookies; see `docs/AUTH.md`). Supports 4 `AUTH_MODE` flows
  (`public`, `headers` default, `proxy`, and `proxy` + `AUTH_SCOPE` SSO), reads strictly
  `X-Forwarded-User` (no wildcards, defaulting to `"Anonymous"` when absent;
  group checks are opt-in only), disables cross-origin auth endpoints by default
  (`AUTH_ALLOW_CROSS_ORIGIN=1` opt-in), ships `app/login/page.tsx` + `<LoginScreen>` (60px logo, no
  subtitle), `<OperatorBadge>` logout menu (`logoutEndpoint` / `onLogout`; wire it with
  `signOutFor(auth, await getAuthMethod())`, which in `headers` mode offers Sign out only when the
  proxy sends `X-Auth-Method: sso` and then reloads), and `<AshyProvider auth={{ ...auth, method }}>`
  `401` handling (redirect in `proxy` mode, one reload for `headers`-mode SSO sessions). `PROXY_SECRET` fails closed in
  production (`lib/proxy-trust.ts`); sanitize data-supplied URLs with `safeHref()`; keep CSP
  nonces wired through `proxy.ts` and `app/layout.tsx`.
- **Hydration & formatting**: never call `Date.now()` or `.toLocaleString()` during render; use
  `AshyProvider` / `useNow()` and `lib/format.ts`.
- **Lean copyable examples & dashboard widgets**: `components/examples/*` holds short, self-contained
  snippets; full interactive demo screens live under `app/demo/(ashy)/_components/`; reusable dashboard
  widgets (`KpiCard`, `KpiStrip`, `ChartCard`, `SeriesChart`, `DonutChart`, `GaugeChart`, `TreeList`, live
  telemetry, feeds) live under `components/widgets/` (Layer 3.5 above `components/kit/`, gallery at `/widgets`).
- **Kit-level improvements**: whenever a bug or repeated agent mistake belongs to the Ashy kit
  rather than one downstream project, follow `IMPROVE.md` (Code Bug vs. Instructions Bug flow)
  and keep `ashy.manifest.json` up to date via `npm run ashy:manifest`.
- **Fix the owner, not the screen**: a problem in this repository goes through
  `.agents/skills/ashy-fix/SKILL.md`. Screens never override the kit (no hand-tuned pixel classes,
  no raw `<table>`, no Base UI imports: enforced by ESLint).

## Definition of Done

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run studio:check`, `npm run palette:check`, `npm run ashy:verify`, and `NEXT_DIST_DIR=.next-check npx next build` pass with 0 errors/warnings (in the `ashy` kit repo itself, also run `npm run kit:check`).
- `cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md` passes.
- UI changes went through `ashy-align`, and the reviewer's last word was **ready** (say the mark, the rounds and what is left).
- UI changes checked in a real browser across desktop/tablet/mobile and multiple themes in light & dark mode, plus `npm run e2e`.
