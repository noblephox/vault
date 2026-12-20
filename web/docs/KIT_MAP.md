# Kit Map

Where every piece of the kit lives, what it must always do, and what checks it.
Read this before changing the kit; `.agents/skills/ashy-fix/SKILL.md` is the
procedure that uses it.

Who depends on a file is never written here (it would go stale). Ask:

```bash
node scripts/kit-map.mjs tag          # layer, family, siblings, importers, routes, tests
node scripts/kit-map.mjs --check      # every kit file is in one family and is used
```

## Layers

A fix goes in the **lowest layer that owns the behaviour**. Imports point down
only (enforced by `eslint.config.mjs`).

| # | Layer | Paths | Owns |
|---|---|---|---|
| 1 | Tokens & CSS | `app/themes.css`, `app/kit.css`, `app/globals.css` | Colour, type scale, radii, row height (`--row-pad-*`), 5-tier internal padding scale (`--page-px`, `--card-spacing`, `--strip-px`/`--strip-py`, `--overlay-px`, `--popover-pad`), badge and tag sizes (`--pill-*`, `--tag-*`) |
| 2 | Primitives | `components/ui/*` | One element's look and behaviour (Button, Popover, Table, `Card` + canonical `CARD_BLEED`/`CARD_INSET`, `Item variant="row"`) |
| 3 | Kit | `components/kit/*`, `hooks/*`, `lib/*` | A whole widget and its rules (ListTable, FilterBar, OverflowList) |
| 3.5 | Widgets | `components/widgets/*` | Dashboard pieces adapted from Studio Admin (MIT, `NOTICE.md` in the folder): KPI cards, chart cards, feeds, boards. Sits above `kit` (widgets may import `ui` and `kit`; neither may import `widgets`), lighter rules: theme tokens only, no page overflow, accessible, light and dark. Never a table, filter or shell (`tests/widgets.test.tsx`); gallery at `/widgets` |
| 4 | Screens | `app/**` (not `app/(docs)`), `components/examples/*` | Which widgets, in what order, with what data |
| 5 | Rules | `.agents/skills/ashy/SKILL.md`, `docs/DESIGN_GUIDELINES.md` | Choices no code can make for the author |

Signs a fix is in the wrong layer:

- A screen sets a pixel size, an `!important` class, or a class that undoes a kit class: the kit component is missing an option or has a bug.
- The same markup is written by hand in three screens: it is a kit component that does not exist yet.
- A rule in layer 5 says "always remember to...": the kit should do it, or a check should catch it.
- **Layer 4 -> Layer 3.5 promotion bar:** domain-specific data visualizations (e.g. `DayStrip`, `LiveStrip`, 7x24 schedule heatmaps) stay screen-local in Layer 4 (`app/**`) until they are reused across 2+ unrelated domains with a domain-agnostic data contract, theme-token-only styling, full keyboard and screen-reader summaries, and explicit high-cardinality bounds.

## Families

Each family lists its files, what must always hold, and what proves it.
"Unguarded" is a known gap, not a licence.

### Tables
Files: `components/kit/table-core.tsx`, `components/kit/data-table.tsx`, `components/kit/list-table.tsx`, `components/kit/table-columns.ts`, `components/kit/cell-width.ts`, `components/kit/table-prefs-provider.tsx`, `components/kit/columns-menu.tsx`, `components/kit/sort-head.tsx`, `components/kit/pager.tsx`, `components/kit/row-link.tsx`, `components/kit/row-select.tsx`, `components/kit/row-menu.tsx`, `components/kit/bulk-bar.tsx`, `hooks/use-server-table-state.ts`

Related: `components/ui/table.tsx`, `hooks/use-table-column-budget.ts`, `hooks/use-column-visibility.ts`, `hooks/use-page-size-pref.ts`, `hooks/use-row-selection.ts`, `lib/page-size-prefs.ts`, the table block of `app/kit.css`.

