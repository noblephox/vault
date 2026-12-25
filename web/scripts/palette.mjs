#!/usr/bin/env node
/**
 * The Ashy palette generator (docs/COLOR.md). Zero dependencies.
 *
 *   node scripts/palette.mjs write    regenerates app/themes.css and
 *                                     lib/palette.generated.ts from the spec
 *   node scripts/palette.mjs check    fails when a rule breaks or the
 *                                     generated files are stale
 *   node scripts/palette.mjs report   prints every colour, for review
 *
 * The spec is scripts/palette/spec.mjs; the rules scripts/palette/rules.mjs.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import {
  LOOKS,
  ON,
  MODES,
  accentMark,
  accentTokens,
  ashButton,
  classOf,
  pairing,
  schemeOf,
  statusTokens,
  surfaces,
  tokensOf,
  washTokens,
} from "./palette/build.mjs"
import { css, fit, hex } from "./palette/color.mjs"
import { audit } from "./palette/rules.mjs"
import {
  ACCENTS,
  ASH_FILL,
  BASES,
  DEFAULT_ACCENT,
  DEFAULT_BASE,
  DEFAULT_LEVEL,
  LEVELS,
  CHART_MARK,
  DANGER_HOVER,
  ON_SURFACE,
  FILL_SURFACES,
  CONTROLS,
  STATUS_HUES,
  SURFACES,
} from "./palette/spec.mjs"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CSS_FILE = join(ROOT, "app", "themes.css")
const TS_FILE = join(ROOT, "lib", "palette.generated.ts")

/* Status edges and the invalid-field line and ring, as shares of the solid
   (spec "Statuses"). */
const STATUS_EDGE = { light: 25, dark: 35 }
const DANGER_LINE = { light: 100, dark: 100 }
const DANGER_RING = { light: 20, dark: 40 }

const val = (colour) => `${css(colour)}; /* ${hex(colour)} */`

function block(selectors, lines) {
  return `${selectors.join(",\n")} {\n${lines.map((l) => `  ${l}`).join("\n")}\n}\n`
}

const alphaLines = (alphas) =>
  Object.entries(alphas).map(([name, a]) => `${name}: ${(a * 100).toFixed(2)}%;`)

const colourLines = (tokens) =>
  Object.entries(tokens).map(([name, colour]) => `${name}: ${val(colour)}`)

/** Inside the sidebar, and a sidebar drawn elsewhere (a docs sketch). */
const IN_SIDEBAR = ':is([data-slot="sidebar-inner"], [data-sidebar-surface])'
/** Light's sidebar is night, except inside a .dark preview nested in .light.
 *  Also handles a .light preview nested inside .dark (e.g. ThemeMatrix). */
const ALL_NIGHT_SIDEBAR = `:is(:root:not(.dark), .light) ${IN_SIDEBAR}:not(.dark ${IN_SIDEBAR}), .dark .light ${IN_SIDEBAR}:not(.dark .light .dark ${IN_SIDEBAR})`

const setLines = (spot, set) =>
  ON.map((name) =>
    Array.isArray(set[name]) ? `--on-${spot}-${name}: ${val(set[name])}` : `--on-${spot}-${name}: ${(set[name] * 100).toFixed(2)}%;`
  )

/** What every fill of a set of neutrals is laid from: inks and shares, on
 *  cards and on the page (`surfaceBlocks` picks the set). */
function inkLines(cls, s) {
  const { card, page, labelHover, line, shared } = washTokens(cls, s)
  return [
    ...setLines("card", card),
    // Dark's page takes its cards' set. Said in every block: a Light block's
    // selector has no mode in it, so it matches a Dark root too.
    ...(page === card ? ON.map((name) => `--on-page-${name}: var(--on-card-${name});`) : setLines("page", page)),
    `--on-label-control-hover-a: ${(labelHover * 100).toFixed(2)}%;`,
    `--line-ink: ${val(line)}`,
    ...alphaLines(shared),
    // Light's overlay footer washes toward --on-card-wash; Dark's recesses toward --background.
    `--overlay-band-ink: var(${cls === "dark" ? "--background" : "--on-card-wash"});`,
    // What a lit control is laid on: its own white. Dark's is see-through.
    `--control-ground: ${cls === "dark" ? "transparent" : "var(--card)"};`,
  ]
}

