/**
 * Turns scripts/palette/spec.mjs into colours: the surfaces of a base, an
 * accent and a level in a mode (scripts/palette/engine.mjs), the accent's own
 * tokens and the statuses.
 */
import {
  contrast,
  distance,
  hueGap,
  fit,
  maxChroma,
  mixOklab,
  overlay,
} from "./color.mjs"
import {
  ASH_FILL,
  ACCENTS,
  BASES,
  LEVELS,
  STATUS_HUES,
  STATUS_STEP,
  STATUS_WASH_STEP,
  STATUS_FILL,
  STATUS_TEXT,
  STATUS_TEXT_STEP,
  STATUS_WASH,
  STATUS_BOX_STEPS,
  CONTROL_REST,
  PILL,
  PILL_LINE,
  DIVIDER,
  INNER_LINE,
  ACCENT_STEP,
  ACCENT_DARK_LIFT,
  ACCENT_HOVER_STEP,
  PAIRING_ANGLES,
  ON_SURFACE,
  STATUS_LABEL,
  STILL_ON_PAGE,
  DANGER_HOVER,
  DANGER_BUTTON_EDGE,
} from "./spec.mjs"
import { LOOKS, classOf, scheme, shareFor, washOf } from "./engine.mjs"
import { TAILWIND, TAILWIND_STEPS } from "./tailwind.mjs"

/** The two mode classes: accents, charts and statuses have one set in each. */
export const MODES = ["light", "dark"]

export const level = (id) => LEVELS.find((l) => l.id === id)
export const base = (id) => BASES.find((b) => b.id === id)
export const accent = (id) => ACCENTS.find((a) => a.id === id)

/** The engine's colours for a base of the spec, or for any hue. */
export const schemeOf = (mode, levelId, baseId) =>
  scheme(mode, levelId, typeof baseId === "string" ? base(baseId).hue : baseId)

/**
 * The surfaces, texts, outlines and highlights app/themes.css sets for a
 * base at a level, in a mode.
 */
export function surfaces(mode, levelId, baseId) {
  return tokensOf(schemeOf(mode, levelId, baseId))
}

/** The same for any set of neutrals: a mode's, or the night sidebar's. */
export function tokensOf(s) {
  return {
    "--background": s.page,
    "--card": s.card,
    "--table": s.table,
    "--popover": s.popover,
    "--tooltip": s.tooltip,
    "--foreground": s.text,
    "--muted-foreground": s.muted,
    "--placeholder": s.placeholder,
    "--input": s.control,
    "--surface-input": s.control,
    "--popup-line": s.popupLine,
    ...(s.tooltipEdge ? { "--tooltip-edge": s.tooltipEdge } : {}),
    "--box-line": s.box,
    "--box-line-hover": s.boxHover,
    "--switch-track": s.off,
    "--switch-track-hover": s.offHover,
    "--control-set-line": s.set,
    ...Object.fromEntries(s.chart.map((colour, i) => [`--chart-${i + 1}`, colour])),
    ...Object.fromEntries(s.heat.map((colour, i) => [`--heat-${i + 1}`, colour])),
  }
}

/** The looks of a mode class. */
const looksOf = (cls) => LOOKS.filter((look) => classOf(look) === cls)

const lit = new Map()
/** Every surface of every base, plain and with each highlight on it: what a
 *  focus ring or an accent's edge can be seen against. */
export function litSurfaces(mode, levelId) {
  const key = `${mode}/${levelId}`
  if (!lit.has(key))
    lit.set(
      key,
      looksOf(mode).flatMap((look) => BASES.map((b) => schemeOf(look, levelId, b.id))).flatMap((s) => {
        return Object.values(surfacesOf(mode, s)).flatMap((x) => [
          x,
          ...["--state-hover", "--state-selected", "--label"].map((n) => standsAs(n, mode, s, x)),
        ])
      })
    )
  return lit.get(key)
}

/** The named colours of a mode class at a level, over every base. */
const surfacesUnder = (mode, levelId, names, looks = looksOf(mode)) =>
  looks.flatMap((look) =>
    BASES.flatMap((b) => {
      const s = schemeOf(look, levelId, b.id)
      return names.map((name) => s[name])
    })
  )