| Invariant | Guard |
|---|---|
| A cell never paints outside its own box | `e2e/cell-geometry.spec.ts` (every route) |
| Nothing inside a cell paints past its parent or over a sibling | `e2e/cell-geometry.spec.ts` (every route) |
| A weighted column (`grow`) is its share of the flexible width, on first paint | `e2e/cell-geometry.spec.ts` (`auditColumnShares`, every route, Chromium and WebKit), `tests/table-column-budget.test.ts` |
| No column is narrower than its head; a name is not cut while a neighbour has spare room; the widths the server sends are the ones the page keeps | `e2e/table-fit.spec.ts`, `tests/table-column-budget.test.ts` |
| Select Mode hides no column and moves none further than its checkbox (40px) | `e2e/table-fit.spec.ts`, `e2e/tables-matrix.spec.ts` |
| Inside a cell every token of a kind is one size (badge and tag 20px / 12px; chip and fold button 24px; row menu 28px) | `e2e/cell-geometry.spec.ts` (`auditCellTokens`, every route) |
| Entering Select Mode does not move a name inside its row | `e2e/shell-bars.spec.ts` |
| The bulk bar floats centred on the page area, 48px, its groups evenly spaced; it never covers the pager; the head has no select-all box | `e2e/bulk-bar.spec.ts` |
| A table with a row menu is selectable, with bulk actions, and opens the menu on right-click | `tests/row-actions-rule.test.ts` (every screen and example) |
| The kit adds "Select" to that menu; the menu fades, and Escape returns focus to its button | `tests/row-menu-in-table.test.tsx`, `e2e/popups.spec.ts` |
| A list that opens a detail page has no row menu; it is selectable exactly when the detail page has action buttons, and its bulk actions are those same actions | `tests/row-actions-rule.test.ts` (each list is named with its detail screen), `e2e/row-actions.spec.ts` |
| No screen builds its own right-click menu in a cell | `tests/row-actions-rule.test.ts` |
| "Select this page" adds the page, or narrows to it when it is all in; "Select all N" only where every row id is known | `tests/selection.test.tsx` |
| A row lights up while its menu is open | `e2e/table-rows.spec.ts` |
| Every data row and clickable card (`LinkCard`) lights up to unified `bg-table-hover` on hover; the hand shows over rows that open and over buttons/chips, while passive tags/badges keep the arrow cursor and click through to the host `RowLink` | `e2e/cell-geometry.spec.ts` (`auditRowCursors`, every route) |
| No row changes height in any frame while the sidebar opens or closes | `e2e/table-resize.spec.ts` |
| No horizontal scroll on desktop; headers never collide; columns keep their floor | `e2e/tables-matrix.spec.ts` |
| Cell content is vertically centred; a row is 44px | `e2e/row-centring.spec.ts`, `e2e/tables-matrix.spec.ts` |
| The footer stays put when the page changes | `tests/table-controls.test.tsx` |
| A list keeps its search, filters, sort and page across a reload and Back (the URL), and its hidden columns and page size (cookies) | `e2e/reload-state.spec.ts` (every list screen), `tests/list-url-state.test.ts` (every screen file) |
| The pager's scroll keeping gives way to any other scroll: it never pulls the page back | `e2e/pager-anchor.spec.ts` |
| A table never scrolls on its own: long data is paged, the page is its only vertical scroller | `e2e/table-rules.spec.ts` (every route) |
| `DataTable` hides `<thead>` when empty and transitions `activeRowId` cleanly; `TableCore` delays refresh dimming (`opacity-60 dark:opacity-50`) by `150ms` with a `300ms` minimum hold and gates initial skeletons at `150ms`/`400ms` with a quiet height-reserved footer; Select Mode sets `inert` on `<TableCell>` without remounting cell subtrees | `tests/kit-components.test.tsx`, `e2e/table-rules.spec.ts` |
| `ListTable` and `DataTable` behave the same for the same column: both are thin wrappers over `TableCore` | `tests/table-parity.test.tsx` |
| Canonical page-size defaults (`DEFAULT_PAGE_SIZE = 20`, `DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100, 200]`, single clamp `[10, 200]`), strict integer persistence with SSR cookie fallback on corrupted `localStorage`, decoupled `pageSizeKey` (off when `showPageSize={false}`), `NaN` guard, `density="compact"` (`table-dense` on tables & `SkeletonTable`), `useServerTableState`, and short-final-page `Pager` math | `tests/data-1.test.tsx`, `tests/screen-rules.test.ts` |

### Filters
Files: `components/kit/filter-bar.tsx`, `components/kit/filter-context.tsx`, `components/kit/search-input.tsx`, `components/kit/query-filters.tsx`

Related: `lib/filter-engine.ts`, `lib/facets.ts`, `components/ui/button-group.tsx`.