/** The sidebar's tokens. */
function sidebarLines(mode, levelId, baseId) {
  const s = schemeOf(mode, levelId, baseId)
  const r = s.sidebar
  return [
    `--sidebar: ${val(r.fill)}`,
    `--sidebar-foreground: ${val(r.text)}`,
    `--sidebar-muted: ${val(r.muted)}`,
    `--sidebar-accent: ${val(r.item)}`,
    `--sidebar-action-hover: ${val(r.actionHover)}`,
    `--sidebar-accent-foreground: ${val(r.itemText)}`,
    // The line where the menu scrolls under its header; the edge to the page.
    `--sidebar-border: ${val(r.night ? s.night.border : s.border)}`,
    `--sidebar-edge: ${r.night ? "transparent;" : "var(--border);"}`,
    `--sidebar-ring: ${r.night ? "var(--ring-night)" : "var(--ring)"};`,
  ]
}

/** A base at a level: surfaces, texts, outlines, inks, sidebar (plus night sidebar vars in Light). */
function baseBlock(mode, levelId, baseId, selectors) {
  const s = schemeOf(mode, levelId, baseId)
  const lines = [
    ...colourLines(surfaces(mode, levelId, baseId)),
    ...inkLines(mode, s),
    ...sidebarLines(mode, levelId, baseId),
  ]
  // A black shadow on a tinted page is a grey smudge, so Light's takes the base.
  if (mode !== "dark") {
    lines.push(`--shadow-ink: ${val(s.shadow)}`)
    // Bind Light status-box input border locally so nested [data-gray][data-contrast]
    // containers resolve against their own --input instead of :root's.
    for (const n of STATUS) lines.push(`--${n}-box-input: var(--input);`)
    lines.push(
      ...asNightVars([
        ...colourLines(tokensOf(s.night)),
        ...literalNightInkLines(s.night),
      ])
    )
  }
  return block(selectors, lines)
}

/** Literal-only night ink declarations stored on Light containers (`--night-*`),
 *  avoiding eager `var()` resolution against Light's values on <html>. */
function literalNightInkLines(night) {
  const { card, labelHover, line, shared } = washTokens("dark", night)
  return [
    ...setLines("card", card),
    `--on-label-control-hover-a: ${(labelHover * 100).toFixed(2)}%;`,
    `--line-ink: ${val(line)}`,
    ...alphaLines(shared),
    "--control-ground: transparent;",
  ]
}

/** Prefix every token name in lines with `--night-` so Light containers hand
 *  down night values by DOM proximity (avoiding nested-theme selector clashes). */
const asNightVars = (lines) => lines.map((line) => line.replace(/^--/, "--night-"))

/** All night-sidebar token names bound inside Light's night sidebar.
 *  `var()`-bearing tokens (--on-page-*, --control) are declared
 *  directly here so they evaluate against night's own --wash and --control-a. */
function nightSidebarBindings(levelId, baseId) {
  const { night } = schemeOf("light", levelId, baseId)
  const raw = [
    ...colourLines(tokensOf(night)),
    ...literalNightInkLines(night),
  ]
  return [
    ...raw.map((line) => {
      const name = line.slice(0, line.indexOf(":"))
      return `${name}: var(--night-${name.slice(2)});`
    }),
    ...ON.map((name) => `--on-page-${name}: var(--on-card-${name});`),
    "--overlay-band-ink: var(--background);",
  ]
}

const ROOTS = [":root", ".light", ".dark"]
const FILLED = `:is(${Object.values(FILL_SURFACES).flat().join(", ")})`
const STATUS = Object.keys(STATUS_HUES)

/**
 * Every fill is finished where its inks are set, and only there: `place` is the
 * one way to hand down a surface or an ink, and whatever it names also lays
 * every fill again (the last block). So a fill is always computed from what it
 * stands on, for children, grandchildren, parts laid over a field, status
 * boxes and nested theme roots alike. All of it weighs nothing (`:where`), so
 * the order here decides: from the outermost rule to the most particular one.
 */
