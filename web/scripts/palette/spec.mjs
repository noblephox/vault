/**
 * THE ASHY PALETTE SPEC: the one place colour decisions are made.
 *
 * Everything in app/themes.css and lib/palette.generated.ts is generated from
 * this file by `npm run palette` and checked by `npm run palette:check`
 * against the rules in scripts/palette/rules.mjs. Read docs/COLOR.md before
 * changing anything here: it says which numbers are free to tune and which
 * are fixed.
 *
 * Three independent axes, plus the mode (Light, Dark):
 *   data-gray      the base: the hue and strength of the neutral tint
 *   data-theme     the accent: the hue of buttons, focus, ticks
 *   data-contrast  the level: contrast of texts and outlines, and the tint
 */

/* ── Levels (`data-contrast`) ────────────────────────────────────────────
   Crisp -> balanced -> soft: contrast falls and tint rises. A base is as
   strong in every mode. Accents are the same at every level. */
export const LEVELS = [
  {
    id: "crisp",
    label: "Crisp",
    description: "The most contrast and the least tint: sharp text, clear outlines.",
  },
  {
    id: "balanced",
    label: "Balanced",
    description: "Easy to look at, still sharp to read.",
  },
  {
    id: "soft",
    label: "Soft",
    description: "The least contrast and the most tint: gentle text, pale outlines.",
  },
]
export const DEFAULT_LEVEL = "balanced"

/* ── The engine's offsets ────────────────────────────────────────────────
   Everything below is the same for every hue (scripts/palette/engine.mjs).
   Never tune a number for one colour: R12 runs the rules on hues nobody
   picked. */

/** The share of the full tint at each level, in every mode. Crisp is close
 *  to neutral; the base shows from balanced on. */
export const TINT = [0.2, 0.55, 0.9]
/** The chroma of a full tint. */
export const FULL_TINT = 0.018
/** A base's near-white chroma limit: blended smoothly across L in [0.65, 0.92]
 *  so hues like dusk keep full chroma in Dark & Night without a step cliff. */
export const HOLD = { l: 0.95, full: 0.0328, ramp: [0.65, 0.92] }

/* What a level sets, as [crisp, balanced, soft] contrast against the card.
   The same in every mode except `muted` (Light drops further for cleaner
   primary/secondary hierarchy; Dark stays brighter because Dark popovers +
   labels stack higher). */
export const CONTRAST = {
  text: { light: [16.0, 14.0, 12.2], dark: [14.76, 13.4, 12.15] },
  // Light and Dark both maintain >= 1.55:1 primary-vs-muted hierarchy
  // while clearing 4.5:1 AA on every fill, popover, and status box (and 10%+ level steps).
  muted: { light: [8.6, 7.1, 6.2], dark: [9.03, 8.16, 7.38] },
  // Resting sidebar items, on Dark and on Light's night sidebar: a step under
  // `text`, so the current item stands out by its ink as well as its fill.
  nav: [11.2, 10.1, 9.05],
  placeholder: [6, 4.6, 3.6],
  line: [1.62, 1.42, 1.28],
  control: [3, 2.25, 2.02],
}

/* ── Unified surface brightness ladder ────────────────────────────────────
   Every neutral surface and fill sits on one geometric contrast grid:
     rung k  stands  r ** k  WCAG contrast off the card (down from #ffffff in
             Light, up from DARK_CARD in Dark; only Dark's page steps down).
   Constant contrast ratio per rung behaves almost uniformly in OKLab ΔL near
   white (Light) and dynamically widens ΔL near black (Dark), while making
   nested mixes additive in rung space (r^a * r^b = r^(a+b)). */
export const LADDER = {
  light: [1.07, 1.06, 1.053],
  dark: [1.102, 1.094, 1.084],
}