const WHITE = (h) => [0.99, 0.004, h]
const DARK_INK = (h) => [0.15, 0.02, h]



/** A colour at lightness l and chroma c, fitted to sRGB. */
const at = (a, l, c) => fit([l, Math.min(c, maxChroma(l, a.hue)), a.hue])

/** A Tailwind hue at any step 50-950: between its two nearest steps. */
function tailwindAt(scale, step) {
  const s = Math.min(950, Math.max(50, step))
  let i = 0
  while (i < TAILWIND_STEPS.length - 2 && TAILWIND_STEPS[i + 1] <= s) i++
  const [lo, hi] = [TAILWIND_STEPS[i], TAILWIND_STEPS[i + 1]]
  const t = (s - lo) / (hi - lo)
  const [a, b] = [scale[lo], scale[hi]]
  const dh = ((b[2] - a[2] + 540) % 360) - 180
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] + dh * t + 360) % 360]
}

const fwd = (from, to) => (((to - from) % 360) + 360) % 360
const curves = new Map()

/**
 * The accent curve at a step: Tailwind's 17 hues at that step, sorted by
 * hue, each with the step ACCENT_HOVER_STEP darker (Light's hover).
 */
function anchorsAt(step) {
  if (!curves.has(step))
    curves.set(
      step,
      Object.values(TAILWIND)
        .map((s) => ({
          fill: tailwindAt(s, step),
          hover: tailwindAt(s, step + ACCENT_HOVER_STEP),
        }))
        .sort((a, b) => a.fill[2] - b.fill[2])
    )
  return curves.get(step)
}

/**
 * Lightness and chroma at a degree on the curve, and Light's hover
 * offset: interpolated between the two Tailwind hues either side.
 */
export function onCurve(deg, step = ACCENT_STEP) {
  const anchors = anchorsAt(step)
  let i = anchors.length - 1
  for (let k = 0; k < anchors.length; k++)
    if (fwd(anchors[k].fill[2], deg) < fwd(anchors[i].fill[2], deg)) i = k
  const a = anchors[i]
  const b = anchors[(i + 1) % anchors.length]
  const t = fwd(a.fill[2], deg) / (fwd(a.fill[2], b.fill[2]) || 1)
  const mix = (x, y) => x + (y - x) * t
  return {
    l: mix(a.fill[0], b.fill[0]),
    c: mix(a.fill[1], b.fill[1]),
    hover: {
      l: mix(a.hover[0] - a.fill[0], b.hover[0] - b.fill[0]),
      c: mix(a.hover[1] - a.fill[1], b.hover[1] - b.fill[1]),
    },
  }
}

/** An accent's mark (swatches, dots): its fill, the same in both modes. */
export function accentMark(accentId) {
  const a = accent(accentId)
  const k = onCurve(a.hue)
  return fit([k.l, k.c, a.hue])
}

/**
 * An accent's button fill, hover and ink in a mode (R16): the fill is its
 * degree on the curve (the same in both modes); the text near-white where
 * it clears 4.5:1, else near-black; the hover the curve's next darker step
 * in Light and the fill ACCENT_DARK_LIFT lighter in Dark, where the text
 * still clears 4.5:1 on it, else the fill moved 0.04 lightness away from the
 * text.
 */
export function accentFill(mode, accentId) {
  const a = accent(accentId)
  const k = onCurve(a.hue)
  const primary = accentMark(accentId)
  const white = WHITE(a.hue)
  const ink = contrast(primary, white) >= 4.5 ? white : DARK_INK(a.hue)
  const next = mode === "dark"
    ? at(a, primary[0] + ACCENT_DARK_LIFT, primary[1])
    : fit([k.l + k.hover.l, k.c + k.hover.c, a.hue])
  const hover =
    contrast(next, ink) >= 4.5
      ? next
      : at(a, primary[0] + (ink[0] < 0.5 ? 0.04 : -0.04), primary[1])
  return { primary, hover, ink }
}

const accentCache = new Map()

/** Ash's button in a set of neutrals (a mode's, or the night sidebar's): what
 *  `ashLines` in palette.mjs writes as CSS. */