function surfaceBlocks() {
  const out = []
  const placed = []
  const rule = (selectors, lines) => out.push(block([selectors].flat().map((x) => `:where(${x})`), lines))
  const place = (selectors, lines) => {
    rule(selectors, lines)
    placed.push(...[selectors].flat())
  }
  const inks = (spot) => ON.map((name) => `--${name}: var(--on-${spot}-${name});`)
  const labels = (spot) =>
    STATUS.flatMap((n) => ["label", "icon"].map((x) => `--${n}-${x}: var(--on-${spot}-${n}-${x});`))

  for (const [token, painters] of Object.entries(SURFACES)) {
    const spot = token === "--background" ? "page" : "card"
    place(`:is(${painters.join(", ")}) > *`, [
      `--surface: var(${token});`,
      "--input: var(--surface-input);",
      ...inks(spot),
      ...labels(spot),
    ])
  }
  // Direct `.surface-divided > *` cells paint var(--card) themselves, so they
  // inherit card inks directly (not only their children).
  place(".surface-divided > *", [
    "--surface: var(--card);",
    "--input: var(--surface-input);",
    ...inks("card"),
    ...labels("card"),
  ])
  // A fill that holds things names its colour as --within: an element cannot
  // read its parent's --muted and lay its own from it under one name. Straight
  // inside another such fill it needs a second name, for the same reason.
  for (const [token, painters] of Object.entries(FILL_SURFACES)) {
    rule(painters.join(", "), [`--within: var(${token});`])
    rule(`${FILLED} > :is(${painters.join(", ")})`, ["--within: inherit;", `--within-2: var(${token});`])
  }
  place(`${FILLED} > *`, [
    "--surface: var(--within);",
    "--input: var(--surface-input);",
    ...inks("card"),
    ...labels("card"),
  ])
  place(`${FILLED} > ${FILLED} > *`, [
    "--surface: var(--within-2);",
    "--input: var(--surface-input);",
    ...inks("card"),
    ...labels("card"),
  ])
  // On Light quiet blocks (card-laid or page-laid, including CodeMirror panels and table-hover)
  // and labels, white controls step one hover past the parent fill.
  rule(".bg-muted, .bg-subtle, .bg-control-readonly, .bg-overlay-band, .bg-secondary, .bg-table-hover, .cm-panels", [
    "--within-quiet-hover: var(--quiet-control-hover-a);",
  ])
  place(":is(.bg-muted, .bg-subtle, .bg-control-readonly, .bg-overlay-band, .bg-secondary, .bg-table-hover, .cm-panels) > *", [
    "--control-hover-a: var(--within-quiet-hover);",
  ])
  place(".bg-label > *", [
    "--control-hover-a: var(--on-label-control-hover-a);",
  ])
  // On quiet blocks and labels, bare status words/icons step onto quiet-ground inks
  // so they clear WCAG AA 4.5:1 / 3:1 without darkening card/row status labels.
  rule(
    ":is(.bg-muted, .bg-subtle, .bg-secondary, .bg-control-readonly, .bg-overlay-band, .bg-label, .cm-panels), :is(.bg-muted, .bg-subtle, .bg-secondary, .bg-control-readonly, .bg-overlay-band, .bg-label, .cm-panels) > *",
    labels("quiet")
  )
  // Editable CodeEditor paints bg-control (white card in Light, 11% wash in Dark) and hosts nested UI.
  // In Light, bg-control is white (--card) everywhere; in Dark, inherit container --surface inside
  // popovers/dialogs/sidebar so .cm-panels never inverts darker than Dark --popover.
  place('[data-slot="code-editor"].bg-control > *', [
    "--surface: var(--card);",
    ...inks("card"),
    ...labels("card"),
  ])
  place('.dark :is(.bg-popover, .bg-floating-bar) [data-slot="code-editor"].bg-control > *', [
    "--surface: var(--popover);",
    ...inks("card"),
    ...labels("card"),
  ])
  place(`:is(${ALL_NIGHT_SIDEBAR}) :is(.bg-popover, .bg-floating-bar) [data-slot="code-editor"].bg-control > *`, [
    "--surface: var(--popover);",
    ...inks("card"),
    ...labels("card"),
  ])
  // Tab/segmented tracks & active pills propagate --surface to content inside triggers
  // (e.g. count tags) without re-laying --segment-track/--segment-pill on the trigger itself.
  // Capture the parent track fill in --seg-track-bg before ON_SURFACE re-lays --segment-track
  // on children, so Dark & Night active-tab count tags recess onto the real track fill (R1).
  const ACTIVE_SEG =
    ':is(.bg-segment-pill, .bg-segment-track > :is([data-slot="tabs-trigger"][data-active], [data-slot="segmented-item"][aria-checked="true"], [role="radio"][aria-checked="true"]))'
  rule(".bg-segment-track", [
    "--seg-within: var(--segment-track);",
    "--seg-track-bg: var(--segment-track);",
  ])
  rule(ACTIVE_SEG, ["--seg-within: var(--segment-pill);"])
  place(":is(.bg-segment-track > * > *, .bg-segment-pill > *)", [
    "--surface: var(--seg-within);",
    ...inks("card"),
    ...labels("card"),
  ])
  place(CONTROLS, ["--surface: transparent;", ...inks("card"), ...labels("card")])
  // In a status box, highlights use calibrated status-ink shares (spec STATUS_BOX_STEPS)
  // so interactive controls clear >= 4.5:1 AA and Dark outline buttons keep crisp borders.
  for (const n of STATUS) {
    const statusInks = [
      `--wash: var(--${n}-ink);`,
      `--label-ink: var(--${n}-ink);`,
      `--press-ink: var(--${n}-ink);`,
      `--input: var(--${n}-box-input);`,
      ...ON.filter((x) => x.endsWith("-a") && x !== "overlay-band-a").map((x) => {
        const share =
          x === "pill-bg-a"
            ? "box-pill-a"
            : x === "control-selected-a" || x === "segment-a"
              ? "on-a"
              : x === "control-hover-a" || x === "quiet-control-hover-a"
                ? "box-ctrl-hover-a"
                : x === "selected-a"
                  ? "lit-a"
                  : x === "hover-a" || x === "again-a"
                    ? "box-hover-a"
                    : "a"
        return `--${x}: var(--${n}-${share});`
      }),
    ]
    place(`.bg-${n}-bg > *`, statusInks)
    place(`.bg-${n}-bg :is(.bg-control, .bg-control-set, .bg-chip) > *`, statusInks)
    place(`.bg-${n}-bg .on-control`, statusInks)
  }
  place(IN_SIDEBAR, ["--surface: var(--sidebar);", ...inks("card"), ...labels("card")])
  place(ROOTS, ["--surface: var(--background);", ...inks("page"), ...labels("page")])
  // In one rule, under its own @supports: Tailwind writes a fallback for every
  // color-mix() outside one, as a rule of its own. That made 64 copies of this
  // list, each tried on every element of a page at every restyle, and a click
  // on a table froze it for most of a second (tests/surface-cost.test.ts).
  rule(
    placed,
    Object.entries(ON_SURFACE).map(
      ([name, [ink, share, over]]) =>
        `${name}: color-mix(in srgb, var(${ink}) var(${share}), ${over ? `var(${over})` : "transparent"});`
    )
  )
  out.push(`@supports (color: color-mix(in srgb, red, red)) {\n${out.pop()}}\n`)
  // Inside Dark & Night active tab triggers, recess stepped fills (--label, --table-hover)
  // onto the captured parent track fill (--seg-track-bg) instead of stacking another white wash
  // onto --segment-pill (R1). Excludes .dark .light nested Light previews.
  rule(
    [
      `.dark ${ACTIVE_SEG}:not(.dark .light *) > *`,
      `:is(${ALL_NIGHT_SIDEBAR}) ${ACTIVE_SEG} > *`,
    ],
    ["--label: var(--seg-track-bg);", "--table-hover: var(--seg-track-bg);"]
  )
  // Popover rows hover to --accent (stronger than --table-hover): re-anchor --press
  // off --accent using --press-a so nested buttons clear >= 1.15:1 everywhere (incl. Dark Soft Mist).
  rule(
    '[data-slot="popover-content"] .row-host',
    ["--press: color-mix(in srgb, var(--wash) var(--press-a), var(--accent));"]
  )
  // What is disabled has no fill so it never reads as lit or resting (including
  // decorative checkboxes inside disabled menu/listbox items, disabled choice cards,
  // wrapped FilterField triggers like clearable DateField, and FilterToggle).
  rule(
    ':is(.bg-control, .bg-control-set, .bg-chip):is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]), :has([data-slot="input-group-control"]:is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])))), :is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])) :is(.bg-control, .bg-control-set, .bg-chip, [data-slot="option-checkbox"], [data-slot="dropdown-menu-checkbox-item-indicator"], [data-slot="context-menu-checkbox-item-indicator"]), [data-slot="field-label"]:has(> [data-slot="field"] :is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]))), [data-slot="combobox-chips"]:has(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])), [data-slot="filter-field"]:is([data-disabled]:not([data-disabled="false"]), :has(:is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"])))), [data-slot="filter-toggle"]:is(:disabled, [aria-disabled="true"], [data-disabled]:not([data-disabled="false"]))',
    ["--control: transparent;", "--chip: transparent;", "--control-readonly: transparent;"]
  )
  // Prevent Dark double-stacking of bg-control on inner controls inside choice cards and outline Items.
  rule(
    ':is([data-slot="field-label"]:has(> [data-slot="field"]), [data-slot="item"][data-variant="outline"]) :is([data-slot="checkbox"], [data-slot="radio-group-item"], [data-slot="button"][data-variant="outline"], [data-slot="input"], [data-slot="select-trigger"], [data-slot="textarea"], [data-slot="input-group"])',
    ["--control: transparent;"]
  )
  return out
}

