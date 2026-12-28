# Building a Project Based on `ashy`

This repository is a **self-contained GitHub template**. Start a new admin panel by creating a repository from this template (or cloning it directly) — no external CLI bootstrap or file-sync machinery required.

---

## 1. Quick Start: New Panel Checklist

1. **Create from template & install**:
   ```bash
   git clone git@github.com:<org>/<my-panel>.git
   cd <my-panel>
   npm install
   ```
2. **Set product identity (`lib/ashy-meta.ts` + `kit.config.ts`)**:
   - Edit `lib/ashy-meta.ts` (server-safe metadata: `productName`, `description`, `defaultMode`, `defaultContrast`, `defaultTheme`, `defaultGray`, `operatorHeader`, `auth`, `stripTrailingSlash`, `numbers`, optional `brand: { tile, glyph }`, the colours of `lib/brand-mark.tsx`). The favicon and the Apple touch icon are files: replace `app/icon.svg` and `app/apple-icon.png`.
   - Edit `kit.config.ts` to pick your `icon` from `lucide-react` (or a custom SVG component matching `ProductIcon`). **Important:** the template ships with `logo: "/logo.svg"` (Ashy's own artwork), which `ProductMark` renders *instead of* `icon` — remove or replace `logo` in `kit.config.ts` when switching to your `icon`.
   - Keep pure metadata in `lib/ashy-meta.ts` so server routes and `lib/utils.ts` (`cn`) never import React or `lucide-react`.
3. **Choose default theme & base (`lib/ashy-meta.ts`)**:
   - Set `defaultMode` (`light`, `dark`; default `light`) for first visits on a device not set to dark.
   - Set `defaultTheme` to any of the 14 built-in accents (`ash`, `flamingo`, `coral`, `papaya`, `marigold`, `citron`, `kiwi`, `mint`, `lagoon`, `glacier`, `sky`, `cornflower`, `periwinkle`, `lavender`) and `defaultGray` to any of the 8 bases (`graphite`, `clay`, `sand`, `moss`, `mist`, `steel`, `dusk`, `heather`), or add a custom accent (a degree) or base in `scripts/palette/spec.mjs` and run `npm run palette` (see [docs/COLOR.md](./COLOR.md)).
4. **Configure runtime environment**:
   - `BACKEND_URL` — upstream API origin reachable from the Next.js container (e.g. `http://api:8000`).
   - `BACKEND_TOKEN` *(optional)* — server-only Bearer token attached by `/api/*` and `lib/server-api.ts`.
   - `PROXY_SECRET` — **required in production** (fails closed if unset unless `ALLOW_UNAUTHENTICATED_PROXY=1` is explicitly set for local previews). Verifies requests came through your upstream proxy before trusting `X-Forwarded-User`.
   - **Auth flows & identity ([docs/AUTH.md](./AUTH.md))**: Ashy owns UI presentation, safe redirects, and proxy-boundary checks only (upstream owns verification and session cookies). Choose one of 4 `AUTH_MODE` flows via `lib/ashy-meta.ts` (`ashyMeta.auth`) or runtime env vars (`AUTH_MODE`, `AUTH_SCOPE`, `AUTH_LOGIN_URL`, `AUTH_LOGIN_ENDPOINT`, `AUTH_LOGOUT_ENDPOINT`, `AUTH_ALLOW_CROSS_ORIGIN`, `AUTH_CONFIRM_LOGOUT`): `public` (no identity, `/login` returns `404`, footer hidden), `headers` (default — reads strictly `X-Forwarded-User` via `getOperatorName()`, falling back to `"Anonymous"`), `proxy` (enables built-in `app/login/page.tsx` + `<LoginScreen>`, `<OperatorBadge>` logout props `logoutEndpoint` / `allowCrossOrigin` / `loginUrl` / `logoutScope` / `logoutProduct` / `confirmLogout`, and `<AshyProvider auth={auth}>` `401` redirects), and `proxy` + `AUTH_SCOPE` (shared-domain SSO across `*.domain.com`). Group checks remain opt-in per project.
5. **Define your typed API client**:
   - Follow `createFleetApi` in `app/demo/_lib/fleet-api.ts`: write `createApi(fetcher: Fetcher)` once and call it over `request` (browser → `/api/*`) and `backend` (`lib/server-api.ts`, RSC → `BACKEND_URL`).
   - Define domain status badges once with `defineStatuses()` (see `app/demo/_lib/filters.ts`).
6. **Build your routes under `app/(your-app)/`**:
   - Start `layout.tsx` from the one in [docs/AUTH.md](./AUTH.md) §3: it is whole and needs nothing of the demo. Copy `app/demo/(ashy)/error.tsx` and `app/demo/(ashy)/_components/not-found-screen.tsx` for your `not-found.tsx`, and point their `/demo` links at your overview. Import nothing from `app/demo/`: it goes. What the layout itself reads (the bell, counts for the sidebar) goes through `orNull()` (`lib/server-api.ts`), each read on its own: no `error.tsx` catches its own layout, so a failed count would take the whole panel away. A count that is not known has no badge; a bell without a list gets `items={null}` and `error`, and asks again itself.
   - Put section list pages in `(list)` route groups (`items/(list)/page.tsx` + `items/(list)/loading.tsx`) overview in `(overview)/`, and a detail page that has an Edit page in `[id]/(detail)/`, so navigating to a detail/edit page never flashes another page's skeleton.
   - `app/(docs)/page.tsx` holds `/`: your own start page takes that address once the docs are gone.
   - Once your real screens are wired up, clean out the showcase. Everything that needs it stands in these folders, so nothing else has to be looked for:
     ```bash
     rm -r "app/(docs)" app/demo app/mock-backend components/docs components/examples tests/showcase e2e
     ```
     - The tests left in `tests/` are the kit's own (with `tests/setup.ts` and `tests/screen-rules.test.ts`, which checks your screens too): keep them. Write Playwright specs for your own routes in a new `e2e/`.
     - Keep `/studio` (`app/studio/`, `components/studio/`, `scripts/studio.mjs`): it is the kit's scratch page, not showcase.
     - Update `package.json` `dev` and `serve:start` scripts so `BACKEND_URL` points to your real backend (removing the `/mock-backend` fallback and `SHOWCASE_MOCK=1`), and remove `shiki` if unused.
     - Snapshot your kit version with `node scripts/ashy.mjs init-downstream` (creates `.ashy-version.json` so `npm run ashy:check` tracks upstream kit releases, and `npm run kit:check` no longer asks that every kit part is used).
7. **Embedding Ashy inside a monorepo / subdirectory (e.g. `panel/web/`)**:
   - Keep `VISION.md`, `.agents/skills/ashy*`, `.claude/skills/ashy*`, `scripts/look.mjs`, `docs/DESIGN_GUIDELINES.md`, `eslint.config.mjs`, `tests/screen-rules.test.ts`, and `.ashy-version.json` inside the panel directory.
   - Put this in the root `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` (agents opened at the repo root do not find the skills of a subdirectory by themselves):
     ```md
     ## UI (`panel/web/`)

     Built with Ashy. Before building: read `panel/web/VISION.md` (what the owner wants) and
     `panel/web/.agents/skills/ashy/SKILL.md` (which parts to use). Before calling a new or changed screen
     done: go through `panel/web/.agents/skills/ashy-align/SKILL.md` until a reviewer that did not build it
     says ready. Without that say "not aligned yet", not "done".
     ```
8. **Deploy with `deploy/Dockerfile` + `deploy/compose.yml`**:
   - Standalone Node 24 alpine image running as `nobody` (`65534:65534`), `read_only: true`, `cap_drop: [ALL]`, `/healthz` healthcheck decoupled from backend uptime.

---

## 2. What to Watch Out For

| Pitfall | How `ashy` handles it / what to do |
|---|---|
| **Next.js 16 breaking changes** | `params`, `searchParams`, `cookies()`, and `headers()` are **async** (`await` them). Middleware is **`proxy.ts`**, not `middleware.ts`. There is no `next lint` — run `npm run lint` (`eslint`). Read `node_modules/next/dist/docs/` before using new Next APIs. |
| **Base UI 1.9, NOT Radix** | There is **no `asChild`**. Compose links/elements with `render={<Link href="/items" />}` (and add `nativeButton={false}` on `<Button>`). Use no React view transitions: see the Motion Budget in `docs/DESIGN_GUIDELINES.md`. Note for Playwright/Testing Library: Base UI `Tooltip` popups render without `role="tooltip"` (target `[data-slot="tooltip-content"]`), and `RadioGroup`/`Checkbox`/`Switch` pair a styled role element with a visually hidden native `<input>` (prefer `getByRole("radio"|"checkbox"|"switch", { name })`). |
| **TanStack Table v9 (`9.2.8`)** | Uses `useTable({ features, ... })`, `table.state`, and `<table.FlexRender />` — v8 snippets from memory will not compile. Prefer `<ListTable>` for server-paged lists and `<DataTable>` for client lists. |
| **`PROXY_SECRET` fails closed in prod** | In `NODE_ENV=production`, `lib/proxy-trust.ts` rejects `/api/*` requests if `PROXY_SECRET` is missing. Set `PROXY_SECRET` in `secrets/ashy.env` (or `ALLOW_UNAUTHENTICATED_PROXY=1` only for isolated preview builds). |
| **Trailing slashes on upstream APIs** | `ashyMeta.stripTrailingSlash` defaults to `false` (preserving Django/DRF URLs). Set it to `true` only if your FastAPI backend returns 307 redirects on trailing slashes. |
| **SSR / hydration clock mismatches** | Never call `Date.now()` during render. Pass a server timestamp into `<AshyProvider now={...}>`; `useNow()` hydrates with that timestamp and then ticks live every minute on the client. |
| **Strict CSP nonces** | `proxy.ts` emits a per-request `'strict-dynamic'` script nonce. Never add raw `<script>` tags or `dangerouslySetInnerHTML` scripts; the first-paint scripts in `app/layout.tsx` and Base UI receive the nonce automatically in `app/layout.tsx`. |
| **ESLint design rules** | `eslint.config.mjs` enforces color/state tokens (bans raw Tailwind palettes, opacity modifiers on neutral/status/text/outline tokens, bare solid status text `text-ok`/`warn`/`info`/`danger`, `*-destructive`, momentary `active:` press states outside drag handles, `var(--color-*)` in TSX, resting danger rings, `.row-host` on `.surface`/`.bg-card`, `Button` hover overrides) alongside layout/semantic rules (raw `<a href>`, clickable `<div>`/`<span>`, underlined text, `asChild`, native `<select>`/date/time/color/range pickers, raw `type="search"`, `CopyButton` `"Copy "` double-prefix, `window.confirm`/`alert`/`prompt`, `.toLocaleString()` in screens, raw `<table>`/`<pre>`, arbitrary pixel classes, sized `ScrollArea`, `placeholder` in `<FilterField>`, mismatched `<Button>` sizes next to `<Input>`, raw `<div>` beside `<Switch>` in horizontal `<Field>`, and screen imports of `Sheet`/`ContextMenu`/`PageFrame`). |
| **Contrast on status & destructive text** | Use `text-danger-fg` on tinted `--danger-bg` washes, `text-danger-label` for bare words/figures on cards or pages, and `text-danger-icon` for icons beside plain text (never `text-destructive` or bare `text-ok`/`text-warn`/`text-info`/`text-danger`). |
| **Untrusted URLs from backend data** | Always sanitize data-driven `href`s through `safeHref()` (`lib/safe-href.ts`) — already built into `LinkButton`, `RowLink`, `EntityChip`, `Stat`, `RowMenu`, and `NotificationsBell`. |
| **Search & filters beside a table** | Build the bar once (`const filterBar = <FilterBar search={<SearchInput … />}>…</FilterBar>`) and pass it to what it filters: `filters={filterBar}` on `DataTable`, `ListTable` or `CardList`, `<Filtered by={filterBar}>` around the rest. As a block of its own it stands a section gap (`24px`) away and loses the phone drawer and the `NoMatches` reset; ESLint flags it. |
| **Non-destructive builds while dev server runs** | Run `NEXT_DIST_DIR=.next-check npx next build` so type/build checks never clobber a running `.next` dev server. |

---

## 3. Where to Grab Ready-to-Use Snippets

In the template repository, every kit pattern has both a **short, copyable snippet** (`components/examples/*`) and a **full interactive screen** (`app/demo/(ashy)/_components/*`). Once you remove those showcase folders in a downstream project, inspect component props and JSDoc directly in `components/kit/*` and `components/widgets/*`.

### Downstream Prop Quick-Reference (After Removing Showcase Files)

Once `app/demo/` and `components/examples/` are deleted, use these exact prop contracts for common shell and dashboard patterns:

- **`NavGroup` / `NavItem` (`components/kit/app-shell.tsx`):** `{ label: "Fleet", items: [{ href: "/workers", label: "Workers", icon: <ServerIcon aria-hidden />, badge?: number, badgeLabel?: string, keywords?: string[] }] }` (`label`, not `title`).
- **`StatusChip` (`AppShell actions` only):** `<StatusChip tone={look.tone} label={look.label} detail="38/42" busy={busy} accessibleLabel="..." title="..." description={...} actions={<>...</>}>{body}</StatusChip>`
- **`NotificationsBell` (`AppShell actions`):** `<NotificationsBell items={items} unread={unread} now={now} error={error} onRetry={...} onOpenChange={...} onMarkRead={async (item, read) => ...} onMarkAllRead={async () => ...} allHref="/activity" />` (wrap writes in `try/catch` + `toast` from `@/components/ui/toast`: `toast.add({ title, description, type: "success" | "info" | "warning" | "error" })`).
- **`FilterField` + `DateRangeField` / `SelectField` inside `ChartCard action`:** `<FilterField id="range" label="Date" active={Boolean(from || to)} onClear={() => ...}><DateRangeField id="range" labelledBy="range-label" align="end" direction="past" today={todayIso} value={{ from, to }} onChange={...} /></FilterField>` (omit `placeholder`/`clearable` on the child). For a non-empty `SelectField` window picker (`7d`/`14d`/`30d`), pass `active` (true) and omit `onClear` so the pill shows the active option label instead of `field.label`.
- **Dashboard & live widgets (`components/widgets/*`):** `LiveDot` already prints `"Live"` / `"Paused"` (do not append redundant `"Streaming"` text beside it); `PulseBars` (`h-36` default) and `Waveform` (`h-16` default) accept explicit height classes for compact telemetry strips; import `useReducedMotion` from `@/components/widgets/sparkline`. `GaugeChart` uses `caption` while `DonutChart` uses `totalLabel`. When stacking `ShareBar` above `RankedList` inside `ChartCard`, keep both as direct children of `ChartCard` (no wrapper `<div>`) so `RankedList`'s `CARD_BLEED` stays flush with the card's bottom edge. `TreeList` is self-framed (never wrap it inside `<Card>`). `priority` is only the order in which a table's columns go when it is too narrow for all of them (`4` first, `1` never): in a narrow `DataTable` beside `MainAside width="lg"`, give the core columns `1` or `2`. A column shows where everything is whole on one line, and at the latest from `600`, `840` or `1080px` (`2`, `3`, `4`) once all floors fit. A flexible column whose cells the kit can't read needs a `minWidth`, or it and the columns after it wait for those widths.
- **`PageHeader` actions:** `actions={[{ label: "Pause", icon: PauseIcon, onSelect: pause, busy }, { label: "Edit", icon: PencilIcon, href: "/items/1/edit", main: true }]}`. The header draws the buttons, folds them on a phone and holds the others back while one runs. `copy="name"` puts a copy button after the title.
- **`ChartDetail` (`components/widgets/chart-card.tsx`):** what a picked hour or day holds, under the chart in its card: `{picked ? <ChartDetail key={picked.id} title="Tuesday 03:00 UTC" note="3 runs" closeLabel="Clear selected hour" onClose={clear}>...</ChartDetail> : null}`; the mark itself wears `PICKED_MARK`.
- **`EntityRow` + `MeterStack` + `<Time>`:** pass trailing `<MeterStack className="w-40 @max-[38rem]/row:hidden">` + `<Time iso={...} mode="ago" className="min-w-16 text-end text-xs text-muted-foreground" />` as `children` (never plain `ago(...)` strings in `facts`).
- **`Freshness` in `PageHeader`:** `<Freshness updatedAt={...} loading={loading} error={error} onRefresh={...} />` (`onRefresh` is required) always renders an inline refresh button — never pair it with a duplicate `Refresh` button in `PageHeader actions` (use a plain `<Time iso={...} mode="ago" />` under the title if `actions` holds an explicit `Refresh` button).
- **`RowMenu` + `DataTable`:** put `RowMenu` in a column with `meta: { cellKind: "menu", priority: 1, hideable: false }`, pair with `rowEvents={(row) => rowMenuOpeners((open) => setMenuId(open ? row.id : null))}`, `selection`, `bulkActions` and `urlState`. `RowMenu` supports built-in undoable deletes via `destructive: { title: "Deleted ...", onUndo: () => ... }` (or `destructive: "dialog"` for `ConfirmDialog`). If you supply a `mobileRow`, return a `<PhoneRow>` and hand it the `<RowMenu />` as `menu`.
- **Modal Create/Edit forms (`Dialog` + `useFormState` + `useCloseGuard`):** wrap `DialogHeader`/`DialogBody`/`DialogFooter` in `<form ref={formRef} noValidate className="contents">`, omit filler `DialogDescription`, leave `NumberField` auto-sized (no `fullWidth`), re-seed on open via a `session` prop + `form.saveAs(draftFromTarget)`, reset in `onOpenChangeComplete`, and mount `<LeaveGuardDialog guard={closeGuard} />` **inside `<DialogContent>`, outside `<form>`** (so Base UI nested-dialog Escape/click isolation and `data-nested-dialog-open` step-back work).
- **`QueryFilters` (`components/kit/query-filters.tsx`):** `<QueryFilters fields={fields} rules={rules} onChange={handleRulesChange} leading={<SearchInput ... />} ruleCounts={mappedRuleCounts} active={activeCount} onClear={handleClearAll} />` (`leading`, not `search`; option items accept `status: StatusLook` for status badges).
- **`CodeBlock` (`components/ui/code-block.tsx`):** compound layout `<CodeBlock size="sm"><CodeBlockHeader><CodeBlockTitle>...</CodeBlockTitle><CodeBlockActions><CodeBlockCopyButton value={text} label="payload" /></CodeBlockActions></CodeBlockHeader><CodeBlockContent>{text}</CodeBlockContent></CodeBlock>`.
- **`ListTable` + `useServerTable`:** `useServerTable({ tableKey, key, page, onPageChange, initial, initialKey, urlPageSize, load })` (`hooks/use-server-table.ts`) does all the loading of a server-paged table: `load(paging, signal)` fetches one page, `key` is the filters and the sort as one string. Pass on what it returns: `rows={table.data.items}`, `loading={table.loading}`, `pager={<Pager {...table.pager} count={table.data.items.length} />}`, `rowsPerPage={<PageSizeSelect {...table.rowsPerPage} />}`, `<ErrorState message={table.error} onRetry={table.reload} stale />` beside the table (it floats at the page's foot), and `await table.reload()` after a write. Never write the fetch effect by hand. `useServerTableState` alone (page size and page math) is for a table that loads another way (`useLive`). Note: `empty: React.ReactNode` is required on both `ListTable` and `DataTable` (even for unfiltered sub-tables).
- **Breadcrumbs (`AppShell` + `AshyBreadcrumb` + `SetCrumb`):** pass `home="/"` on root-mounted panels (never a section route like `"/workers"`, which strips parent crumbs), pass `labels={CRUMBS}` to `<AshyBreadcrumb groups={nav} home="/" labels={CRUMBS} />`, and render `<SetCrumb segment={entity.id} label={entity.name} />` (`segment` is required) on dynamic detail/edit routes; until the name is there, it and what follows it ("Edit") stay hidden, so nothing moves.
- **Forms (`FormField` + `SecretField` / `DateTimeField` / `Slider` / `SliderValue` / `FormSkeleton`):** on `FormField` wrapping a rotatable `SecretField`, pass `undo={false}` + custom `was` (so `SecretField`'s own Undo isn't duplicated) and use `FormFieldSpec.show: (_v, role) => (role === "from" ? "current key" : "rotated key")` for `ChangeList`. For single-field `FormCard`s (`SecretField`, `CodeEditor`), pass `hideLabel` on `FormField` so the card title isn't repeated and give the child control its own accessible `label="..."` (`hideLabel` omits `<FieldLabel>` from the DOM). Pipe `DateTimeField`'s `onTimeErrorChange` into `<FormField error={...}>`. Import `Slider` + `SliderValue` from `@/components/ui/slider` (Base UI `Slider` takes scalar `value` and `onValueChange` receiving `number | readonly number[]`), and, for the loading page, `FormCardSkeleton` + `SkeletonField` in the page's own `FormGrid` and `FieldRow`s inside `<PageSkeleton variant="form">` from `@/components/kit/form-layout`.
- **`ActivityFeed` (`components/widgets/activity-feed.tsx`):** items take `{ key, icon, title, detail?, when, tone?: "ok" | "info" | "warn" | "danger" | "neutral", level?: string }` (`level` is the state in a word, for screen readers) (`when` is usually `<Time iso={...} />`; optional `cap` + `moreHref`).

### Copyable Component Snippets (`components/examples/`)
| Need | Files | Live Docs Route |
|---|---|---|
| Dynamic theme & mode switcher | `components/examples/theme-switcher.tsx` | `/foundations/themes` |
| Buttons, link buttons & toggles | `components/examples/buttons.tsx`, `components/examples/toggle-group.tsx` | `/components/buttons` |
| Status badges, tags & vocabulary | `components/examples/status-badges.tsx`, `components/examples/tag.tsx`, `components/examples/vocabulary.tsx` | `/components/badges` |
| Inputs, search, number stepper, radio & editor | `components/examples/form-controls.tsx`, `components/examples/search-input.tsx`, `components/examples/number-field.tsx`, `components/examples/radio-group.tsx`, `components/examples/access-token.tsx`, `components/examples/code-editor.tsx` | `/components/inputs` |
| Single, searchable, multi selects & dates | `components/examples/select-field.tsx`, `components/examples/search-select.tsx`, `components/examples/multi-select.tsx`, `components/examples/date-field.tsx` | `/components/selects` |
| Lists, framed items & disclosures | `components/examples/overflow-list.tsx`, `components/examples/capped-list.tsx`, `components/examples/item-group.tsx`, `components/examples/entity-row.tsx`, `components/examples/link-card.tsx`, `components/examples/tree-list.tsx`, `components/examples/disclosure.tsx` | `/components/lists` |
| Server-paged & client tables, filters, bulk & names | `components/examples/list-table.tsx`, `components/examples/data-table.tsx`, `components/examples/filter-bar.tsx`, `components/examples/query-filters.tsx`, `components/examples/bulk-actions.tsx`, `components/examples/column-visibility.tsx`, `components/examples/name-line.tsx` | `/components/tables` |
| Dialogs, drawer, menus & command palette | `components/examples/dialogs.tsx`, `components/examples/drawer.tsx`, `components/examples/menus.tsx`, `components/examples/row-menu.tsx`, `components/examples/context-menu.tsx`, `components/examples/command-palette.tsx` | `/components/overlays` |
| Toasts, undo, alerts, bell, freshness, status chip & states | `components/examples/toasts.tsx`, `components/examples/undo-toast.tsx`, `components/examples/alerts.tsx`, `components/examples/notifications-bell.tsx`, `components/examples/freshness.tsx`, `components/examples/page-freshness.tsx`, `components/examples/status-chip.tsx`, `components/examples/states.tsx`, `components/examples/error-output.tsx` | `/components/feedback` |
| Stats, facts, definitions, time, avatars, accordion, code & panes | `components/examples/stats.tsx`, `components/examples/facts.tsx`, `components/examples/definition.tsx`, `components/examples/key-value-grid.tsx`, `components/examples/time.tsx`, `components/examples/avatar.tsx`, `components/examples/accordion.tsx`, `components/examples/code-block.tsx`, `components/examples/resizable-scroll.tsx` | `/components/data-display` |
| Charts, bar lists & meters | `components/examples/time-series.tsx`, `components/examples/bar-list.tsx`, `components/examples/meters.tsx` | `/components/charts` |
| Dashboard widgets (KPIs, charts, feeds, live telemetry) | `components/examples/kpi-cards.tsx`, `components/examples/kpi-strip.tsx`, `components/examples/chart-cards.tsx`, `components/examples/chart-parts.tsx`, `components/examples/list-widgets.tsx`, `components/examples/item-widgets.tsx`, `components/examples/live-widgets.tsx` | `/widgets` |
| Navigation, tabs, crumbs, rail & operator badge | `components/examples/crumbs.tsx`, `components/examples/tabs.tsx`, `components/examples/entity-chip.tsx`, `components/examples/operator-badge.tsx`, `components/examples/sidebar-auto-collapse.tsx`, `components/examples/page-header.tsx`, `components/examples/layout.tsx` | `/components/navigation` |
| Form grid, form bar & settings | `components/examples/form-grid.tsx`, `components/examples/form-bar.tsx`, `components/examples/settings-card.tsx` | `/patterns/create-edit`, `/patterns/settings` |

### Complete End-to-End Screen Templates (`app/demo/(ashy)/`)
| Screen Pattern | Reference File |
|---|---|
| Shell, nav badges, breadcrumbs, bell, status chip, ⌘K search | `app/demo/(ashy)/layout.tsx`, `app/demo/(ashy)/_components/demo-bell.tsx`, `components/examples/status-chip.tsx`, `app/demo/(ashy)/_components/item-search.tsx` |
| Overview dashboard (KPIs, chart, breakdown, attention list) | `app/demo/(ashy)/_components/overview-screen.tsx` |
| Filterable, sortable, bulk-action server-paged list (`FilterBar`) | `app/demo/(ashy)/_components/items-screen.tsx` |
| Structured query-rule server-paged list (`QueryFilters` + `OverflowList`) | `app/demo/(ashy)/_components/executions-screen.tsx` |
| Passive server-paged audit log + `?inspect=` read-only modal | `app/demo/(ashy)/_components/activity-screen.tsx` |
| Entry cards (`CardList` + `LinkCard`) & detail page | `app/demo/(ashy)/_components/groups-screen.tsx`, `app/demo/(ashy)/_components/group-detail-screen.tsx` |
| Detail page (header, facts, activity, metadata aside, delete) | `app/demo/(ashy)/_components/item-detail-screen.tsx`, `app/demo/(ashy)/_components/execution-detail-screen.tsx` |
| Create / Edit form (leave guard, 422 field errors, FormBar) | `app/demo/(ashy)/_components/item-form-screen.tsx`, `app/demo/(ashy)/_components/group-form-screen.tsx` |
| Client-paged table with `RowMenu` & modal `Dialog` editor | `app/demo/(ashy)/_components/rules-screen.tsx` |
| Live telemetry stream + sticky `MainAside` payload inspector | `app/demo/(ashy)/_components/live-stream-screen.tsx` |
| Hierarchical `TreeList` & inheritance detail + JSON preview dialog | `app/demo/(ashy)/_components/policies-screen.tsx`, `app/demo/(ashy)/_components/policy-detail-screen.tsx` |
| Multi-layer reports hub, health strips & trend charts | `app/demo/(ashy)/_components/reports-hub-screen.tsx`, `app/demo/(ashy)/_components/report-group-screen.tsx`, `app/demo/(ashy)/_components/report-stream-screen.tsx` |
| Tabbed schedule heatmap + upcoming list + dual-table system logs | `app/demo/(ashy)/_components/schedules-screen.tsx`, `app/demo/(ashy)/_components/system-screen.tsx` |
| Settings screen (confirm dialog, switches, validation) | `app/demo/(ashy)/_components/settings-screen.tsx` |
| Typed client & SSR fetch pattern | `app/demo/_lib/api.ts`, `app/demo/_lib/fleet-api.ts`, `lib/api.ts`, `lib/server-api.ts` |
| Loading, error boundary & 404 | `app/demo/(ashy)/items/(list)/loading.tsx` (one per route, none on the group), `app/demo/(ashy)/error.tsx`, `app/demo/(ashy)/not-found.tsx` |

---

## 4. Verification Commands

```bash
npm run dev                                  # Dev server on :3000 with mock backend
npm run palette:check                        # Verify generated palette rules (R1–R23)
npm run typecheck                            # Strict TypeScript check
npm run lint                                 # ESLint + design-rule checks
npm test                                     # Vitest + Testing Library unit suite
npm run kit:check                            # Verify docs/KIT_MAP.md completeness (in the kit also: every part is used)
npm run studio:check                         # Verify /studio scratch page is empty
npm run ashy:verify                          # Verify ashy.manifest.json hashes
NEXT_DIST_DIR=.next-check npx next build     # Production build check
npm run serve                                # Standalone prod server on 127.0.0.1:3000
npm run e2e                                  # Playwright + axe-core + optical row centring
```