export function ashButton(cls, s) {
  if (cls === "light")
    return { primary: s.text, hover: mixOklab(s.text, s.card, 0.14), ink: s.card }
  const [, c, h] = s.text
  return { primary: [ASH_FILL.rest, c, h], hover: [ASH_FILL.hover, c, h], ink: s.card }
}

/** `fill` ({primary, ink, hover?}) replaces the scale's fill: studio trials. */
export function accentTokens(mode, levelId, accentId, fill) {
  const key = !fill && typeof accentId === "string" ? `${mode}/${levelId}/${accentId}` : null
  if (key && accentCache.has(key)) return accentCache.get(key)
  // An object ({ id, hue }) is a trial accent outside the spec: studio only.
  const a = typeof accentId === "object" ? accentId : accent(accentId)

  if (a.neutral) {
    const res = { neutral: true }
    if (key) accentCache.set(key, res)
    return res
  }

  const given = fill ?? accentFill(mode, accentId)
  const { primary, ink } = given
  const hover =
    given.hover ??
    at(a, primary[0] + (ink[0] < 0.5 ? 0.04 : -0.04), primary[1])

  // Focus rings are neutral (var(--muted-foreground) in both modes) so bright
  // accents never muddy into brown/olive on Light inputs. `ring` stays exposed
  // as the neutral reference for rules/reports.
  const ring = schemeOf(mode, levelId, "graphite").muted

  // The edge is the accent's own fill directly in both modes (vivid, never
  // darkened into muddy brown/olive on bright hues like Marigold/Citron/Kiwi).
  const edge = primary

  // The knob (switch thumb, radio inner dot) matches the accent's button ink
  // (--primary-foreground), consistent with Checkbox's checkmark and >= 4.5:1
  // on both fill and hover.
  const knob = ink

  const res = { primary, ink, hover, ring, edge, knob }
  if (key) accentCache.set(key, res)
  return res
}

/** Light's night sidebar surfaces across all bases and levels. */
export const allNightCards = () =>
  LEVELS.flatMap((lv) => BASES.map((b) => schemeOf("light", lv.id, b.id).sidebar.fill))

/** Light's night sidebar card, quiet and popover surfaces across all bases and levels. */
export const allNightStatusGrounds = () =>
  LEVELS.flatMap((lv) =>
    BASES.flatMap((b) => {
      const n = schemeOf("light", lv.id, b.id).night
      return [n.card, n.quiet, n.popover]
    })
  )

/** Light quiet blocks and labels (both card-laid and page-laid) across all bases and levels. */
export const allLightQuietGrounds = () =>
  LEVELS.flatMap((lv) =>
    BASES.flatMap((b) => {
      const s = schemeOf("light", lv.id, b.id)
      const w = washOf("light", s)
      return [
        s.quiet,
        s.label,
        overlay(s.card, w.ink, w.quiet),
        overlay(s.card, w.labelInk, w.label),
        overlay(s.page, w.ink, w.quiet),
        overlay(s.page, w.labelInk, w.label * STILL_ON_PAGE),
      ]
    })
  )

/** Every card of every level and base in a mode class: what a mark sits on.
 *  Dark includes Light's night sidebar so status text clears STATUS_TEXT (8.2:1) there too. */
export const allCards = (mode) => [
  ...LEVELS.flatMap((lv) => surfacesUnder(mode, lv.id, ["card"])),
  ...(mode === "dark" ? allNightCards() : []),
]

/** Every card and elevated popover/quiet surface in Dark & Night (Light popovers equal card). */
export const allStatusGrounds = (mode) =>
  mode === "dark"
    ? [
        ...LEVELS.flatMap((lv) => surfacesUnder("dark", lv.id, ["card", "quiet", "popover"])),
        ...allNightStatusGrounds(),
      ]
    : allCards("light")

/** Every card and page: what a status dot or text can sit on. */
export const allGrounds = (mode) =>
  LEVELS.flatMap((lv) => surfacesUnder(mode, lv.id, ["card", "page"]))