/** Ash is the text colour of wherever it stands, the night sidebar included;
 *  its fill in Dark a step darker than the text (spec ASH_FILL). */
const ashFill = (l) => `oklch(from var(--foreground) ${l} c h)`
const ashLines = (mode) => [
        `--primary: ${mode === "light" ? "var(--foreground)" : ashFill(ASH_FILL.rest)};`,
        "--primary-foreground: var(--card);",
        "--primary-edge: var(--foreground);",
        "--primary-knob: var(--card);",
        `--primary-hover: ${mode === "light" ? "color-mix(in oklab, var(--foreground) 86%, var(--card))" : ashFill(ASH_FILL.hover)};`,
        "--ring: var(--muted-foreground);",
      ]

function accentBlock(mode, levelId, accentId, selectors) {
  const t = accentTokens(mode, levelId, accentId)
  const lines = t.neutral
    ? ashLines(mode)
    : [
        `--primary: ${val(t.primary)}`,
        `--primary-foreground: ${val(t.ink)}`,
        `--primary-hover: ${val(t.hover)}`,
        "--ring: var(--muted-foreground);",
        `--primary-edge: ${val(t.edge)}`,
        `--primary-knob: ${val(t.knob)}`,
      ]
  lines.push(t.neutral ? "--accent-mark: var(--foreground);" : `--accent-mark: ${val(accentMark(accentId))}`)
  if (mode === "light") {
    if (t.neutral) {
      lines.push(
        "--ring-night: var(--sidebar-muted);",
        "--primary-night: initial;",
        "--primary-fg-night: initial;",
        "--primary-hover-night: initial;",
        "--primary-edge-night: initial;",
        "--primary-knob-night: initial;",
        "--accent-mark-night: initial;"
      )
    } else {
      const darkT = accentTokens("dark", levelId, accentId)
      lines.push(
        "--ring-night: var(--sidebar-muted);",
        `--primary-night: ${val(darkT.primary)}`,
        `--primary-fg-night: ${val(darkT.ink)}`,
        `--primary-hover-night: ${val(darkT.hover)}`,
        `--primary-edge-night: ${val(darkT.edge)}`,
        `--primary-knob-night: ${val(darkT.knob)}`,
        `--accent-mark-night: ${val(accentMark(accentId))}`
      )
    }
  }
  return block(selectors, lines)
}