| Invariant | Guard |
|---|---|
| Every filter is on screen; none overlaps or leaves the strip | `e2e/layout.spec.ts` ("Above-table controls") |
| A pill does not change size when set, beyond fitting its value | `e2e/layout.spec.ts` |
| An option's count is what picking it would give with every other filter applied | `tests/facets.test.ts` |
| Reset shows once any filter is set, at the right end of the strip's first row, its icon and label centred; no pill sits under it | `e2e/filter-reset.spec.ts` |
| Picks in one filter mean any of them; there is no Any / All switch | `tests/multi-select-match.test.tsx` |
| `FilterBar` counts and `QueryFilters` match through one engine (`filterRows`) | `tests/facets.test.ts`, `tests/query-filters.test.tsx` |
| Structured `QueryFilters` chips preserve `Field | Operator | Value | ⋮`, coerce values cleanly across operators, support semantic negation, compute cross-facet counts, and serialize URI-safely | `tests/query-filters.test.tsx` |
| On phones (`< sm`), the filter drawer separates its header with `border-b`, scrolls the fields in the middle, and pins `Reset` / `Done` to the bottom `DrawerFooter` | `tests/r2-f2-fixes.test.tsx`, `tests/s3-studio-picks.test.tsx` |

### Selects
Files: `components/kit/option-list.tsx`, `components/kit/select-field.tsx`, `components/kit/search-select.tsx`, `components/kit/multi-select.tsx`, `components/kit/segmented.tsx`

Related: `components/ui/select.tsx`, `components/ui/combobox.tsx`, `components/ui/tabs.tsx` (owns the segmented look).