/**
 * Every surface an accent control (button, checkbox, radio, slider range,
 * a checked choice card border) can sit on, across bases.
 */
export const edgeSurfaces = (mode, levelId) =>
  surfacesUnder(mode, levelId, ["page", "card", "popover", "quiet", "hover", "selected", "empty"])

/** How a base and an accent go together, from the angle between their hues. */
export function pairingOf(baseId, accentId) {
  const b = base(baseId)
  const a = accent(accentId)
  if (b.hue === null || a.neutral) return "recommended"
  const d = hueGap(b.hue, a.hue)
  if (d <= PAIRING_ANGLES.recommended) return "recommended"
  if (d >= PAIRING_ANGLES.avoid[0] && d <= PAIRING_ANGLES.avoid[1]) return "avoid"
  return "ok"
}

/** Every base x accent pairing. */
export const pairing = () =>
  Object.fromEntries(
    BASES.map((b) => [b.id, Object.fromEntries(ACCENTS.map((a) => [a.id, pairingOf(b.id, a.id)]))])
  )

/** A point of the accent curve at a degree and step, fitted to sRGB. */
const curveAt = (hue, step, share = 1) => {
  const k = onCurve(hue, step)
  return fit([k.l, k.c * share, hue])
}

/**
 * The status tokens of a mode, identical for every base, level and accent
 * (spec "Statuses"): solid, text, wash strength and chart line per status.
 * Light solids clear 3:1 on every card; Critical sits 0.08 darker than
 * Warning and 0.15 apart in OKLab.
 */
export function statusTokens(mode) {
  if (!statuses.has(mode)) statuses.set(mode, solveStatuses(mode))
  return statuses.get(mode)
}
const statuses = new Map()