/** R22: kit.css never sets a fill, a surface or an ink the generator lays, and
 *  never reads one from a theme root or through a `--color-*` name, which
 *  Tailwind finishes at :root: such a copy is laid for the page and worn
 *  everywhere. Also ensures `[data-sidebar-surface]` is never combined on the
 *  same element as `.light` or `.dark`. */
export function kitErrors(css = readFileSync(join(ROOT, "app", "kit.css"), "utf8")) {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const laid = [
    ...Object.keys(ON_SURFACE),
    "--surface",
    "--within",
    "--within-2",
    "--within-quiet-hover",
    "--seg-within",
    "--seg-track-bg",
    "--overlay-band-ink",
    "--line-ink",
    "--line-a",
    "--clean-a",
    ...ON.map((n) => `--${n}`),
  ]
  const errors = laid
    .filter((name) => new RegExp(`(^|[;{\\s])${name}\\s*:`).test(code))
    .map((name) => `R22 app/kit.css: ${name} is generated (spec ON_SURFACE), not set here`)
  const outside = code.replace(/@theme inline \{[^}]*\}/g, "")
  for (const [, name] of outside.matchAll(/var\((--color-[\w-]+)/g))
    errors.push(`R22 app/kit.css: var(${name}) is finished at :root; use the token or @apply`)
  for (const [, selector, body] of outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const isThemeRoot =
      /(^|[\s,;])(:root|\.light|\.dark)(\[[^\]]+\])*\s*(,|$)/.test(selector.trim()) ||
      /:is\(\s*(:root|\.light|\.dark)(\s*,\s*(:root|\.light|\.dark))*\s*\)/.test(selector.trim())
    if (isThemeRoot)
      for (const [, own, value] of body.matchAll(/(--[\w-]+)\s*:([^;]+);/g))
        // --surface-line is laid on the card; --border is translucent (no --surface).
        for (const name of laid.filter((x) => x !== "--surface-line" && x !== "--border"))
          if (new RegExp(`var\\(${name}[\\s,)]`).test(value))
            errors.push(`R22 app/kit.css: ${own} reads ${name} at a theme root`)
    if (/(\.(light|dark)\[data-sidebar-surface|\[data-sidebar-surface[^\]]*\]\.(light|dark))/.test(selector))
      errors.push(`R22 app/kit.css: do not combine [data-sidebar-surface] with .light/.dark on the same element`)
  }
  // R22 across components, app, lib & hooks: never read Tailwind's :root-resolved var(--color-*),
  // and never combine data-sidebar-surface with .light/.dark on the same JSX element.
  const walk = (dir) => {
    if (!existsSync(dir)) return []
    const found = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) found.push(...walk(full))
      else if (/\.(tsx?|css)$/.test(entry.name)) found.push(full)
    }
    return found
  }
  const findJsxTagsWithSidebarSurface = (src) => {
    const tags = []
    let idx = 0
    while ((idx = src.indexOf("data-sidebar-surface", idx)) !== -1) {
      let start = idx
      while (start > 0 && src[start] !== "<") start--
      let end = start + 1
      let braceDepth = 0
      let quote = null
      while (end < src.length) {
        const ch = src[end]
        if (quote) {
          if (ch === "\\" && end + 1 < src.length) end++
          else if (ch === quote) quote = null
        } else if (ch === '"' || ch === "'" || ch === "`") {
          quote = ch
        } else if (ch === "{") {
          braceDepth++
        } else if (ch === "}") {
          if (braceDepth > 0) braceDepth--
        } else if (ch === ">" && braceDepth === 0) {
          break
        }
        end++
      }
      if (src[start] === "<" && /^<[A-Za-z]/.test(src.slice(start, start + 2)) && end >= idx) {
        tags.push(src.slice(start, end + 1))
      }
      idx = Math.max(end + 1, idx + 20)
    }
    return tags
  }
  const roots = ["components", "app", "lib", "hooks"].flatMap((d) => walk(join(ROOT, d)))
  for (const file of roots) {
    const rel = file.slice(ROOT.length + 1)
    if (rel === "app/kit.css" || rel === "app/globals.css" || rel === "app/themes.css") continue
    const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    for (const [, name] of text.matchAll(/var\((--color-[\w-]+)/g))
      errors.push(`R22 ${rel}: var(${name}) is finished at :root; use the semantic CSS variable`)
    if (file.endsWith(".tsx")) {
      for (const tag of findJsxTagsWithSidebarSurface(text)) {
        if (/className\s*=\s*(?:"[^"]*\b(light|dark)\b[^"]*"|\{[^}]*\b(light|dark)\b[^}]*\})/.test(tag))
          errors.push(`R22 ${rel}: never combine data-sidebar-surface with .light/.dark on the same element`)
      }
    }
  }
  return errors
}

