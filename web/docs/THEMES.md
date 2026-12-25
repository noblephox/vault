# Theme Architecture

How Ashy's themes are wired: four independent axes on `<html>`, persisted with zero flash of
unstyled content (FOUC) under strict per-request CSP nonces.

**What the colours are and the rules they follow live in [COLOR.md](./COLOR.md).** The palette is
generated from `scripts/palette/spec.mjs` by `npm run palette`. Never edit `app/themes.css` by hand.

---

## 1. Axes

| Axis | DOM attribute | Values | Owner | Persistence |
|---|---|---|---|---|
| **Mode** | `data-mode`, with the class `light` or `dark` | `light` *(default)*, `dark` | `useColorTheme()` (`mode`, `setMode`, `scheme`, `toggleDark`) | SSR cookie `ashy_mode` + `localStorage` (`ashy:mode`, cross-tab sync only); `D` toggles Dark |
| **Contrast level** | `data-contrast` | `crisp`, `balanced` *(default)*, `soft` | `useColorTheme()` | SSR cookie `ashy_contrast` + `localStorage` (`ashy:contrast`, cross-tab sync only) |
| **Base** (neutral tint) | `data-gray` | `graphite` *(default)*, `clay`, `sand`, `moss`, `mist`, `steel`, `dusk`, `heather` | `useColorTheme()` | SSR cookie `ashy_gray` + `localStorage` (`ashy:gray`, cross-tab sync only) |
| **Accent** | `data-theme` | `ash` *(default)*, `flamingo`, `coral`, `papaya`, `marigold`, `citron`, `kiwi`, `mint`, `lagoon`, `glacier`, `sky`, `cornflower`, `periwinkle`, `lavender` | `useColorTheme()` | SSR cookie `ashy_theme` + `localStorage` (`ashy:theme`, cross-tab sync only) |

All four are in the top-bar `ThemeSwitcher` and the command palette (⌘K). Defaults come from
`lib/ashy-meta.ts` (`defaultMode`, `defaultTheme`, `defaultGray`, `defaultContrast`).

**Which mode a visit gets:**

1. The `ashy_mode` cookie: a choice already made. The server paints it.
2. No cookie, and the device is set to dark: **Dark** (`MODE_SCRIPT`, before first paint).
3. Otherwise the default: **Light** (with the base's dark night sidebar), Balanced, on Graphite with Ash.

A device that says "light" is not read as a choice: browsers report light when nobody chose. There is
no "follow the device" option to pick; the device only matters until the first choice.

**A container that sets one axis sets them all.** Generated selectors are compound
(`[data-gray="dusk"][data-contrast="soft"]`, `.dark[data-theme="periwinkle"][data-contrast="crisp"]`), so
a preview card (`components/docs/theme-matrix.tsx`) stamps `data-mode`, `data-theme`, `data-gray` and
`data-contrast` together with `.light` or `.dark`. `:root`, `.light` and `.dark` alone fall back
to the defaults.

### Why zero-FOUC works under strict CSP

1. `proxy.ts` generates a per-request CSP nonce (`lib/csp.ts`), making `app/layout.tsx` dynamic.
2. `app/layout.tsx` reads the `ashy_mode`, `ashy_theme`, `ashy_gray` and `ashy_contrast` cookies on the server
   and stamps the attributes onto `<html>` in the SSR HTML, so no inline script is needed.
3. `MODE_SCRIPT` (`lib/themes.ts`), with the same nonce, is the theme's inline step: it turns a first visit on
   a dark device Dark before anything is painted. It stands in `<head>`: a slow line paints an empty `<body>` before
   a script in it runs. The other nonced steps (sidebar auto-fold, fold-before-paint) open the body in `app/layout.tsx`.
4. Switching an axis sets the attribute, briefly sets `data-theme-switching` (suppressing CSS
   transitions for one frame so colours swap atomically), writes the cookie and `localStorage`
   (cross-tab sync), and updates `<meta name="theme-color">`.

### One theme for every panel on a domain

The four theme cookies are set on the **parent domain** (`lib/theme-cookie.ts`), so
`vault.example.com` and `auth.example.com` share one theme. A tab left open takes over a theme picked
in another panel when it gets focus again.

- **Which domain:** `AUTH_SCOPE` when the host is inside it, otherwise the host without its first label
  (`vault.example.com` → `example.com`). `localhost`, IP addresses and public suffixes (`github.io`)
  keep the cookie on the host.
- **Older cookies** saved on one host alone are moved to the shared domain on the next visit; a theme
  that is already shared wins.
- **Keep the defaults neutral.** Panels that share a domain should all keep `defaultTheme: "ash"` and
  `defaultGray: "graphite"`: until someone picks a theme there is no cookie, and per-panel defaults
  make siblings look unrelated.
- Sidebar, column and page-size cookies stay with their own panel.

---

## 2. CSS layering and token contract

Loaded in order inside `app/globals.css`:

```
app/globals.css   → Tailwind v4 + tw-animate-css + Base UI state variants + @theme inline
  ├── ./themes.css  → GENERATED: surfaces, texts, outlines, neutral focus ring (--ring)
  │                   and sidebar per base × level × mode, highlights with them, accent tokens
  │                   (--primary, --primary-foreground, --primary-hover, --primary-edge,
  │                   --primary-knob) per accent and mode,
  │                   highlight ink and strengths (--wash,
  │                   --hover-a, --selected-a), surface-aware state fills (ON_SURFACE),
  │                   statuses per mode, neutral charts (--chart-1..6, --heat-1..4) with the base
  ├── ./kit.css     → Tailwind @theme inline mappings, fixed neutral fills, code colours,
  │                   focus halos, shadows: identical in every theme
  └── ./ashy.css    → Project-local overrides (loaded last)
```

Components use semantic tokens only (`bg-card`, `text-muted-foreground`, `bg-primary`), never
raw colours or an opacity of a text or outline colour (COLOR.md §1 "Outlines", §2).

**The sidebar comes with the mode** (`--sidebar*`): the base's dark night colour in Light,
half a step off the page in Dark (`LADDER` rung `-0.83`). Anything inside
`[data-slot="sidebar-inner"]` or `[data-sidebar-surface]` gets the sidebar's text, control,
and state colours under the usual token names. Portaled menus (`DropdownMenu`, `ContextMenu`,
`Popover`, `Select`, `Combobox`) read `useInSidebarSurface()` and forward `data-sidebar-surface`
onto their popup when opened from inside the sidebar. Never place `data-sidebar-surface` on the
same element as `.light` or `.dark` (R22).

---

## 3. Changing colours

Follow [COLOR.md](./COLOR.md) §7 (or ask an agent to use the `ashy-color` skill). In short:

```sh
# edit scripts/palette/spec.mjs, then:
npm run palette          # regenerates; refuses and lists any broken rule
npm run palette:check    # rules + generated files up to date (CI)
npm test                 # tests/theme-colours.test.ts (R1–R23 incl. R22) + tests/color-docs.test.ts
```

`lib/themes.ts` reads ids, labels and swatches from the generated `lib/palette.generated.ts`, so
the switcher and command palette pick up a new accent or base on their own.
