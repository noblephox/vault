<p align="center">
  <img src="./public/logo.svg" alt="Ashy logo" width="72" height="72" />
</p>

<h1 align="center">Ashy</h1>

<p align="center">
  A self-contained Next.js 16 + Tailwind CSS v4 + Base UI admin UI kit and template with a generated, rule-checked OKLCH palette, dashboard widgets, strict static guardrails, and an Operations Fleet demo.
</p>

<p align="center">
  <strong>Live:</strong>
  <a href="https://noblephox.github.io/ashy/">Ashy Docs</a>
  ·
  <a href="https://noblephox.github.io/ashy/demo/">Interactive Demo</a>
</p>

---

## Why Ashy

Ashy is built for internal operations and admin consoles that stay dense, calm, and legible across long operator sessions. Rather than shipping a thin starter that leaves tables, filters, forms, overlays, themes, and proxy security to each app, Ashy provides a layered, tested kit where every behavior has one owner and every design invariant is checked by ESLint, Vitest, and Playwright.

### Key Capabilities

- **Two modes**: Light (an airy tinted canvas and white cards beside the base's collapsible dark night sidebar) and Dark, painted by the server from a cookie (`ashy_mode`). A first visit follows a device set to dark, else starts in Light with the Ash accent.
- **Generated palette: 3 contrast levels × 8 bases × 14 accents**: contrast levels (`crisp`, `balanced` default, `soft`: less contrast, more tint; cookie `ashy_contrast`), bases (`graphite` default, `clay`, `sand`, `moss`, `mist`, `steel`, `dusk`, `heather`; cookie `ashy_gray`) and accents (`ash` default, `flamingo`, `coral`, `papaya`, `marigold`, `citron`, `kiwi`, `mint`, `lagoon`, `glacier`, `sky`, `cornflower`, `periwinkle`, `lavender`: degrees on one Tailwind-step curve; cookie `ashy_theme`), all generated from one set of hue-agnostic offsets and checked against the rules in [docs/COLOR.md](./docs/COLOR.md), orthogonal to the **Light / Dark** mode (`D` toggles Dark) and persisted with zero FOUC under strict per-request CSP nonces.
- **Curated admin kit (`components/kit/*`)**: `AppShell`, `PageHeader`, `MainAside`, `CardGrid`, `CardStack`, `ListTable` (server-paged), `DataTable` (client-paged, TanStack Table v9), `FilterBar`, `QueryFilters` (structured attribute/operator/value rules with negation & numeric ranges), `BulkBar`, `FormGrid` / `FormCard` / `FormField` / `FormBar`, `useLeaveGuard` / `useCloseGuard`, `ConfirmDialog`, `ActionButton` / `LoadingGate` (3-tier anti-blink hysteresis), `CommandPalette` (`⌘K` + live entity search), `NotificationsBell`, `ThemeSwitcher`, `SecretField`, `CodeEditor`, `TimeSeries`, and WCAG AA semantic status tones (`ok`, `info`, `warn`, `danger`, `neutral`).
- **Dashboard widgets (`components/widgets/*`)**: `KpiCard`, `KpiStrip`, `ChartCard`, `SeriesChart`, `DonutChart`, `GaugeChart`, `Sparkline`, `ShareBar`, `RankedList`, `TreeList`, `EntityRow`, `ActivityFeed`, `ItemList`, `QuoteCarousel`, and reduced-motion-safe live telemetry (`LiveDot`, `TickerNumber`, `PulseBars`, `Waveform`, `Countdown`).
- **Hardened server, auth & proxy boundary**: Per-request `'strict-dynamic'` CSP nonces (`proxy.ts`), fail-closed `PROXY_SECRET` trust (`lib/proxy-trust.ts`), 4 configurable `AUTH_MODE` flows (`public`, `headers`, `proxy`, and `proxy` + `AUTH_SCOPE` SSO — see [docs/AUTH.md](./docs/AUTH.md)), strict canonical `X-Ashy-Username` header parsing (no wildcards, defaulting to `"Anonymous"`), opt-in cross-origin auth endpoints (`AUTH_ALLOW_CROSS_ORIGIN`, off by default), built-in `/login` (`<LoginScreen>`) and `<OperatorBadge>` logout menu, streaming 10 MiB body cap, same-origin `/api/*` proxy (`app/api/[...path]/route.ts`), `safeHref()` URL sanitization, and a read-only `nobody` standalone Docker template (`deploy/`).
- **Agent-ready guardrails**: Built-in `AGENTS.md` / `CLAUDE.md` / `GEMINI.md`, `.agents/skills/ashy/SKILL.md`, `.agents/skills/ashy-color/SKILL.md`, `.agents/skills/ashy-fix/SKILL.md`, `.agents/skills/ashy-iterate/SKILL.md`, and AST-level ESLint rules (`eslint.config.mjs`) that catch raw `<table>`, native `<select>`/date/range pickers, `asChild`, clickable text, raw palette colors, `window.confirm`, `.toLocaleString()`, and screen `Sheet` imports at lint time.
- **Upstream kit versioning**: Zero-dependency `scripts/ashy.mjs` + `ashy.manifest.json` track SemVer GitHub Releases and verify downstream kit integrity.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16.4 (App Router, `output: "standalone"`), React 19.3, TypeScript 5.9 (`strict`) |
| Styling & Themes | Tailwind CSS v4, `shadcn/tailwind.css`, `tw-animate-css`, OKLCH tokens (`app/themes.css`, `app/kit.css`) |
| UI Primitives | `@base-ui/react` 1.9 (`render={<Link />}` + `nativeButton={false}`; no Radix `asChild`) |
| Tables | `@tanstack/react-table` v9 |
| Charts & Editor | Recharts 3, `@uiw/react-codemirror` (lazy-loaded), `cmdk`, `shiki`, `lucide-react` |
| Testing & Lint | Vitest 5, Testing Library 16, Playwright + `@axe-core/playwright`, ESLint 9 |

---

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — runs with a built-in mock backend (`BACKEND_URL=http://127.0.0.1:3000/mock-backend`):

| Route | What is there |
|---|---|
| `/` | Interactive component & pattern documentation |
| `/foundations/themes` | Live Light & Dark matrix for all 14 accents on the active base and contrast level |
| `/widgets` | Dashboard widget gallery (KPIs, charts, feeds, live telemetry) |
| `/demo` | Full multi-layer **Ashy Fleet** operations demo (Overview, Executions, Reports, Live stream, Items, Alert groups, Policies, Rules, Schedules, Activity, System, Settings) |
| `/login` | Built-in sign-in route (`<LoginScreen>`, active in `AUTH_MODE=proxy` / SSO; `404` in `public` and `headers`) |
| `/studio` | Scratchpad for visually evaluating kit tweaks in the real app (kept empty on commit) |
| `/healthz` | Standalone container health endpoint |

---

## Architecture & Layers

Imports flow strictly downward (enforced by `eslint.config.mjs`; kit family membership and usage are verified by `npm run kit:check`):

```text
app/themes.css, app/kit.css, app/globals.css   Layer 1   Semantic OKLCH tokens & base geometry
components/ui/*                                Layer 2   Base UI primitives
components/kit/*, hooks/*, lib/*               Layer 3   Curated admin components, hooks & API/format utilities
components/widgets/*                           Layer 3.5 Dashboard widgets (KPIs, charts, feeds, trees)
app/** (screens)                               Layer 4   Product routes composing the kit (never overriding it)
.agents/skills/ashy/SKILL.md, docs/*           Layer 5   Design guidelines & agent rules
```

### Project Layout

```text
app/
  (docs)/                Interactive kit documentation (remove in downstream apps)
  demo/                  Operations Fleet reference demo (remove in downstream apps)
  mock-backend/          Built-in dev/showcase mock API (remove in downstream apps)
  api/[...path]/         Same-origin streaming proxy to BACKEND_URL
  login/                 Built-in <LoginScreen> route (AUTH_MODE=proxy / SSO)
  healthz/               Health endpoint
  studio/                Visual design scratchpad (empty in commits)
  icon.svg, apple-icon.png
  layout.tsx, globals.css, themes.css, kit.css, ashy.css
components/
  ui/                    Base UI primitives
  kit/                   Admin kit components
  widgets/               Dashboard widgets
  docs/, examples/       Showcase docs & snippets (remove in downstream apps)
hooks/                   Data, URL state, pagination, selection & anti-blink hooks
lib/                     API client, server fetcher, formatters, filter engine, CSP, themes
public/logo.svg          Ashy brand mark
scripts/                 ashy.mjs (manifest/versioning), kit-map.mjs, palette.mjs + palette/, studio.mjs
deploy/                  Standalone non-root Dockerfile & compose.yml
```

---

## Starting a New Panel from Ashy

1. **Clone / create from template** and run `npm install`.
2. **Set product identity**:
   - Edit `lib/ashy-meta.ts` (pure server-safe metadata: `productName`, `description`, `defaultMode`, `defaultContrast`, `defaultTheme`, `defaultGray`, `operatorHeader`, `auth`, `stripTrailingSlash`, `numbers`).
   - Edit `kit.config.ts` to pick your `icon` from `lucide-react` or set `logo: "/your-logo.svg"`.
   - Replace `app/icon.svg`, `app/apple-icon.png`, and `public/logo.svg` with your own brand mark (or use `lib/brand-mark.tsx` via `ashyMeta.brand`).
3. **Configure environment** (`.env.local` locally; secrets in prod):
   - `BACKEND_URL` — upstream API origin (e.g. `http://127.0.0.1:8000`)
   - `BACKEND_TOKEN` *(optional)* — server-only Bearer token attached by `/api/*` and `lib/server-api.ts`
   - `PROXY_SECRET` — **required in production** (fails closed unless `ALLOW_UNAUTHENTICATED_PROXY=1` is set for isolated previews)
   - `AUTH_MODE` *(optional, default `"headers"`)* — `"public"`, `"headers"`, or `"proxy"` (plus `AUTH_SCOPE`, `AUTH_LOGIN_URL`, `AUTH_LOGIN_ENDPOINT`, `AUTH_LOGOUT_ENDPOINT` for `proxy` and SSO flows; see [docs/AUTH.md](./docs/AUTH.md))
4. **Build your routes** under `app/(app)/` using `createApi(fetcher)` over `request` (browser) and `backend` (RSC), isolating list skeletons in `(list)/` route groups.
5. **Clean out showcase files** once your screens are wired (`app/(docs)/`, `app/demo/`, `app/mock-backend/`, `components/docs/`, `components/examples/`, demo-only tests) and snapshot your kit version with `node scripts/ashy.mjs init-downstream`.

Full step-by-step guide: [docs/BUILDING_WITH_ASHY.md](./docs/BUILDING_WITH_ASHY.md).

---

## Commands

```bash
npm run dev                                  # Dev server at http://127.0.0.1:3000 (mock backend)
npm run palette                              # Regenerate app/themes.css & lib/palette.generated.ts
npm run palette:check                        # Verify palette rules (R1–R23)
npm run typecheck                            # Strict TypeScript check (tsc --noEmit)
npm run lint                                 # ESLint + AST design-rule guardrails
npm test                                     # Vitest + Testing Library unit suite
npm run kit:check                            # Verify docs/KIT_MAP.md completeness (kit repo)
npm run studio:check                         # Verify /studio scratch page is empty
npm run ashy:manifest                        # Regenerate ashy.manifest.json SHA-256 hashes
npm run ashy:verify                          # Verify ashy.manifest.json matches package.json & files
npm run ashy:check                           # Check latest GitHub release & local kit drift
NEXT_DIST_DIR=.next-check npx next build     # Non-destructive production build check
npm run serve                                # Build + run standalone prod server on :3000
npm run e2e                                  # Playwright + axe-core + cell-geometry E2E suite
```

---

## Documentation

- **[docs/DESIGN_GUIDELINES.md](./docs/DESIGN_GUIDELINES.md)** — Typography, surfaces, 4-tier outlines, buttons, badges, tables, forms, 3-tier anti-blink motion, and copy restraint.
- **[docs/COLOR.md](./docs/COLOR.md)** — The colour guide: strict rules (R1–R23), what is free to tune, what is never done, and how to add an accent or base (`npm run palette`).
- **[docs/THEMES.md](./docs/THEMES.md)** — Theme axes and the zero-FOUC SSR cookie architecture.
- **[docs/BUILDING_WITH_ASHY.md](./docs/BUILDING_WITH_ASHY.md)** — New-panel checklist, Next.js 16 / Base UI / TanStack Table v9 gotchas, and snippet index.
- **[docs/AUTH.md](./docs/AUTH.md)** — The four `AUTH_MODE` flows (`public`, `headers`, `proxy`, scoped SSO), `/login`, `<OperatorBadge>` logout menu, and upstream proxy contract.
- **[docs/KIT_MAP.md](./docs/KIT_MAP.md)** — Kit layers, component families, invariants, and test guards.
- **[docs/AGENT_SETUP.md](./docs/AGENT_SETUP.md)** & **[.agents/skills/ashy/SKILL.md](./.agents/skills/ashy/SKILL.md)** — Coding-agent setup, kit-first routing, and panel-building rules.
- **[IMPROVE.md](./IMPROVE.md)** — Kit-level vs. project-level bug boundaries, upstream contribution flows, and SemVer GitHub Release tracking.
- **[CHANGELOG.md](./CHANGELOG.md)** — Release history.

---

## License

Ashy is released under the [MIT License](./LICENSE). Third-party attributions for adapted widgets are in [components/widgets/NOTICE.md](./components/widgets/NOTICE.md).