/** The names that only repeat another token. */
function aliasBlock(selectors) {
  return block(selectors, [
    ...["card", "popover", "secondary", "accent"].map((x) => `--${x}-foreground: var(--foreground);`),
    "--chart-value: var(--chart-1);",
  ])
}

export function renderCss() {
  const out = []
  out.push(`/*
 * GENERATED by scripts/palette.mjs from scripts/palette/spec.mjs.
 * Do not edit by hand: change the spec, run \`npm run palette\`.
 * The rules every value here passes are in docs/COLOR.md.
 *
 * On <html> (and on any preview container):
 *   data-mode      mode: light (.light, with the base's night sidebar), dark (.dark)
 *   data-gray      base: ${BASES.map((b) => b.id).join(", ")}
 *   data-theme     accent: ${ACCENTS.map((a) => a.id).join(", ")}
 *   data-contrast  level: ${LEVELS.map((l) => l.id).join(", ")}
 * ${DEFAULT_BASE} / ${DEFAULT_ACCENT} / ${DEFAULT_LEVEL} also apply to :root and .light / .dark alone.
 * A container that sets one axis must set all of them.
 */

:root {
  --radius: 0.625rem;
}
`)
  for (const mode of MODES) {
    out.push(`/* ── ${mode}: surfaces, texts, outlines, highlights and sidebar of a base ── */`)
    out.push(baseBlock(mode, DEFAULT_LEVEL, DEFAULT_BASE, mode === "light" ? [":root", ".light"] : [".dark"]))
    for (const lv of LEVELS)
      for (const b of BASES)
        out.push(
          baseBlock(mode, lv.id, b.id, [
            mode === "dark"
              ? `.dark[data-gray="${b.id}"][data-contrast="${lv.id}"]`
              : `[data-gray="${b.id}"][data-contrast="${lv.id}"]:not(.dark)`,
          ])
        )
  }
  out.push("/* ── Light's night sidebar bindings ── */")
  out.push(block([ALL_NIGHT_SIDEBAR], nightSidebarBindings(DEFAULT_LEVEL, DEFAULT_BASE)))
  out.push(`/* ── Statuses: generated per mode, the same for every base, level and
   accent (spec "Statuses"). --destructive is the danger solid. */`)
  for (const mode of MODES) {
    const t = statusTokens(mode)
    const lines = [`--chart-mark: ${val(CHART_MARK)}`]
    for (const [name, x] of Object.entries(t)) {
      const solid = val(x.solid).replace(/;.*$/, "")
      const pigment = val(x.pigment).replace(/;.*$/, "")
      if (name === "danger") lines.push(`--destructive: ${val(x.solid)}`)
      else lines.push(`--${name}: ${val(x.solid)}`)
      lines.push(`--${name}-fg: ${val(x.text)}`)
      // The word on its own, on a card, on the page, and on quiet blocks.
      lines.push(
        `--on-card-${name}-label: ${val(x.label)}`,
        `--on-page-${name}-label: ${val(x.pageLabel)}`,
        `--on-quiet-${name}-label: ${val(x.quietLabel)}`
      )
      lines.push(
        `--on-card-${name}-icon: ${val(x.icon)}`,
        `--on-page-${name}-icon: ${val(x.pageIcon)}`,
        `--on-quiet-${name}-icon: ${val(x.quietIcon)}`
      )
      // The wash: this ink at this share over the surface (spec ON_SURFACE).
      const dangerHover = typeof DANGER_HOVER === "number" ? DANGER_HOVER : DANGER_HOVER[mode]
      lines.push(`--${name}-ink: ${val(x.pigment)}`)
      lines.push(`--${name}-a: ${(x.alpha * 100).toFixed(1)}%;`)
      lines.push(`--${name}-box-hover-a: ${(x.boxHoverAlpha * 100).toFixed(1)}%;`)
      lines.push(`--${name}-box-pill-a: ${mode === "dark" ? `${(x.boxHoverAlpha * 100).toFixed(1)}%` : "0%"};`)
      lines.push(`--${name}-box-ctrl-hover-a: ${(x.boxCtrlHoverAlpha * 100).toFixed(1)}%;`)
      lines.push(`--${name}-lit-a: ${(x.boxSelectedAlpha * 100).toFixed(1)}%;`)
      lines.push(`--${name}-on-a: ${(x.boxOnAlpha * 100).toFixed(1)}%;`)
      if (x.boxInput) lines.push(`--${name}-box-input: ${val(x.boxInput)}`)
      lines.push(`--chart-${name}: ${val(x.line)}`)
      // The soft border of a status surface (badge, alert, toast, outline).
      lines.push(`--${name}-edge: oklch(from ${pigment} l c h / ${STATUS_EDGE[mode]}%);`)
      if (name === "danger") {
        // Invalid fields: the border, the focus ring, and the hovered wash.
        lines.push(`--danger: ${val(x.solid)}`)
        lines.push(`--danger-line: oklch(from ${solid} l c h / ${DANGER_LINE[mode]}%);`)
        lines.push(`--danger-button-edge: ${val(x.buttonEdge)}`)
        lines.push(`--danger-ring: oklch(from ${solid} l c h / ${DANGER_RING[mode]}%);`)
        lines.push(`--danger-hover-a: ${(Math.min(0.95, x.alpha * dangerHover) * 100).toFixed(1)}%;`)
      }
    }
    out.push(
      block(
        mode === "light" ? [":root", ".light"] : [".dark", ALL_NIGHT_SIDEBAR],
        lines
      )
    )
  }
  out.push("/* ── Aliases ── */")
  out.push(aliasBlock([":root", ".light", ".dark", ALL_NIGHT_SIDEBAR]))
  for (const mode of MODES) {
    out.push(`/* ── Accents, ${mode} ── */`)
    out.push(
      accentBlock(
        mode,
        DEFAULT_LEVEL,
        DEFAULT_ACCENT,
        mode === "light" ? [":root", ".light"] : [".dark"]
      )
    )
    for (const a of ACCENTS) {
      out.push(
        accentBlock(mode, DEFAULT_LEVEL, a.id, [
          mode === "light" ? `[data-theme="${a.id}"]:not(.dark)` : `.dark[data-theme="${a.id}"]`,
        ])
      )
    }
  }
  out.push("/* ── Accents in the night sidebar ── */")
  out.push(
    block(
      [ALL_NIGHT_SIDEBAR],
      [
        `--primary: var(--primary-night, ${ashFill(ASH_FILL.rest)});`,
        "--primary-foreground: var(--primary-fg-night, var(--card));",
        `--primary-hover: var(--primary-hover-night, ${ashFill(ASH_FILL.hover)});`,
        "--primary-edge: var(--primary-edge-night, var(--foreground));",
        "--primary-knob: var(--primary-knob-night, var(--card));",
        "--accent-mark: var(--accent-mark-night, var(--foreground));",
        "--ring: var(--ring-night);",
        "--sidebar-primary: var(--primary);",
        "--sidebar-primary-foreground: var(--primary-foreground);",
        "color-scheme: dark;",
      ]
    )
  )
  out.push("/* ── Surfaces: what a fill stands on ── */")
  out.push(...surfaceBlocks())
  out.push(`/* Sidebar accent tokens mirror the active accent on every themed container. */
:where(:root),
:where([data-theme]) {
  --sidebar-primary: var(--primary);
  --sidebar-primary-foreground: var(--primary-foreground);
}
`)
  return out.join("\n")
}