/* Fills, as rung on LADDER (or [rung, tint weight] where a role defines its own
   surface or ink vector: page, hover, label, popover, tooltip).
     row       a hovered table row or clickable card: wide, strictly below quiet (1.5)
     quiet     muted blocks, secondary buttons, read-only fields
     page      Light: airy tinted canvas below white cards; Dark: below the card (-1.44 / -1.735 / -1.89 rung by level)
     table     Dark: full-width tables, a little below the card so rows of text sit calmer; Light: the card
     popover   Dark: monotonic rung +1 above cards (0), closer to page/card yet cleanly lifted
     tooltip   Dark: monotonic rung +2.5, above popovers (+1) while clearing AAA text
     hover     anything small you point at (menu item, button)
     label     tags, neutral badges: clear even on hovered table rows
     selected  latched toggles, calendar ranges, and sidebar active/hover fills (`--sidebar-accent`)
     empty     unfilled part of meters, progress bars, sliders
     rail      Dark: the track of tabs and segmented switches, a step over quiet; Light: a label's
   Highlights always take the base, never the accent, in every mode. */
export const FILLS = {
  light: {
    row: 1.2,
    quiet: 1.5,
    page: [2.2, 1.45],
    hover: [3, 1.7],
    label: [3.5, 0.85],
    selected: 4,
    empty: 5,
  },
  dark: {
    page: [[1.44, 1.735, 1.89], 1],
    table: [[0.335, 0.42, 0.54], 1.1],
    sidebar: [0.83, 1.15],
    row: 1.2,
    quiet: 1.5,
    popover: [1, 1.2],
    hover: [2.5, 1.5],
    selected: 3.45,
    empty: 3,
    rail: 2.25,
    tooltip: [2.5, 1.2],
    label: [4.1, 1.6],
  },
}

/* How much tint the rest carries. Outlines take more than the page: a dark
   outline with no colour, beside a tint, is the muddy one. */
export const WEIGHT = {
  card: 1.15, // Dark's
  ink: 0.35,
  line: 1.6,
  off: 0.8,
  shadow: 2.5,
  chart: 1.2,
  heat: 2.4,
}

/* Contrast off the card that no level changes, or per-level [crisp, balanced, soft],
   or as a multiple of the level's control outline (`set`, a control holding a value). */
export const OUTLINE = {
  set: 1.3,
  box: [4.2, 3.3, 2.85], // an unticked box stays clearly stronger than filled-control `set` at every level
  boxHover: 1.35,
  off: { light: [2.6, 2.35, 2.1], dark: [2.25, 2, 1.82] },
  offHover: { light: [3.1, 2.8, 2.5], dark: [2.75, 2.5, 2.25] },
}

/** Dark's card lightness, by level. */
export const DARK_CARD = { crisp: 0.214, balanced: 0.235, soft: 0.258 }

/* Light's sidebar: the base's night colour. Its lightness by level and its tint,
   capped so every stacked Night sub-surface stays <= 0.045 chroma (R20). Item fill is derived
   from the night neutrals' selected step (rung 3.45) so contrast descends crisp -> soft. */
export const NIGHT = {
  l: { crisp: 0.215, balanced: 0.235, soft: 0.265 },
  tint: [0.25, 0.72, 0.92],
  maxChroma: 0.032,
}

/* The resting wash of a control (input, select, outlined button) in Dark,
   as a share of --wash; the states stack on it. Light's rest on the card. */
export const CONTROL_REST = 0.095

/* The fill of a badge or a tag in Dark, as a share of --wash: a step that reads
   as "lighter than what it is on" and stays quieter than a control. In Light it
   is white. The edge is this much of a separator's. */
export const PILL = 0.065
export const PILL_LINE = 0.9

/* `--divider`: the hairline inside a card or between table rows, as a share of
   the separator's strength. A table head's own rule stays a full `--border`. */
export const DIVIDER = 0.66

/* `--inner-line`: the line across something that lights up as a whole (a link
   card), as a share of the separator's strength. The fill rises under it, so it
   is see-through and a little stronger than a `--divider`. */
export const INNER_LINE = 0.85

/* Ash's fill in Dark, as OKLCH lightness, the same at every level: a step softer
   than the text, with room to get brighter under the pointer. */
export const ASH_FILL = { rest: 0.875, hover: 0.93 }