function solveStatuses(mode) {
  const cards = allCards(mode)
  const grounds = allStatusGrounds(mode)
  const dir = mode === "light" ? -0.002 : 0.002
  const graphite = schemeOf(mode, "balanced", "graphite").card
  const dangerHover = typeof DANGER_HOVER === "number" ? DANGER_HOVER : DANGER_HOVER[mode]
  const steps = STATUS_BOX_STEPS[mode]
  // Solids carry meaning on their own (dots, icons): in Light the brightest
  // step from STATUS_STEP on that still clears 3:1 on every card; Dark's
  // step already does. Critical then steps deeper until it sits 0.08 darker
  // than Warning, so the two part by lightness too.
  const solidStep = (h) => {
    if (mode === "dark") return STATUS_STEP.dark
    for (let st = STATUS_STEP.light; st <= 900; st += 10)
      if (Math.min(...cards.map((c) => contrast(curveAt(h, st), c))) >= 3) return st
    return 900
  }
  const stepMap = Object.fromEntries(Object.entries(STATUS_HUES).map(([n, h]) => [n, solidStep(h)]))
  const warnSolid = curveAt(STATUS_HUES.warn, stepMap.warn)
  const warnL = warnSolid[0]
  const apart = (d) => warnL - d[0] >= 0.08 && distance(warnSolid, d) > 0.15
  while (!apart(curveAt(STATUS_HUES.danger, stepMap.danger)) && stepMap.danger < 900)
    stepMap.danger += 10

  return Object.fromEntries(
    Object.entries(STATUS_HUES).map(([name, h]) => {
      const solid = curveAt(h, stepMap[name])
      const line = fit(STATUS_FILL[mode][name])
      const pigment = mode === "light" ? curveAt(h, STATUS_WASH_STEP) : solid
      let alpha = 0
      while (alpha < 0.5 && contrast(overlay(graphite, pigment, alpha), graphite) < STATUS_WASH[mode])
        alpha += 0.0025
      const wash = overlay(graphite, pigment, alpha)
      // Calibrated interactive shares inside status boxes (Alert / ErrorState).
      const boxHoverAlpha = shareFor(pigment, wash, steps.hover)
      const boxSelectedAlpha = shareFor(pigment, wash, steps.selected)
      let boxCtrlHoverAlpha
      let boxOnAlpha
      if (mode === "dark") {
        const ctrlRest = overlay(wash, pigment, CONTROL_REST)
        let a = CONTROL_REST + 0.005
        while (a < 0.9 && contrast(overlay(wash, pigment, a), ctrlRest) < steps.ctrlHover) a += 0.001
        boxCtrlHoverAlpha = a
        const ctrlHover = overlay(wash, pigment, boxCtrlHoverAlpha)
        let b = boxCtrlHoverAlpha + 0.005
        while (b < 0.92 && contrast(overlay(wash, pigment, b), ctrlHover) < steps.on) b += 0.001
        boxOnAlpha = b
      } else {
        boxCtrlHoverAlpha = shareFor(
          pigment,
          graphite,
          contrast(overlay(wash, pigment, shareFor(pigment, wash, steps.ctrlHover)), graphite)
        )
        boxOnAlpha = shareFor(pigment, wash, steps.on)
      }
      const tone = curveAt(h, STATUS_TEXT_STEP[mode])
      let text = tone
      for (let l = mode === "light" ? 0.9 : 0.3; l > 0.1 && l < 0.99; l += dir) {
        text = fit([l, tone[1], h])
        const onCard = Math.min(...cards.map((c) => contrast(text, c))) >= STATUS_TEXT[mode]
        const onWash = Math.min(...grounds.map((c) => contrast(text, overlay(c, pigment, alpha)))) >= 4.5
        const onBoxHover =
          Math.min(...grounds.map((c) => contrast(text, overlay(overlay(c, pigment, alpha), pigment, boxHoverAlpha)))) >= 4.5
        const onBoxCtrlHover =
          Math.min(
            ...grounds.map((c) =>
              contrast(
                text,
                mode === "dark"
                  ? overlay(overlay(c, pigment, alpha), pigment, boxCtrlHoverAlpha)
                  : overlay(graphite, pigment, boxCtrlHoverAlpha)
              )
            )
          ) >= 4.5
        const onBoxOn =
          Math.min(...grounds.map((c) => contrast(text, overlay(overlay(c, pigment, alpha), pigment, boxOnAlpha)))) >= 4.5
        const onHover =
          name !== "danger" ||
          Math.min(...grounds.map((c) => contrast(text, overlay(c, pigment, Math.min(0.95, alpha * dangerHover))))) >= 4.5
        if (onCard && onWash && onBoxHover && onBoxCtrlHover && onBoxOn && onHover) break
      }
      // Crisp border for nested outline buttons inside Dark status boxes.
      let boxInput
      if (mode === "dark") {
        const inputC = Math.min(tone[1] * 0.75, 0.09)
        for (let l = 0.35; l < 0.98; l += 0.002) {
          const col = fit([l, Math.min(inputC, maxChroma(l, h)), h])
          if (Math.min(...grounds.map((c) => contrast(col, overlay(c, pigment, alpha)))) >= steps.input) {
            boxInput = col
            break
          }
        }
      }
      // Crisp opaque border for destructive / outline-danger buttons and error toasts.
      let buttonEdge
      if (name === "danger") {
        const target = DANGER_BUTTON_EDGE[mode]
        const edgeC = 0.165
        for (let l = mode === "light" ? 0.92 : 0.35; l > 0.15 && l < 0.98; l += dir) {
          const col = fit([l, Math.min(edgeC, maxChroma(l, h)), h])
          const clearsGrounds = Math.min(...grounds.map((c) => contrast(col, c))) >= target
          const clearsRest =
            mode === "light" ||
            Math.min(...grounds.map((c) => contrast(col, overlay(c, pigment, alpha)))) >= 2.0
          const clearsHover =
            mode === "light" ||
            Math.min(...grounds.map((c) => contrast(col, overlay(c, pigment, Math.min(0.95, alpha * dangerHover))))) >= 1.65
          if (clearsGrounds && clearsRest && clearsHover) {
            buttonEdge = col
            break
          }
        }
      }
      return [
        name,
        {
          solid,
          text,
          alpha,
          boxHoverAlpha,
          boxCtrlHoverAlpha,
          boxSelectedAlpha,
          boxOnAlpha,
          boxInput,
          buttonEdge,
          line,
          pigment,
          ...labelInks(mode, name, h),
          ...iconInks(mode, name, h, solid),
        },
      ]
    })
  )
}