| Invariant | Guard |
|---|---|
| `SelectField` and `MultiSelect` share one list (`option-list.tsx`): search, keyboard, rows, widths. `SearchSelect` stays on the combobox (focus stays in its input); type-ahead only on the Base UI paths | `tests/kit-components.test.tsx`, `e2e/filter-popups.spec.ts` |
| A trigger in a row is the row's control height (32px) | `e2e/layout.spec.ts` |
| A table's filters are a `FilterBar` and nothing else: search and pills, no tabs, toggle groups or segmented switches | `e2e/table-rules.spec.ts` (every route) |
| What a card shows (a chart's window, its metric) is picked with pills in its header, never a switcher | `e2e/table-rules.spec.ts` (every route but the tables matrix fixture) |
| A filter's option list fits its longest option: no dead space, nothing cut off, never narrower than its pill, 208px at least with a search box, 352px at most | `e2e/filter-popups.spec.ts` |

### Dates
Files: `components/kit/date-field.tsx`, `components/kit/date-range-field.tsx`, `components/kit/date-field-days.ts`, `components/kit/unified-date-calendar.tsx`

Related: `components/ui/calendar.tsx`.

| Invariant | Guard |
|---|---|
| A picked value can always be cleared when the field is optional | `tests/calendar-date-field.test.tsx` |
| A date field in a form is as wide as its longest date, the date next to its icon (full width on a phone); `DateField`/`DateRangeField` share the `pl-2.5` (`10px`) leading axis and `pr-8` clear clearance, and clearable `DateTimeField` (`w-15` time, `max-sm:w-20`, `pl-2.5`, `gap-1.5`, `pr-8`) fits `"DD Mon YYYY"` in 2-up `<FieldRow wide>` at `1280px` without truncation | `e2e/form-fields.spec.ts`, `tests/layouts-4.test.tsx` |
| The popover fits the viewport, binds to enclosing dialog scroll containers, and ignores background `#shell-foot` bars inside modals | `PopoverContent` (`max-h-(--available-height)`), `DateField` fluid height, `useFormPopoverLayout` / `formBarPadding` (`components/kit/form-bar.tsx`) |

### Forms
Files: `components/kit/form-layout.tsx`, `components/kit/form-state.ts`, `components/kit/form-errors.tsx`, `components/kit/change-list.tsx`, `components/kit/number-field.tsx`, `components/kit/secret-field.tsx`, `components/kit/form-bar.tsx`, `components/kit/leave-guard.tsx`, `components/kit/confirm-dialog.tsx`, `components/kit/code-editor.tsx`, `components/kit/code-editor-impl.tsx`, `components/kit/code-editor-json.tsx`, `components/kit/code-editor-python.tsx`

Related: `components/ui/field.tsx`, `components/ui/input.tsx`, `components/ui/dialog.tsx` (`DialogBody`), `components/ui/alert-dialog.tsx` (`AlertDialogBody`). `form-errors.tsx` exports `DialogError`, `focusFirstError`, and `useFormErrors`.

| Invariant | Guard |
|---|---|
| A refused save shows the first wrong field and focuses it; editing a field clears its error | `tests/form-errors.test.tsx`, `e2e/form-fields.spec.ts` |
| A half-filled dialog asks before it closes; untouched, it closes | `e2e/dialog-forms.spec.ts` |
| 3-zone `Dialog` / `AlertDialog` (`DialogHeader` / `AlertDialogHeader` `border-b py-3.5` with conditional `pr-12` close clearance + `DialogBody` / `AlertDialogBody` `py-4` + `DialogFooter` `py-3` with scoped coarse `px-4`) clamps width presets (`min(..., calc(100%-2rem))`), pins header/footer flush with 0px bottom void, scrolls body with `tabIndex={0}` + `scroll-fade-y` (`scrollable={false}` for inner-scrolling code blocks), wraps all 3 zones in `<form className="contents">`, frames `otherErrors` in `<DialogError>` (`[data-slot="dialog-error"]`), keeps `AlertDialogHeader` left-aligned, and keeps `ConfirmDialog` single-scroller with `py-4` and zero resting spinner bloat | `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `tests/layouts-4.test.tsx`, `e2e/dialog-forms.spec.ts` |
| Tab leaves the code editor | `e2e/dialog-forms.spec.ts` |
| A number field is as wide as its range needs (expanding `+1.5rem` on coarse pointers, `--number-field-row-cap: 15rem` in `FieldRow`) | `e2e/form-fields.spec.ts`, `tests/layouts-2.test.tsx` |
| A dirty form never loses edits silently | `tests/leave-guard-nav.test.tsx`, `e2e/layout.spec.ts` |
| A confirm dialog never submits the form around it | `tests/confirm-in-form.test.tsx` |
| `FormField` renders `[data-slot="field-note"]` conditionally (only with `error`, `was`, `hint`, or opt-in `reserveNote`) with top-aligned `FieldNote` (`items-start`), `FormCard` / `FieldRow` use uniform `16px` (`gap-4`) rhythm (never mixing `stack` + `switch` in one `FieldRow`), `layout="switch"` stays unconditionally top-aligned (`items-start`, `mt-0`, 0px jump even with 2-line hints), `Slider` pairs with `<SliderValue>` (`tabular-nums`), and `SecretField` addon keeps `py-0 mr-0` (`0px` overflow) with stacked `onRotate` below `sm` | `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `tests/round4-invariants.test.tsx`, `e2e/form-fields.spec.ts` |
| Overlays (`ConfirmDialog`, `CommandPalette`, `SearchSelect`, `OverflowList`) defer state resets to `onOpenChangeComplete`, and `CommandPalette` adds a mobile close button, `max-sm:text-base pointer-coarse:text-base` `CommandInput`, `top-[min(12dvh,8rem)]`, `p-1` `CommandList` + `p-0` `CommandGroup`, and matching `+2.75rem` placeholder height | `tests/kit-components.test.tsx`, `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `tests/layouts-4.test.tsx`, `e2e/dialog-forms.spec.ts` |
| Controls in one row share one height | `e2e/layout.spec.ts` |

### Chips and badges
Files: `components/kit/status-badge.tsx`, `components/kit/status-chip.tsx`, `components/kit/tag.tsx`, `components/kit/entity-chip.tsx`, `components/kit/overflow-list.tsx`, `components/kit/capped-list.tsx`, `components/kit/link-button.tsx`, `components/kit/copy-button.tsx`

Related: `components/ui/badge.tsx`, the `--pill-*` and `--tag-*` tokens in `app/kit.css`.

| Invariant | Guard |
|---|---|
| A chip given less room than its text truncates; it never paints past its box | `e2e/cell-geometry.spec.ts` |
| A fold control looks like what it folds: a clean rounded bordered pill (`border-border bg-pill bg-clip-border text-label-fg`) over labels with no stacked-card strips (opens on hover), an outlined button over links | `e2e/cell-geometry.spec.ts` (`auditFoldControls`, every route), `e2e/fleet-demo.spec.ts` (hover), `tests/kit-components.test.tsx` |
| A folded list is folded in its first paint: it never shows the full list and then collapses when the scripts arrive | `e2e/fold-first-paint.spec.ts` (scripts held back 600ms) |
| No ellipsis character in source; cut-off text ends in three dots | `tests/no-ellipsis-char.test.ts` |
| A badge or tag never wraps | `e2e/layout.spec.ts` |
| Size & horizontal pill/tag padding (`--pill-px`) come from where the chip sits (table: compact; 14 regular containers: regular), not from a prop | Guarded: `e2e/cell-geometry.spec.ts` (`auditCellTokens`), `tests/layouts-4.test.tsx` |
| `CappedList` obeys the `cap + 1` no-fold rule, caps inline expansion at `maxExpand = 30`, switches to a single `"View all N <noun>"` link via `moreHref` + `total`, accepts `empty`, and wires a fallback `useId()` `aria-controls` on `ShowAllButton`; `OverflowList` caps initial SSR render to `PROBE_PER_LINE * lines` and caps popover rendering at `100` items with deferred search & text extraction | `tests/data-1.test.tsx` |

### Data display
Files: `components/kit/facts.tsx`, `components/kit/stat.tsx`, `components/kit/definition.tsx`, `components/kit/key-value-grid.tsx`, `components/kit/meter.tsx`, `components/kit/bar-list.tsx`, `components/kit/time-series.tsx`, `components/kit/time.tsx`, `components/kit/freshness.tsx`, `components/kit/disclosure.tsx`, `components/kit/name-line.tsx`, `components/kit/cut-text.tsx`, `components/kit/link-card.tsx`

| Invariant | Guard |
|---|---|
| Charts are neutral in every theme (greys of the base, never the accent) and far from the status colours; no theme changes a status colour | `tests/theme-colours.test.ts` |
| Charts animate once per data signature (`useChartAnimateOnce`, `CHART_ANIMATION_EASING`) without replaying on parent re-renders | `tests/widgets.test.tsx`, `e2e/dashboard-widgets.spec.ts` |
| A share of 0 is not drawn; a donut's key sits beside it when there is room; axis labels are readable | `tests/share-bar.test.tsx`, `e2e/dashboard-widgets.spec.ts` |
| `Facts` holds concise scalars only (`n=2` stays `50%/50%`, `n=7/8` adapts `1x8 -> 2x4 -> 4x2` via `@container/facts` preserving `first:pl-4 last:pr-4`, `FigureLine` adds `gap-y-0.5` and clips ReactNodes); `StatGrid` / `KpiStrip` add `@[480px]` 3-col step | `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `e2e/detail-pages.spec.ts` |
| `DefinitionList` expands at `@[22rem]` (2-col), `@[28rem]` (3-col), and `@[42rem]` (4-col) with inline `Meter hideLabel` (`min-w-24` track); `KeyValueGrid` sizes labels tightly via `fit-content(min(14rem,42%))`, uses `-mx-1` compare (including deleted `compare` keys) + compact badges + bounded JSON/`inline` caps, and auto-splits 4+ short scalars into 4-track 2-col (`columns={1}` opt-out); small scalar strips use `<Facts>` | `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `tests/todo-features.test.tsx`, `tests/data-1.test.tsx`, `e2e/detail-pages.spec.ts` |
| `LinkCard` sanitizes `href` with `safeHref`, supports arrow-key navigation across `CardGrid` (`ArrowUp`/`ArrowDown`/`ArrowLeft`/`ArrowRight`), keeps 3–4 footer facts on a single content-sized `flex justify-between` row from `@[18rem]/card` (2-col wrap below `18rem`), and wraps `>= 5` facts cleanly (`grid-cols-2` / `@[24rem]/card:grid-cols-3`); `Facts`, `StatGrid`, and `BarList` return `null` (or `empty`) at 0 items and `StatGrid`/`KpiStrip` share `dividedStripGridClasses` | `tests/data-1.test.tsx` |
| `Disclosure` reuses `DISCLOSURE_ROW` for mid-page secondary blocks only (no bottom-of-page or `<= 4`-key collapsed disclosures); `Accordion` uses full-bleed rows inside `<CardContent>` with `AccordionTrigger` (`items-center gap-3 border-0`, `0px` horizontal offset) and a trailing `size-7` chevron pill hover (no row wash), and single-item accordions unwrap | `tests/layouts-2.test.tsx`, `tests/layouts-3.test.tsx`, `e2e/detail-pages.spec.ts` |
| Nothing in a card, surface or aside reaches past it | `e2e/layout.spec.ts` (`assertLayoutIntegrity`) |
| A native tooltip never repeats text that is readable in full; it shows cut-off text, or says something else | `e2e/cell-geometry.spec.ts` (`auditRepeatedTitles`, every route), `tests/cut-text.test.tsx` |
| In a name line the secondary text truncates before the name does | `tests/name-line.test.tsx` (classes), `e2e/cell-geometry.spec.ts` (fit) |
| Time is never formatted during render | `tests/format.test.ts` (formatters only); otherwise unguarded |

### States and feedback
Files: `components/kit/states.tsx`, `components/kit/undo-toast.ts`, `components/kit/action-button.tsx`, `components/kit/loading-gate.tsx`

| Invariant | Guard |
|---|---|
| A skeleton has the calm structural shape of the page it stands in for (`SkeletonTable` quiet height-reserved footer, `SkeletonFilters` 1 calm bar when `pills > 0`, calm `FormSkeleton` / `UnifiedCalendarSkeleton` blocks) | `e2e/route-skeletons.spec.ts` |
| Click-triggered actions (`ActionButton`, `withMinDuration`), inline loaders (`LoadingGate` `450ms`/`200ms`, `usePendingPhase`), and route skeletons (`PageFrame` `500ms` dwell / `200ms` cross-fade ghost-hold) obey the 3-tier anti-blink hysteresis rules | `tests/loading-anti-blink.test.tsx` |
| Toasts anchor at the top below the shell bar and safe-area inset on phones (`< sm`) and bottom-right on desktop (`sm+`), where bottom-bar clearances lift them | `tests/s3-studio-picks.test.tsx` |

### Shell and navigation
Files: `components/kit/app-shell.tsx`, `components/kit/shell-nav.tsx`, `components/kit/nav-trail.tsx`, `components/kit/crumbs.tsx`, `components/kit/page-frame.tsx`, `components/kit/page-header.tsx`, `components/kit/layout.tsx`, `components/kit/sidebar-auto-collapse.tsx`, `components/kit/command-palette.tsx`, `components/kit/command-palette-body.tsx`, `components/kit/notifications-bell.tsx`, `components/kit/operator.tsx`, `components/kit/login-screen.tsx`, `components/kit/ashy-context.tsx`, `components/kit/theme-switcher.tsx`, `components/kit/theme-toggle.tsx`

Related: `components/ui/sidebar.tsx`, `components/theme-provider.tsx`, `lib/themes.ts`, `lib/auth.ts`, `lib/operator.ts`, `lib/proxy-trust.ts`.

| Invariant | Guard |
|---|---|
| Auth modes (`public`, `headers`, `proxy`, scoped SSO) enforce `X-Proxy-Secret` in non-public modes, accept `X-Ashy-Username`, validate `?next=` strictly via `safeReturnUrl`, and keep `<LoginScreen>` busy through redirect | `tests/auth-flow.test.tsx`, `tests/proxy-trust.test.ts` |
| The `AppShell` top bar is 50px with `px-3` (`12px`) horizontal padding; the sidebar header sits taller at a constant 61px (`py-3.5`) with a scroll-aware hairline; the footer band is 56px (+ `env(safe-area-inset-bottom)` on bottom bars) | `e2e/shell-bars.spec.ts`, `tests/layouts-4.test.tsx` |
| `ShellBreadcrumb` holds prefixed record slugs (`run-*`, `item-*`, `grp-*`, `pol-*`, `str-*`) pending until `<SetCrumb>` resolves | `tests/crumbs-ids.test.tsx` |
| `CardGrid` (`min="19rem"` default) uses `auto-fill` so 1–2 filtered cards keep card proportions instead of stretching full width; `CardGrid` / `CardStack` / `KpiCardGrid` / `SplitRow` use `--card-gap` (`12px` desktop / `8px` phone), while entry-card grids (`density="entries"` / `LinkCard`) stay `8px` | `e2e/layout.spec.ts`, `e2e/filter-popups.spec.ts`, `tests/layouts-1.test.tsx` |
| Back and Forward return a list to where it was left; a page from the menu opens at its top | `e2e/shell-navigation.spec.ts` |
| No demo page scrolls sideways at 360 or 390px | `e2e/demo-screens.spec.ts` |
| The page margin is 24px on every side, the scrollbar's lane counted (16px on a phone) | `e2e/page-margins.spec.ts` |
| Tabs sit 8px above what they switch | `e2e/tabs.spec.ts` |
| The page never scrolls sideways | `e2e/layout.spec.ts`, `e2e/fleet-demo.spec.ts` |
| `MainAside` defaults `sticky={false}` and `width="md"` (`minmax(20rem,32%)`) for static entity detail rails; opt-in `sticky` (live companions only) caps height at the page area less 24px above and below (`ASIDE_CAP`) with 12px (`--card-gap`, 8px phone) between columns; `<Section>` header row enforces framed optical-edge symmetry (`pl-4` left and `pr-4` right for plain `note` without bordered `actions` — `12px` on `< sm` strips/KPIs and `Card size="sm"`, flush `pr-0` for bordered `actions`, baseline-aligned `note`, line-1 `actions` with `-my-1`, `pl-0` over unframed prose/tabs, override via `inset`) | `tests/layouts-3.test.tsx`, `tests/layouts-4.test.tsx`, `e2e/aside-card.spec.ts`, `e2e/detail-pages.spec.ts`; ESLint (no sized `ScrollArea` or primitive padding overrides in screens) |
| `prefers-reduced-motion: reduce` collapses transitions and sets `transition-delay: 0s`, excluding `[data-slot="spinner"]` and autofill while preserving `animate-skeleton-in`'s 150ms delay | `tests/kit-components.test.tsx` |
| No serious accessibility violation on any route | `e2e/a11y.spec.ts` (every route) |
| The theme is right on first paint; `ThemeSwitcher` uses a `w-76` (`pointer-coarse:w-80`) popover with an aligned neutral \| 7-col swatch grid | `e2e/themes.spec.ts` |
| Every accent clears button ink 4.5:1, ring 3:1, and the first two chart greys 3:1 on every base in every mode | `tests/theme-colours.test.ts` |
| Surfaces, outlines and highlights follow the engine's offsets for any hue (R1–R23, including R22 `kitErrors`), docs recipes stay synced with generated CSS, highlights always take the base, never the accent, and `light` + `balanced` + `graphite` + `ash` is the default | `tests/theme-colours.test.ts`, `tests/color-docs.test.ts`, `tests/themes.test.tsx`, `e2e/fills-on-surfaces.spec.ts`, `e2e/hover-direction.spec.ts` |
| A nested `data-theme` element draws its own accent, not the page's | Unguarded (seen in `/foundations/themes`) |

### Widgets
Files: `components/widgets/activity-feed.tsx`, `components/widgets/chart-card.tsx`, `components/widgets/countdown.tsx`, `components/widgets/delta.tsx`, `components/widgets/donut-chart.tsx`, `components/widgets/entity-row.tsx`, `components/widgets/gauge-chart.tsx`, `components/widgets/item-list.tsx`, `components/widgets/kpi-card.tsx`, `components/widgets/kpi-strip.tsx`, `components/widgets/live.tsx`, `components/widgets/quote-carousel.tsx`, `components/widgets/ranked-list.tsx`, `components/widgets/series-chart.tsx`, `components/widgets/share-bar.tsx`, `components/widgets/sparkline.tsx`, `components/widgets/tree-list.tsx`

Related: `components/widgets/NOTICE.md`, `components/ui/chart.tsx`.

| Invariant | Guard |
|---|---|
| Widgets use theme tokens only, never include tables/filters/shell, and expose accessible summaries for every chart | `tests/widgets.test.tsx`, `e2e/a11y.spec.ts` |
| Charts (`SeriesChart`, `DonutChart`, `GaugeChart`, `Sparkline`) share `CHART_ANIMATION_EASING` and `useChartAnimateOnce`; `ChartCard` defaults to `titleAs="h2"` | `tests/widgets.test.tsx`, `e2e/dashboard-widgets.spec.ts` |
| Live telemetry (`LiveDot`, `TickerNumber`, `PulseBars`, `Waveform`, `Countdown`) respects reduced motion and visibility | `tests/live-widgets.test.tsx`, `e2e/dashboard-widgets.spec.ts` |
| `ShareBar`, `DonutChart`, and `GaugeChart` hide zero shares and fold past 5 active parts into `"Other (n)"` (`FadeScroll`-bounded `FoldedBreakdown`, `share()` `<1%`/`>99%`, `ShareBar` `overflow-hidden`); value bars unify on 300ms budget transitions | `tests/share-bar.test.tsx`, `tests/data-1.test.tsx`, `e2e/dashboard-widgets.spec.ts` |
| `RankedList` uses a plain transparent header (`border-b` only, no fill) matching other tables; `CARD_BLEED` / `CARD_INSET` live in `components/ui/card.tsx` (re-exported for compatibility) | `tests/widgets.test.tsx`, `tests/s3-studio-picks.test.tsx`, `tests/layouts-4.test.tsx` |
| High-cardinality & edge-state safety: `KpiCardGrid` adapts desktop columns (`1/2/3/4`); `TreeList` guards parent cycles, honors `defaultExpandDepth`/`defaultCollapsed`, and unifies keyboard nav across mixed linked/unlinked nodes; `EntityRow` guards `safeHref` and omits empty `facts`; `ItemList`/`ActivityFeed`/`RankedList`/`KpiStrip`/`ChartKey` return `null` (or `empty`) at 0 items (`ActivityFeed` supports `cap`/`moreHref`); `PulseBars`/`Waveform` survive `NaN` and bound large series; `QuoteCarousel` clamps index on shrink and disables arrows at `<= 1`; `Countdown` syncs `seconds` when idle and formats `hh:mm:ss` at `>= 3600s` | `tests/data-1.test.tsx` |

## Typography invariants

Cross-cutting typography primitives, utilities, and CSS rules (`docs/DESIGN_GUIDELINES.md` §1). Each file keeps its primary family membership above; this index summarizes the typography contract they enforce together.

| File | Role & Invariant | Guard |
|---|---|---|
| `app/kit.css` | Dark-mode / night-sidebar weight compensation (`400/500/600/700 -> 450/540/630/720`); automatic `tabular-nums` on `:is(td, th):is(.text-right, .text-end)` and `[data-slot="badge"]`; contextual `--pill-text` / `--tag-text` (`12px` compact vs `13px` across the 14 regular containers); table-only single-line `text-box-trim` + `±0.25rem` descender-clip expansion; framed `<Section>` optical-edge symmetry (`16px` / `12px` phone strips & `Card size="sm"`); ASCII `text-overflow: "..."`, `unicode-bidi: plaintext`, and italic truncation pad | `tests/layouts-3.test.tsx`, `tests/layouts-4.test.tsx`, `e2e/row-centring.spec.ts`, `e2e/tables-matrix.spec.ts`, `e2e/cell-geometry.spec.ts` |
| `components/kit/cut-text.tsx` | Truncates strings and numbers cleanly; detects both horizontal overflow and vertical `line-clamp` clipping so native `title` tooltips appear only when text is actually cut off | `tests/cut-text.test.tsx`, `e2e/cell-geometry.spec.ts` (`auditRepeatedTitles`) |
| `components/kit/name-line.tsx` | Pairs primary name (`text-sm font-medium`) and secondary identifier (`font-mono text-xs`, `translate="no"`); secondary truncates before primary and targets `text-box-trim` directly on text spans without clipping descenders | `tests/name-line.test.tsx`, `e2e/cell-geometry.spec.ts` |
| `components/kit/time.tsx` | Renders timestamps in proportional sans (`whitespace-nowrap tabular-nums`, never `font-mono`) with exact UTC tooltip and SSR-safe `useNow()` | `tests/format.test.ts` |
| `components/ui/code-block.tsx` | One-step optical mono default (`font-mono text-xs leading-5`, `size="lg"` for `14px` reading blocks), `translate="no"`, `CodeBlockHeader` bottom divider (`border-b border-border py-2`, `border-danger-edge` on `destructive`), flex `items-center` `CodeBlockTitle` with overflow title | `tests/kit-components.test.tsx` |
| `components/ui/kbd.tsx` | Framed keycap (`text-xs font-medium tabular-nums`) for tooltips, docs, and shortcut badges; distinct from plain unframed muted menu shortcuts (`CommandShortcut`, `DropdownMenuShortcut`, `ContextMenuShortcut` at `text-xs tracking-normal tabular-nums shrink-0`, no `tracking-widest`) | `tests/kit-components.test.tsx` |
| `components/ui/label.tsx` | Unified `text-sm leading-5 font-medium select-none` form label baseline shared with `FieldLabel`, `FieldTitle`, and `FieldLegend variant="label"` | `tests/layouts-2.test.tsx` |
| `components/ui/slider.tsx` | Exports canonical `SliderValue` readout (`shrink-0 text-sm text-muted-foreground tabular-nums max-sm:text-base pointer-coarse:text-base`) paired beside slider tracks (`w-11 text-right`) | `e2e/form-fields.spec.ts` |
| `lib/format.ts` | Locale-safe number/date/duration formatting (`DASH` `—`, Unicode minus `−`) plus shared `isNumericValue()` guard (digits present, no word-hyphen) preventing widened hyphens on slugs in mixed string/number slots | `tests/format.test.ts` |
| `lib/touch-field.ts` | `TOUCH_INPUT_TEXT` (`max-sm:text-base pointer-coarse:text-base`) guarantees `16px` text on every editable `<input>`/`<textarea>` even outside `<Field>` (preventing iOS Safari zoom), while `TOUCH_FIELD`/`TOUCH_SELECT` scope `40px` height to `in-data-[slot=field]` and action buttons stay `14px` | `e2e/touch-targets.spec.ts`, `e2e/form-fields.spec.ts` |

## Studio

`/studio` (`app/studio/`, helpers in `components/studio/`) is where a look is
judged in the real app while a change is being decided. It is not part of any
family and holds nothing between changes: `npm run studio:check` fails when
`app/studio` is anything but the empty page.

## Checks that cover every route

`e2e/routes.ts` lists every route once; `tests/e2e-routes.test.ts` fails when a
page is missing from it. Specs that read it apply to a new screen the day it is
added:

- `e2e/cell-geometry.spec.ts`: the in-cell invariants and weighted column shares, across 15 desktop widths, in Chromium and WebKit.
- `e2e/a11y.spec.ts`: axe, serious and critical.
- `e2e/visual.spec.ts`: before/after pictures (`npm run visual:base`, `npm run visual:diff`).