/* ── Fills on a surface ──────────────────────────────────────────────────
   One ink (--wash) and one share per role. A fill is always the surface it
   sits on with that share of ink laid over it, so it stands as far off the
   page, a popover or a red box as off a card. This table is the only place
   that says which role a token takes; themes.css and the rules both read it.
     ink    --wash, --line-ink or a status ink
     share  the custom property holding its strength
     over   "surface", another token, or null (see-through: it may lie on
            anything, a lit row or an open control included)
   See-through: what appears under the pointer, and every other line, so a box's
   edge is laid on the box's own fill. Solid: what must not change as its row
   lights up (the lines between rows), what holds things, and whole rows (seams).
   Dark's badges are see-through too: solid, they are dark holes in a lit row.
   A control: lit is one hover step on its own white (--control-ground; Dark's
   control is see-through, so nothing), pressed is pushed into the surface,
   disabled has no fill. Told apart everywhere (R23). */
export const ON_SURFACE = {
  "--control": ["--wash", "--control-a", "--control-ground"],
  "--chip": ["--wash", "--control-a", "--control-ground"],
  "--state-hover": ["--wash", "--hover-a", null],
  "--state-selected": ["--press-ink", "--selected-a", null],
  "--control-hover": ["--press-ink", "--control-hover-a", "--control-ground"],
  "--control-on": ["--press-ink", "--control-selected-a", null],
  "--accent": ["--wash", "--hover-a", "--surface"],
  "--table-hover": ["--wash", "--row-a", "--surface"],
  // A badge or a tag, and a badge of a status. In Dark see-through: on a lit
  // row it stands off that row as it does off a resting one. In Light on
  // white wherever it stands, lighter than any row: see-through it goes brown.
  "--pill-ground": ["--card", "--clean-a", null],
  "--pill-bg": ["--wash", "--pill-bg-a", "--pill-ground"],
  "--pill-line": ["--line-ink", "--pill-line-a", null],
  "--warn-pill": ["--warn-ink", "--warn-a", "--pill-ground"],
  "--info-pill": ["--info-ink", "--info-a", "--pill-ground"],
  "--danger-pill": ["--danger-ink", "--danger-a", "--pill-ground"],
  "--press": ["--wash", "--press-a", "--table-hover"],
  "--muted": ["--wash", "--quiet-a", "--surface"],
  "--secondary": ["--wash", "--quiet-a", "--surface"],
  "--secondary-hover": ["--wash", "--again-a", "--secondary"],
  "--control-readonly": ["--wash", "--readonly-a", "--surface"],
  "--overlay-band": ["--overlay-band-ink", "--overlay-band-a", "--surface"],
  // Tabs and Segmented: a rail, and on it the chosen part, white in Light and
  // lit in Dark. Solid: what stands in one is laid on it.
  "--segment-track": ["--wash", "--rail-a", "--surface"],
  "--segment-ground": ["--card", "--clean-a", "--segment-track"],
  "--segment-pill": ["--press-ink", "--segment-a", "--segment-ground"],
  "--label": ["--label-ink", "--label-a", "--surface"],
  "--label-hover": ["--wash", "--again-a", "--label"],
  // The empty part of a meter, a slider, a progress bar.
  "--track": ["--wash", "--track-a", "--surface"],
  "--skeleton": ["--wash", "--quiet-a", null],
  "--heat-empty": ["--wash", "--quiet-a", "--card"],
  "--code-highlight": ["--wash", "--quiet-a", null],
  "--border": ["--line-ink", "--line-a", null],
  "--surface-line": ["--line-ink", "--line-a", "--card"],
  // See-through, so it is as clear on a lit card or row as on one at rest.
  "--divider": ["--line-ink", "--divider-a", null],
  // The line across a card that lights up as a whole: it lights up with it.
  "--inner-line": ["--line-ink", "--inner-line-a", null],
  // The same line between rows that light up. Solid: it is a part of one of the
  // two rows, and see-through it would brighten with that one and not the other.
  "--row-divider": ["--line-ink", "--divider-a", "--surface"],
  // A status in Light is laid on white wherever it stands: over a tinted page
  // red turns brown. Its own colour sets it off there. Dark's is laid in place.
  "--status-ground": ["--card", "--clean-a", "--surface"],
  "--ok-bg": ["--ok-ink", "--ok-a", "--status-ground"],
  "--warn-bg": ["--warn-ink", "--warn-a", "--status-ground"],
  "--info-bg": ["--info-ink", "--info-a", "--status-ground"],
  "--danger-bg": ["--danger-ink", "--danger-a", "--status-ground"],
  "--danger-bg-hover": ["--danger-ink", "--danger-hover-a", "--status-ground"],
}