/** Two overlays of the same colour stacked: one overlay of this strength. */
export const stack = (a, b) => 1 - (1 - a) * (1 - b)

/** A status word on its own: on cards (a lit row included), on the page, and on quiet blocks. */
function labelInks(mode, name, h) {
  const rule = STATUS_LABEL[mode]
  const hue = rule.hues?.[name] ?? h
  const chroma = rule.chroma ?? curveAt(h, STATUS_TEXT_STEP[mode])[1] * rule.times
  const on = (names, looks, extra = []) => {
    const under = [
      ...LEVELS.flatMap((lv) => surfacesUnder(mode, lv.id, names, looks)),
      ...extra,
    ]
    const step = mode === "light" ? -0.002 : 0.002
    for (let l = mode === "light" ? 0.9 : 0.3; l > 0.1 && l < 0.99; l += step) {
      const colour = fit([l, Math.min(chroma, maxChroma(l, hue)), hue])
      if (Math.min(...under.map((x) => contrast(colour, x))) >= rule.ratio) return colour
    }
    throw new Error(`${name} ${mode}: no label clears ${rule.ratio}:1`)
  }
  if (mode === "dark") {
    const label = on(["card", "row"], undefined, allNightCards())
    return { label, pageLabel: label, quietLabel: label }
  }
  return {
    label: on(["card", "row"]),
    pageLabel: on(["page"]),
    quietLabel: on([], undefined, allLightQuietGrounds()),
  }
}

/** A status icon beside a plain word. The word is read, the icon only seen, so
 *  in Light it takes the label's clean hue at the solid's lightness, deeper only
 *  where 3:1 asks. Dark's label is bright already. */
function iconInks(mode, name, h, solid) {
  if (mode === "dark") {
    const { label } = labelInks(mode, name, h)
    return { icon: label, pageIcon: label, quietIcon: label }
  }
  const { hues, chroma } = STATUS_LABEL.light
  const on = (names, looks, extra = []) => {
    const under = [
      ...LEVELS.flatMap((lv) => surfacesUnder(mode, lv.id, names, looks)),
      ...extra,
    ]
    for (let l = solid[0]; l > 0.1; l -= 0.002) {
      const colour = fit([l, Math.min(chroma, maxChroma(l, hues[name])), hues[name]])
      if (Math.min(...under.map((x) => contrast(colour, x))) >= 3) return colour
    }
    throw new Error(`${name}: no icon clears 3:1`)
  }
  return {
    icon: on(["card", "row"]),
    pageIcon: on(["page"]),
    quietIcon: on([], undefined, allLightQuietGrounds()),
  }
}

/* The inks and shares a fill is laid from differ by what it stands on: one
   set for cards and everything on them, one for the page (ON names below). */
export const ON = ["wash", "label-ink", "press-ink", "row-a", "pill-bg-a", "quiet-a", "label-a", "hover-a", "again-a", "press-a", "track-a", "selected-a", "control-hover-a", "quiet-control-hover-a", "control-selected-a", "rail-a", "segment-a", "readonly-a", "overlay-band-a"]

const washed = new WeakMap()
/** The inks and shares of a set of neutrals (spec ON_SURFACE). */
export function washTokens(cls, s) {
  if (!washed.has(s)) washed.set(s, solveWash(cls, s))
  return washed.get(s)
}

