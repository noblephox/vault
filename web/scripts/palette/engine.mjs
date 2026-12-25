/**
 * The neutral engine. Every surface, text, outline and highlight is
 *
 *   a role    how far it stands off the card (a contrast ratio) and how much
 *             of the tint it carries: one table for every hue (spec FILLS,
 *             CONTRAST)
 *   a level   crisp, balanced, soft: contrast falls and tint rises (spec
 *             CONTRAST, TINT)
 *   a hue     any degree, or null for none. Never looked at by name.
 *
 * Hues differ in how much colour they can hold at a lightness (yellow a lot
 * near white, blue little). `tinted` allows for that, and is the only place that
 * knows about hue.
 */
import { contrast, fit, fromSrgb, maxChroma, overlay, srgb } from "./color.mjs"
import {
  CHART_INK,
  CONTRAST,
  DARK_CARD,
  FILLS,
  FULL_TINT,
  HEAT_INK,
  HOLD,
  LADDER,
  LEVELS,
  NIGHT,
  OUTLINE,
  TINT,
  WEIGHT,
} from "./spec.mjs"

/** The two modes: Light (with the base's night sidebar) and Dark. */
export const LOOKS = ["light", "dark"]
/** The class a mode's colours hang on. */
export const classOf = (mode) => (mode === "dark" ? "dark" : "light")

const levelIndex = (levelId) => LEVELS.findIndex((l) => l.id === levelId)

const holds = new Map()
/** A base's chroma for an amount of tint: near-white hues blend smoothly into
 *  HOLD across HOLD.ramp [lo, hi] so Dark & Night keep full chroma with no cliff. */
export function tinted(hue, amount, l = HOLD.l) {
  const [lo, hi] = HOLD.ramp
  if (l <= lo) return FULL_TINT * amount
  if (!holds.has(hue))
    holds.set(hue, Math.min(1, maxChroma(HOLD.l, hue) / HOLD.full))
  const hold = holds.get(hue)
  if (l >= hi) return FULL_TINT * amount * hold
  const t = (l - lo) / (hi - lo)
  const s = t * t * (3 - 2 * t)
  return FULL_TINT * amount * (1 + (hold - 1) * s)
}

function at(l, hue, amount, maxC = Infinity) {
  if (hue === null || amount <= 0) return [l, 0, 0]
  return fit([
    l,
    Math.min(tinted(hue, amount, l), maxChroma(l, hue) * 0.95, maxC),
    hue,
  ])
}

/** The colour standing `ratio` off an anchor: way -1 darker, 1 lighter. */
export function off(anchor, ratio, way, hue, amount, maxC = Infinity) {
  let [lo, hi] = way < 0 ? [0, anchor[0]] : [anchor[0], 1]
  let colour = anchor
  for (let i = 0; i < 24; i++) {
    const l = (lo + hi) / 2
    colour = at(l, hue, amount, maxC)
    const far = contrast(colour, anchor) > ratio
    if (way < 0 ? far : !far) lo = l
    else hi = l
  }
  return colour
}

const schemes = new Map()

/**
 * Every neutral of a mode, a level and a base hue (null: no hue). Highlights
 * included: they take the base in every mode, never the accent. Light pairs
 * an airy tinted canvas and white cards with the base's dark night sidebar.
 */
export function scheme(mode, levelId, baseHue) {
  const key = `${mode}/${levelId}/${baseHue}`
  if (!schemes.has(key)) schemes.set(key, solve(mode, levelId, baseHue))
  return schemes.get(key)
}

function solve(mode, levelId, base) {
  const i = levelIndex(levelId)
  const t = TINT[i]
  const card =
    mode === "dark" ? at(DARK_CARD[levelId], base, t * WEIGHT.card) : [1, 0, 0]
  const s = neutrals(classOf(mode), i, base, card, t, FILLS[mode])
  // Light's sidebar is a Dark surface whose card is the night colour: every
  // neutral inside it (and the sidebar's own text & active item) comes from
  // the same offsets, capped below 0.045 chroma.
  if (mode === "light") {
    const nightFill = at(NIGHT.l[levelId], base, NIGHT.tint[i], NIGHT.maxChroma)
    s.night = neutrals("dark", i, base, nightFill, NIGHT.tint[i], FILLS.dark, NIGHT.maxChroma)
  }
  s.sidebar = sidebar(mode, levelId, base, s)
  return s
}