/* What paints a surface. Everything directly inside one takes it as its
   --surface and lays every fill again from there (palette.mjs surfaceBlocks):
   whatever hands down an ink also lays the fills, so no nesting can keep fills
   finished for another place. A new opaque container gets a line here, nothing
   else.
     SURFACES       the fixed ones
     FILL_SURFACES  fills that hold things themselves: a quiet block, a status
                    box. What is in a status box is laid from its own colour:
                    grey on red is mud
     CONTROLS       a control changes colour under what is in it, so the surface
                    in it is see-through. `.on-control` marks a part laid over a
                    field as its sibling (a clear button): CSS cannot see that */
export const SURFACES = {
  "--background": [".bg-background", ".bg-shell-bar"],
  "--card": [
    ".bg-card",
    ".surface",
    ".surface-divided > *",
    '.surface-alone:not(:where(td, .surface, [data-slot="card"]) *)',
  ],
  "--table": [
    '.dark .surface:has([data-slot="table-container"], [data-table-home])',
    '.dark [data-slot="table-container"]:not([data-slot="card"] *)',
    '.dark [data-slot="skeleton-table"]',
  ],
  "--popover": [".bg-popover", ".bg-floating-bar", ".cm-tooltip"],
  "--sidebar": [".bg-sidebar"],
  "--sidebar-accent": [".bg-sidebar-accent"],
}
export const CONTROLS = [
  ':is(.bg-control, .bg-control-set, .bg-chip):not([data-slot="code-editor"], [data-slot="item"]) > *',
  ".on-control",
]
/** In Light, a label on the page takes this much of its share there: the full
 *  one looks dirty beside the status badges. */
export const STILL_ON_PAGE = 0.65
export const FILL_SURFACES = {
  "--muted": [".bg-muted", ".bg-subtle", ".cm-panels"],
  "--control-readonly": [".bg-control-readonly"],
  "--overlay-band": [".bg-overlay-band"],
  "--table-hover": [".bg-table-hover"],
  "--secondary": [".bg-secondary"],
  "--label": [".bg-label"],
  "--danger-bg": [".bg-danger-bg"],
  "--warn-bg": [".bg-warn-bg"],
  "--ok-bg": [".bg-ok-bg"],
  "--info-bg": [".bg-info-bg"],
}

/* ── Bases (`data-gray`) ─────────────────────────────────────────────────
   A base is a hue, or null for none. How much of it shows is the level's
   business (TINT). Two warm bases and five cool ones, spaced by how
   different their pages look, not by equal degrees. */
export const BASES = [
  {
    id: "graphite",
    label: "Graphite",
    description: "Pure grey, no tint. Goes with every accent.",
    hue: null,
  },
  {
    id: "clay",
    label: "Clay",
    description: "Warm terracotta grey.",
    hue: 56,
  },
  {
    id: "sand",
    label: "Sand",
    description: "Warm stone, a touch of gold.",
    hue: 82,
  },
  {
    id: "moss",
    label: "Moss",
    description: "Sage green-grey.",
    hue: 139,
  },
  {
    id: "mist",
    label: "Mist",
    description: "Teal-grey, like sea fog.",
    hue: 185,
  },
  {
    id: "steel",
    label: "Steel",
    description: "Clear blue-grey.",
    hue: 228,
  },
  {
    id: "dusk",
    label: "Dusk",
    description: "Indigo-violet night.",
    hue: 277,
  },
  {
    id: "heather",
    label: "Heather",
    description: "Mauve, a dusty violet-pink.",
    hue: 326,
  },
]
export const DEFAULT_BASE = "graphite"