export function renderTs() {
  const swatch = (mode, lv, a) => {
    if (a.neutral) {
      const n = schemeOf(mode, lv.id, "graphite")
      return { fill: css(ashButton(mode, n).primary), ink: css(n.card) }
    }
    // The switcher shows the accent's fill.
    const t = accentTokens(mode, lv.id, a.id)
    return { fill: css(accentMark(a.id)), ink: css(t.ink) }
  }
  const perLevel = (fn) =>
    Object.fromEntries(MODES.map((m) => [m, Object.fromEntries(LEVELS.map((lv) => [lv.id, fn(m, lv)]))]))
  const accents = ACCENTS.map((a) => ({
    id: a.id,
    label: a.label,
    description: a.description,
    swatch: perLevel((m, lv) => swatch(m, lv, a)),
  }))
  const bases = BASES.map((b) => ({
    id: b.id,
    label: b.label,
    description: b.description,
    // Far stronger than the real tint: at a swatch's size that reads as grey.
    swatch: perLevel(() => ({
      fill: css(fit([0.72, b.hue === null ? 0 : 0.096, b.hue ?? 0])),
      ink: css([0.2, 0, 0]),
    })),
  }))
  const levels = LEVELS.map((l) => ({ id: l.id, label: l.label, description: l.description }))
  const pageBg = Object.fromEntries(
    LOOKS.map((m) => [
      m,
      Object.fromEntries(
        LEVELS.map((lv) => [
          lv.id,
          Object.fromEntries(
            BASES.map((b) => [b.id, hex(schemeOf(m, lv.id, b.id).page)])
          ),
        ])
      ),
    ])
  )
  const j = (x) => JSON.stringify(x, null, 2)
  return `/*
 * GENERATED by scripts/palette.mjs from scripts/palette/spec.mjs.
 * Do not edit by hand: change the spec, run \`npm run palette\`.
 */

export const ACCENT_IDS = ${j(ACCENTS.map((a) => a.id))} as const
export const BASE_IDS = ${j(BASES.map((b) => b.id))} as const
export const LEVEL_IDS = ${j(LEVELS.map((l) => l.id))} as const

export const DEFAULT_ACCENT = ${j(DEFAULT_ACCENT)} as const
export const DEFAULT_BASE = ${j(DEFAULT_BASE)} as const
export const DEFAULT_LEVEL = ${j(DEFAULT_LEVEL)} as const

export const ACCENT_DATA = ${j(accents)} as const

export const BASE_DATA = ${j(bases)} as const

export const LEVEL_DATA = ${j(levels)} as const

/** Page background hex per mode × level × base (for SSR viewport themeColor). */
export const PAGE_BG = ${j(pageBg)} as const

/** How well each accent goes with each base: docs/COLOR.md, "Bases x accents". */
export const PAIRING = ${j(pairing())} as const
`
}