/** Every neutral around a card: Light's steps go down from it, Dark's up. */
function neutrals(cls, i, base, card, t, look = FILLS[cls], maxC = Infinity) {
  const dark = cls === "dark"
  const k = CONTRAST
  const way = dark ? 1 : -1
  const own = FILLS[cls]
  const step = LADDER[cls][i]
  const hoverWeight = own.hover[1]
  const rung = (spec, dir = way) => {
    const [rawN, weight] = Array.isArray(spec) ? spec : [spec, hoverWeight]
    const n = Array.isArray(rawN) ? rawN[i] : rawN
    return off(card, step ** n, dir, base, t * weight, maxC)
  }
  const ink = (ratio) => off(card, ratio, way, base, t * WEIGHT.ink, maxC)
  const line = (ratio, weight = WEIGHT.line) =>
    off(card, ratio, way, base, t * weight, maxC)

  const page = rung(look.page, -1)
  const text = ink((Array.isArray(k.text) ? k.text : k.text[cls])[i])
  const muted = ink((Array.isArray(k.muted) ? k.muted : k.muted[cls])[i])
  const border = line(k.line[i])
  const hover = rung(own.hover)
  // Dark's menus float cleanly on monotonic rung +1.75 above the card and quiet footers;
  // Dark's tooltip sits on monotonic rung +2.75 above popovers while clearing AAA text.
  const popover = dark ? rung(own.popover) : card
  const tooltip = dark ? rung(own.tooltip) : text
  const setMul = Array.isArray(OUTLINE.set) ? OUTLINE.set[i] : OUTLINE.set
  const strong = k.control[i] * setMul
  const boxRatio = Math.max(OUTLINE.box[i], strong)
  const popupLine = dark
    ? off(popover, k.control[i], 1, base, t * WEIGHT.line, maxC)
    : line(k.control[i])
  const tooltipEdge = dark
    ? off(tooltip, k.control[i], 1, base, t * WEIGHT.line, maxC)
    : null
  return {
    levelIndex: i,
    card,
    page,
    table: dark ? rung(own.table, -1) : card,
    popover,
    tooltip,
    row: rung(own.row),
    hover,
    selected: rung(own.selected),
    /** For what is not a highlight. */
    quiet: rung(own.quiet),
    label: rung(own.label),
    border,
    control: line(k.control[i]),
    popupLine,
    tooltipEdge,
    /** The outline of a control holding a value. */
    set: line(strong),
    box: line(boxRatio),
    boxHover: line(boxRatio * OUTLINE.boxHover),
    placeholder: ink(k.placeholder[i]),
    muted,
    text,
    /** A resting sidebar item. */
    nav: ink(k.nav[i]),
    /** The empty part of a meter: a fill on the surface ladder. */
    empty: rung(own.empty),
    /** The track of tabs and segmented switches. */
    rail: rung(own.rail ?? own.label),
    off: line((Array.isArray(OUTLINE.off) ? OUTLINE.off : OUTLINE.off[cls])[i], WEIGHT.off),
    offHover: line((Array.isArray(OUTLINE.offHover) ? OUTLINE.offHover : OUTLINE.offHover[cls])[i], WEIGHT.off),
    /** Data marks and heat: greys of the base, never the accent. */
    chart: CHART_INK[cls].map((ratio) => line(ratio, WEIGHT.chart)),
    heat: HEAT_INK[cls].map((ratio) => line(ratio, WEIGHT.heat)),
    shadow: at(0.3, base, t * WEIGHT.shadow),
  }
}