/* ── Accents (`data-theme`) ──────────────────────────────────────────────
   Every accent is one number: a degree on the accent curve. The curve is
   Tailwind v4's 17 hand-tuned hues at one step (ACCENT_STEP, between its
   300 and 400), interpolated between neighbouring hues
   (scripts/palette/tailwind.mjs, build.mjs onCurve), so every degree keeps
   Tailwind's by-eye lightness and chroma for that hue. From the degree:
     fill     the curve at ACCENT_STEP, the same in Light and Dark
              (--primary, --accent-mark)
     hover    Light: the curve ACCENT_HOVER_STEP darker (half a Tailwind
              step: a full step jumped too far). Dark: the fill's own hue
              ACCENT_DARK_LIFT lighter, as strong as a screen shows it. The curve's lighter step went pale (the owner's pick,
              2026-12-25)
     text     near-white where it clears 4.5:1, else near-black
   Ring, line markers and tints are solved from the fill against our own
   surfaces (R7, R15). Ash is the base itself (ASH_FILL in Dark). Accents are the same at every
   contrast level and may sit on status hues (a decision). The thirteen sit 14-38 degrees apart
   around the circle. */
export const ACCENT_STEP = 370
export const ACCENT_HOVER_STEP = 65
export const ACCENT_DARK_LIFT = 0.04
export const ACCENTS = [
  {
    id: "ash",
    label: "Ash",
    description: "The base itself: a button in its text colour, a step softer in Dark.",
    neutral: true,
  },
  { id: "flamingo", label: "Flamingo", description: "Hot pink.", hue: 0 },
  { id: "coral", label: "Coral", description: "Warm coral red.", hue: 20 },
  { id: "papaya", label: "Papaya", description: "Ripe orange-red.", hue: 34 },
  { id: "marigold", label: "Marigold", description: "Golden orange.", hue: 72 },
  { id: "citron", label: "Citron", description: "Lemon yellow.", hue: 108 },
  { id: "kiwi", label: "Kiwi", description: "Bright yellow-green.", hue: 122 },
  { id: "mint", label: "Mint", description: "Fresh green.", hue: 160 },
  { id: "lagoon", label: "Lagoon", description: "Blue-green.", hue: 180 },
  { id: "glacier", label: "Glacier", description: "Icy cyan.", hue: 200 },
  { id: "sky", label: "Sky", description: "Clear sky blue.", hue: 228 },
  { id: "cornflower", label: "Cornflower", description: "Soft blue.", hue: 252 },
  { id: "periwinkle", label: "Periwinkle", description: "Blue-violet.", hue: 274 },
  { id: "lavender", label: "Lavender", description: "Light violet.", hue: 290 },
]
export const DEFAULT_ACCENT = "ash"

export const ACCENT_MIN_CHROMA = 0.085

/* ── Bases x accents ─────────────────────────────────────────────────────
   Not every tint goes with every accent: a tinted surface and an accent
   whose hues sit at an awkward angle make each other look muddy. The
   pairing is computed from the angle between base and accent hues
   (build.mjs pairingOf), never set by hand:
     recommended  within PAIRING_ANGLES.recommended degrees: one family
     avoid        within PAIRING_ANGLES.avoid: a right-ish angle, muddy
     ok           otherwise (across the circle reads as deliberate contrast)
   Graphite and Ash go with everything. R14 checks every base has two
   recommended accents besides Ash and every accent is recommended on at
   least one tinted base. The switcher marks "avoid" with a dashed outline. */
export const PAIRING_ANGLES = { recommended: 55, avoid: [95, 130] }

/* ── The hue map ─────────────────────────────────────────────────────────
   Statuses own four fixed degrees (STATUS_HUES) and never move; accents
   sit anywhere on the curve (they may sit on a status hue, R8). Charts
   are neutral or a status (see Charts). */
export const STATUS_HUES = { danger: 25, warn: 62, ok: 154, info: 258 }

/* ── Statuses ────────────────────────────────────────────────────────────
   Generated per mode, identical for every base, level and accent:
     solid  the curve at STATUS_STEP (borders, washes, --destructive);
            in Light stepped deeper until it clears 3:1 on every card, and
            Critical always 0.08 darker than Warning
     text   the curve's chroma at the lightness that reads STATUS_TEXT on
            the card (the worst card of every base and level)
     wash   Light: the curve at STATUS_WASH_STEP, Dark: the solid, laid over the card until
            it stands STATUS_WASH off it. Light's solid is too deep for a
            fill: it made the washes dull
     line   everything filled with a state, dots included: STATUS_FILL
   Dark sits a little brighter (text 9:1, the solid a step lighter, the wash
   stronger): coloured text and fills read dimmer on dark at the same
   ratio. The one place the modes are deliberately not mirrored. */