function report() {
  for (const mode of LOOKS)
    for (const lv of LEVELS) {
      console.log(`\n${mode} / ${lv.id}`)
      for (const b of BASES)
        console.log(
          `  ${b.id.padEnd(9)} ${Object.entries(surfaces(mode, lv.id, b.id)).map(([name, x]) => `${name.slice(2)} ${hex(x)}`).join("  ")}`
        )
      for (const a of ACCENTS) {
        const t = accentTokens(classOf(mode), lv.id, a.id)
        if (!t.neutral)
          console.log(`  ${a.id.padEnd(9)} fill ${hex(t.primary)} ink ${hex(t.ink)} hover ${hex(t.hover)} ring ${hex(t.ring)}`)
      }
    }
}

const isCliEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (isCliEntry) {
  const command = process.argv[2] ?? "check"
  const errors = [...audit(), ...kitErrors()]
  if (command === "report") {
    report()
  } else if (command === "write") {
    if (errors.length) {
      console.error(`Palette breaks ${errors.length} rule(s); nothing written:\n${errors.join("\n")}`)
      process.exit(1)
    }
    writeFileSync(CSS_FILE, renderCss())
    writeFileSync(TS_FILE, renderTs())
    console.log("Wrote app/themes.css and lib/palette.generated.ts.")
  } else if (command === "check") {
    const stale = [
      [CSS_FILE, renderCss()],
      [TS_FILE, renderTs()],
    ]
      .filter(([file, text]) => {
        try {
          return readFileSync(file, "utf8") !== text
        } catch {
          return true
        }
      })
      .map(([file]) => file.slice(ROOT.length + 1))
    if (errors.length) console.error(`Palette breaks ${errors.length} rule(s):\n${errors.join("\n")}`)
    if (stale.length) console.error(`Stale (run npm run palette): ${stale.join(", ")}`)
    if (errors.length || stale.length) process.exit(1)
    console.log(
      `Palette OK: ${BASES.length} bases x ${ACCENTS.length} accents x ${LEVELS.length} levels x ${LOOKS.length} modes pass every rule.`
    )
  } else {
    console.error(`Unknown command ${command}: use write, check or report.`)
    process.exit(1)
  }
}