/** The sidebar is part of the frame, so it always takes the base. A hovered
 *  item and the current one share one fill (`item`, selected step); `actionHover`
 *  steps one hover rung above `item` for `SidebarMenuAction`. */
function sidebar(mode, levelId, base, s) {
  const i = levelIndex(levelId)
  if (mode === "light") {
    const item = s.night.selected
    const actionHover = off(
      item,
      contrast(s.night.hover, s.night.card),
      1,
      base,
      NIGHT.tint[i] * FILLS.dark.hover[1],
      NIGHT.maxChroma
    )
    return {
      night: true,
      fill: s.night.card,
      item,
      actionHover,
      text: s.night.nav,
      muted: s.night.muted,
      itemText: s.night.text,
    }
  }
  const step = LADDER.dark[i]
  const [sbRung, sbWeight] = FILLS.dark.sidebar
  const fill = off(s.card, step ** sbRung, -1, base, TINT[i] * sbWeight)
  const item = off(fill, contrast(s.selected, s.card), 1, base, TINT[i] * FILLS.dark.hover[1])
  const actionHover = off(item, contrast(s.hover, s.card), 1, base, TINT[i] * FILLS.dark.hover[1])
  return {
    night: false,
    fill,
    item,
    actionHover,
    text: s.nav,
    muted: s.muted,
    itemText: s.text,
  }
}

/** The share of an ink that lands `ratio` off a card when laid on it. */
export function shareFor(ink, card, ratio) {
  let a = 0
  while (a < 1 && contrast(overlay(card, ink, a), card) < ratio) a += 0.0005
  return a
}

/** The way from a surface to a colour on it, carried on as far as sRGB goes:
 *  laid back over the surface, a share of it lands on that colour. */
function inkFrom(card, colour) {
  const [from, to] = [srgb(card), srgb(colour)]
  const far = Math.min(
    ...from.map((v, i) => {
      const d = to[i] - v
      return Math.abs(d) < 1e-6 ? Infinity : ((d > 0 ? 1 : 0) - v) / d
    }),
    1 / 0.16
  )
  const [l, c, h] = fromSrgb(from.map((v, i) => v + (to[i] - v) * far))
  return colour[1] === 0 ? [l, 0, 0] : fit([l, c, h])
}

/**
 * The inks and shares every fill and separator is laid from (spec
 * ON_SURFACE). `ink`: the way from the card to the hover, in both modes, so a
 * fill is tinted as it gets stronger. `line`: the same for the separator.
 */
export function washOf(mode, s) {
  const ink = inkFrom(s.card, s.hover)
  const labelInk = inkFrom(s.card, s.label)
  const line = inkFrom(s.card, s.border)
  const share = (name) => shareFor(ink, s.card, contrast(s[name], s.card))
  return {
    ink,
    labelInk,
    line,
    row: share("row"),
    quiet: share("quiet"),
    label: shareFor(labelInk, s.card, contrast(s.label, s.card)),
    empty: share("empty"),
    rail: share("rail"),
    hover: share("hover"),
    /** A lit white control on a pale page / quiet block / page-laid quiet block / label: one hover step past it. */
    pageLit: shareFor(ink, s.card, contrast(overlay(s.page, ink, share("hover")), s.card)),
    quietLit: shareFor(ink, s.card, contrast(overlay(s.quiet, ink, share("hover")), s.card)),
    pageQuietLit:
      mode === "dark"
        ? 0
        : (() => {
            const pq = overlay(s.page, ink, share("quiet"))
            const target = contrast(s.hover, s.card)
            let a = 0
            while (a < 1) {
              const col = overlay(s.card, ink, a)
              if (col[0] < pq[0] && contrast(col, pq) >= target) break
              a += 0.0005
            }
            return a
          })(),
    labelLit: shareFor(ink, s.card, contrast(overlay(s.label, ink, share("hover")), s.card)),
    selected: share("selected"),
    border: shareFor(line, s.card, contrast(s.border, s.card)),
  }
}