function solveWash(cls, s) {
  const w = washOf(cls, s)
  const dark = cls === "dark"
  const rest = dark ? CONTROL_REST : 0
  const card = {
    wash: w.ink,
    "label-ink": w.labelInk,
    "press-ink": w.ink,
    "row-a": w.row,
    "pill-bg-a": dark ? PILL : 0,
    "quiet-a": w.quiet,
    "label-a": w.label,
    "hover-a": w.hover,
    "again-a": w.hover,
    "press-a": dark ? w.selected : w.hover * 1.18,
    "track-a": w.empty,
    "selected-a": w.selected,
    "control-hover-a": stack(rest, w.hover),
    "quiet-control-hover-a": dark ? stack(rest, w.hover) : w.quietLit,
    "control-selected-a": stack(rest, w.selected),
    // The rail of tabs is a label's step in Light, so white stands on it; a step over a quiet block in Dark.
    "rail-a": dark ? w.rail : w.label,
    // One hover step on the rail: any stronger and the chosen tab hides its own outline.
    "segment-a": dark ? w.hover : 0,
    // Read-only fields and CodeBlock take the full quiet fill in every mode;
    // popup footers (--overlay-band) take quiet wash in Light and a subtle recessed
    // step toward --background in Dark (~1.06-1.08:1 off --popover) so footers and
    // calendar rails frame cleanly while preserving button/text contrast.
    "readonly-a": w.quiet,
    "overlay-band-a": dark ? 0.34 : w.quiet,
  }
  // A lit control goes past the pale page, quiet blocks, page-laid quiet blocks, and labels too, or it blends/inverts.
  const page = dark
    ? card
    : {
        ...card,
        "label-a": w.label * STILL_ON_PAGE,
        "rail-a": w.label * STILL_ON_PAGE,
        "press-a": w.hover,
        "control-hover-a": w.pageLit,
        "quiet-control-hover-a": w.pageQuietLit,
      }
  const quietHover = dark ? card["control-hover-a"] : w.quietLit
  const pageQuietHover = dark ? card["control-hover-a"] : w.pageQuietLit
  const labelHover = dark ? card["control-hover-a"] : w.labelLit
  return {
    card,
    page,
    quietHover,
    pageQuietHover,
    labelHover,
    line: w.line,
    shared: {
      "--line-a": w.border,
      "--divider-a": w.border * DIVIDER,
      "--inner-line-a": w.border * INNER_LINE,
      "--pill-line-a": w.border * PILL_LINE,
      "--control-a": rest,
      "--clean-a": dark ? 0 : 1,
    },
  }
}

const painted = new WeakMap()
/** Every ink and share a set of neutrals lays its fills from, by CSS name. */
function paints(cls, s) {
  if (painted.has(s)) return painted.get(s)
  const w = washTokens(cls, s)
  const same = {
    ...w.shared,
    "--line-ink": w.line,
    "--overlay-band-ink": cls === "dark" ? s.page : w.card.wash,
    "--card": s.card,
  }
  for (const [n, x] of Object.entries(statusTokens(cls))) {
    const dangerHover = typeof DANGER_HOVER === "number" ? DANGER_HOVER : DANGER_HOVER[cls]
    same[`--${n}-ink`] = x.pigment
    same[`--${n}-a`] = x.alpha
    if (n === "danger") same["--danger-hover-a"] = Math.min(0.95, x.alpha * dangerHover)
  }
  const on = (set) => ({ ...same, ...Object.fromEntries(Object.entries(set).map(([k, v]) => [`--${k}`, v])) })
  painted.set(s, {
    card: on(w.card),
    page: on(w.page),
    quiet: on({ ...w.card, "control-hover-a": w.quietHover }),
    pageQuiet: on({ ...w.card, "control-hover-a": w.pageQuietHover }),
    label: on({ ...w.card, "control-hover-a": w.labelHover }),
  })
  return painted.get(s)
}

/**
 * What a token of ON_SURFACE looks like on a surface: the same sums the
 * browser does, so the rules can read every fill where it really stands.
 */
export function standsAs(
  name,
  cls,
  s,
  surface,
  spot = surface === s.page ? "page" : surface === s.quiet ? "quiet" : surface === s.label ? "label" : "card"
) {
  const set = paints(cls, s)[spot]
  const [ink, share, over] = ON_SURFACE[name]
  const under =
    over === null || over === "--surface" || (over === "--control-ground" && cls === "dark")
      ? surface
      : over === "--card" || over === "--control-ground" ? s.card : standsAs(over, cls, s, surface, spot)
  return overlay(under, set[ink], set[share])
}

/** The surfaces of a look that something can stand on (spec SURFACES). */
export function surfacesOf(cls, s) {
  return {
    page: s.page,
    card: s.card,
    table: s.table,
    popover: s.popover,
    quiet: s.quiet,
  }
}

export { LOOKS, classOf, maxChroma }