export const STATUS_STEP = { light: 550, dark: 350 }
export const STATUS_TEXT = { light: 5.6, dark: 9 }
/** The curve step Light's washes and edges are mixed from: the solid is too deep. */
export const STATUS_WASH_STEP = 480
/** The curve step a status text takes its chroma from. */
export const STATUS_TEXT_STEP = { light: 650, dark: 250 }
/* Status words and figures without a pill (--*-label). On a badge the text
   leans on its wash; alone it has to carry the colour, and Light's badge text
   looked brown and bottle green there. Light: as full as the hue goes at the
   least contrast small text may have, warning nearer red, where a deep orange
   stays orange. Dark: the badge text with more chroma. */
export const STATUS_LABEL = {
  light: { ratio: 4.5, chroma: 0.24, hues: { danger: 22, warn: 48, ok: 152, info: 256 } },
  dark: { ratio: 8.2, times: 1.3 },
}
/** A hovered red button: this many times its wash. */
export const DANGER_HOVER = { light: 2.0, dark: 1.65 }
/** Crisp tinted red border for destructive / outline-danger buttons and error toasts,
 *  matching border-input visual weight and never weaker than disabled. */
export const DANGER_BUTTON_EDGE = { light: 2.5, dark: 2.65 }
export const STATUS_WASH = { light: 1.18, dark: 1.26 }
/** Calibrated interactive wash & border targets inside status boxes (Alert / ErrorState):
 *  Dark ctrlHover stacks cleanly ABOVE CONTROL_REST (11%), clearing >= 4.5:1 AA on popovers too. */
export const STATUS_BOX_STEPS = {
  light: { hover: 1.14, ctrlHover: 1.16, selected: 1.22, on: 1.28 },
  dark: { hover: 1.13, ctrlHover: 1.08, selected: 1.2, on: 1.09, input: 2.05 },
}

/* ── Charts ──────────────────────────────────────────────────────────────
   A chart is neutral, or it shows a status. The accent never draws data: it
   means "press this", and a chart in the brand's colour says nothing.
     neutral  --chart-1..6: greys of the base, as contrast off the card,
              strongest first. --chart-value, one measure alone, is the first.
              The first four part clearly; past six, fold into "Other".
     status   --chart-ok/warn/info/danger: everything filled with a
              state, dots and legend squares included: STATUS_FILL, [lightness,
              chroma, hue]. The owner's own pick (2026-12-25),
              one family per mode. Dark glows: green, amber, a pinkish red, sky.
              Light is a bright pastel, 1.5 to 2.3:1 on white: Critical is the
              darkest, and a word or a figure always stands beside a fill. The
              hues part for colour-blind readers in both (R17).
   Charts always pair a series with a legend, label or value, so a shade is
   never the only carrier. */
export const CHART_INK = {
  light: [7.5, 4.5, 3, 2.2, 1.75, 1.45],
  dark: [9.5, 5.6, 3.6, 2.5, 1.9, 1.55],
}
export const STATUS_FILL = {
  light: { ok: [0.843, 0.147, 151], warn: [0.858, 0.133, 79], danger: [0.762, 0.146, 10], info: [0.84, 0.079, 262] },
  dark: { ok: [0.824, 0.159, 152], warn: [0.812, 0.17, 76], danger: [0.682, 0.211, 13], info: [0.74, 0.151, 239] },
}
/** The sign on a chart mark that has no word beside it (a day cell): one dark
 *  ink on every status, in both modes. */
export const CHART_MARK = [0.2, 0, 0]
/* A heat ramp (calendars, density grids): four more greys of the base,
   quietest first, with the page's text on top (4.5:1, R10). Even steps of about
   1.23 from the empty cell up: "one" is as far from "none" as "two" from "one". */
export const HEAT_INK = { light: [1.34, 1.65, 2.02, 2.45], dark: [1.43, 1.77, 2.18, 2.68] }
