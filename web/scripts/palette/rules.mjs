/**
 * The palette's hard rules (docs/COLOR.md, "Strict rules"). Every
 * combination of mode x level x base x accent must pass, and 24 trial hues; `npm run
 * palette:check` and the tests fail otherwise. Each rule has an id so the
 * guide, the skill and a failure message all point at the same thing.
 */
import {
  blindDistance,
  contrast,
  distance,
  hueGap,
  fit,
  inGamut,
  maxChroma,
  mixOklab,
  overlay,
} from "./color.mjs"
import {
  LOOKS,
  MODES,
  accentTokens,
  allCards,
  allLightQuietGrounds,
  allStatusGrounds,
  ashButton,
  classOf,
  edgeSurfaces,
  onCurve,
  pairing,
  schemeOf,
  washTokens,
  allGrounds,
  litSurfaces,
  standsAs,
  statusTokens,
  surfacesOf,
} from "./build.mjs"
import { scheme, washOf } from "./engine.mjs"
import {
  ACCENT_MIN_CHROMA,
  ACCENT_DARK_LIFT,
  ACCENTS,
  CHART_MARK,
  BASES,
  CONTROL_REST,
  DANGER_BUTTON_EDGE,
  DANGER_HOVER,
  LEVELS,
  STATUS_BOX_STEPS,
  STATUS_LABEL,
  STATUS_TEXT,
  STATUS_WASH,
} from "./spec.mjs"

/* R21: how far a fill stands off whatever it sits on, at least. A highlight and
   a label are small and must show at a glance; a row and a quiet block are wide. */
export const STANDS = {
  "--state-hover": 1.14,
  "--accent": 1.14,
  "--state-selected": 1.19,
  "--control-on": 1.19,
  "--label": 1.1,
  "--track": 1.1,
  "--skeleton": 1.06,
  "--table-hover": 1.055,
  "--muted": 1.06,
  "--secondary": 1.06,
  "--control-readonly": 1.06,
  "--border": 1.2,
}
/* And what a lit fill adds to the fill it lies on. */
const ADDS = [
  ["--label-hover", "--label", 1.1],
  ["--secondary-hover", "--secondary", 1.12],
  ["--press", "--table-hover", 1.12],
  ["--segment-pill", "--segment-track", 1.1],
  ["--danger-bg-hover", "--danger-bg", 1.14],
]

/* R21: how far the step of a Dark badge off a lit row may be from its step at rest. */
const PILL_STEP = 0.06

/* R23: the fills of a control, each told from the others on every surface. On a
   white card disabled and at rest share the white: half strength tells them. */
export const APART = 1.035

/** Hues nobody picked: the engine must hold for them as for the bases (R12). */
export const TRIAL_HUES = Array.from({ length: 24 }, (_, i) => i * 15 + 7)

const FILLS_WITH_TEXT = ["card", "page", "popover", "row", "hover", "selected", "quiet"]

export function audit() {
  const errors = []
  const fail = (rule, where, msg) => errors.push(`${rule} ${where}: ${msg}`)
  const ratio = (n) => n.toFixed(2)

  const hues = [...BASES.map((b) => [b.hue, b.id]), ...TRIAL_HUES.map((h) => [h, `${h}°`])]

  for (const mode of LOOKS)
    for (const lv of LEVELS) {
      // What every hue is measured against: the same roles with no hue.
      const plain = scheme(mode, lv.id, null)
      for (const [b, name] of hues) {
        const where = `${mode}/${lv.id}/${name}`
        const s = scheme(mode, lv.id, b)
        const on = (x, y) => contrast(s[x], s[y])

        // R1 text: AAA body text, AA secondary text, on every fill, plus clear fg/mut hierarchy (>= 1.55:1).
        for (const name of FILLS_WITH_TEXT) {
          if (on("text", name) < 7) fail("R1", where, `text on ${name} ${ratio(on("text", name))} < 7`)
          if (on("muted", name) < 4.5) fail("R1", where, `muted text on ${name} ${ratio(on("muted", name))} < 4.5`)
        }
        const fgMut = on("text", "card") / on("muted", "card")
        if (fgMut < 1.55)
          fail("R1", where, `primary/muted hierarchy fg/mut ${ratio(fgMut)} < 1.55`)
        // R2 no glare: text on a card or page stays under 17:1.
        for (const bg of ["card", "page"])
          if (on("text", bg) > 17) fail("R2", where, `text on ${bg} ${ratio(on("text", bg))} > 17`)
        // R3 placeholder, control outlines and unticked boxes stay findable.
        for (const name of ["page", "card"])
          if (on("placeholder", name) < 2.8) fail("R3", where, `placeholder on ${name} ${ratio(on("placeholder", name))} < 2.8`)
        for (const bg of ["card", "page", "popover", "quiet"])
          if (on("control", bg) < 1.45) fail("R3", where, `control outline on ${bg} ${ratio(on("control", bg))} < 1.45`)
        // Dark resting --control fill (CONTROL_REST on card/popover/quiet) must still clear R3 1.45:1 against --input.
        if (mode === "dark") {
          const wCard = washTokens("dark", s).card
          for (const bg of ["card", "popover", "quiet"]) {
            const ctrlRest = overlay(s[bg], wCard.wash, CONTROL_REST)
            if (contrast(s.control, ctrlRest) < 1.45)
              fail("R3", where, `control outline on resting Dark --control over ${bg} ${ratio(contrast(s.control, ctrlRest))} < 1.45`)
          }
        }
        // Popup edge uses --popup-line (solved directly off popover): strictly stronger than static --border and clears control floor on popover.
        if (on("control", "card") <= on("border", "card"))
          fail("R3", where, `control outline (${ratio(on("control", "card"))}) <= --border (${ratio(on("border", "card"))})`)
        if (contrast(s.popupLine, s.popover) <= contrast(standsAs("--border", classOf(mode), s, s.popover), s.popover))
          fail("R3", where, `--popup-line on --popover <= --border on --popover`)
        if (contrast(s.popupLine, s.popover) < 1.8)
          fail("R3", where, `--popup-line on --popover ${ratio(contrast(s.popupLine, s.popover))} < 1.8`)
        if (mode === "dark" && s.tooltipEdge && contrast(s.tooltipEdge, s.tooltip) < 1.8)
          fail("R3", where, `--tooltip-edge on --tooltip ${ratio(contrast(s.tooltipEdge, s.tooltip))} < 1.8`)
        // Light unchecked Switch thumb (--card) vs --switch-track clears >= 2.0:1 at every level.
        if (mode === "light" && on("off", "card") < 2.05)
          fail("R3", where, `Light unchecked Switch track on card ${ratio(on("off", "card"))} < 2.05`)
        for (const bg of ["card", "popover", "quiet", "row"])
          if (on("box", bg) < 2.3) fail("R3", where, `unticked box on ${bg} ${ratio(on("box", bg))} < 2.3`)
        if (on("set", "control") < 1.05) fail("R3", where, "a set control's outline is no stronger than an unset one's")
        // R4 separators are quiet.
        if (on("border", "card") < 1.2 || on("border", "card") > 1.75)
          fail("R4", where, `separator on card ${ratio(on("border", "card"))} outside 1.2-1.75`)
        // R5 surfaces part by lightness: the card is the lightest but for
        // Dark's menus, and hovers never blend into the page.
        if (on("page", "card") < 1.09) fail("R5", where, `page and card only ${ratio(on("page", "card"))} apart`)
        if (on("row", "page") < 1.025) fail("R5", where, `hovered row and page only ${on("row", "page").toFixed(3)} apart`)
        if (contrast(standsAs("--accent", classOf(mode), s, s.popover), s.popover) < 1.06)
          fail("R5", where, "a menu's highlight blends into the menu")
        if (mode === "dark" && contrast(s.text, s.tooltip) < 7)
          fail("R1", where, `text on --tooltip ${ratio(contrast(s.text, s.tooltip))} < 7`)

        // R6 text is a tinted ink, never a colour; no hue, no tint.
        if (s.text[1] > 0.04) fail("R6", where, `text chroma ${s.text[1].toFixed(3)} > 0.04`)
        for (const name of ["page", "card", "border", "text", "quiet"])
          if (b === null && s[name][1] > 0.001) fail("R6", where, `${name} has a tint without a base hue`)

        // R9 everything fits sRGB (recursively across neutral, sidebar, and night sub-objects).
        const checkGamut = (obj, prefix = "") => {
          for (const [k, v] of Object.entries(obj)) {
            if (!v) continue
            if (Array.isArray(v) && typeof v[0] === "number") {
              if (!inGamut(v)) fail("R9", where, `${prefix}${k} out of sRGB`)
            } else if (Array.isArray(v) && Array.isArray(v[0])) {
              for (const c of v) if (!inGamut(c)) fail("R9", where, `${prefix}${k} out of sRGB`)
            } else if (typeof v === "object") {
              checkGamut(v, `${prefix}${k}.`)
            }
          }
        }
        checkGamut(s)

        // R12 colour agnostic: every role stands as far off the card for any
        // hue as it does with none.
        for (const name of [
          "page",
          "row",
          "hover",
          "selected",
          "quiet",
          "label",
          "border",
          "control",
          "set",
          "box",
          "empty",
          "off",
          "popover",
          "popupLine",
          ...(mode === "dark" ? ["tooltip", "tooltipEdge"] : []),
          "text",
          "muted",
          "placeholder",
        ]) {
          const drift = Math.abs(on(name, "card") / contrast(plain[name], plain.card) - 1)
          if (drift > 0.02) fail("R12", where, `${name} drifts ${(drift * 100).toFixed(1)}% with the hue`)
        }

        // R13 two highlight steps, and their see-through twins land on them.
        if (on("selected", "hover") < 1.05) fail("R13", where, "selected is no stronger than hover")
        const w = washOf(mode, s)
        for (const state of ["hover", "selected"]) {
          const have = contrast(overlay(s.card, w.ink, w[state]), s.card)
          if (Math.abs(have - on(state, "card")) > 0.02)
            fail("R13", where, `${state} wash ${have.toFixed(3)} off the card, its step ${on(state, "card").toFixed(3)}`)
        }

        // R21 every fill stands off every surface it can sit on, and text
        // reads on it: the page, a card, a popover, a quiet
        // block, and the night sidebar (plus its popover & quiet sub-surfaces).
        const grounds = Object.entries(surfacesOf(classOf(mode), s)).map(([n, x]) => [n, classOf(mode), s, x])
        if (mode === "dark") grounds.push(["dark sidebar", "dark", s, s.sidebar.fill])
        if (s.night) {
          grounds.push(["night sidebar", "dark", s.night, s.night.card])
          grounds.push(["night popover", "dark", s.night, s.night.popover])
          grounds.push(["night quiet", "dark", s.night, s.night.quiet])
        }
        // Page-laid quiet block in Light (e.g. inline BulkBar): --control-hover must darken PAST pageQuiet,
        // clear R21 >= 1.14:1 off pageQuiet, AND clear R23 >= APART off resting white card.
        if (mode === "light") {
          const w = washOf("light", s)
          const pageQuiet = overlay(s.page, w.ink, w.quiet)
          const pageQuietLit = standsAs("--control-hover", "light", s, pageQuiet, "pageQuiet")
          if (pageQuietLit[0] >= pageQuiet[0])
            fail("R21", where, `--control-hover on page-laid quiet is not darker than pageQuiet (${pageQuietLit[0].toFixed(3)} >= ${pageQuiet[0].toFixed(3)})`)
          if (contrast(pageQuietLit, pageQuiet) < 1.14)
            fail("R21", where, `--control-hover on page-laid quiet ${contrast(pageQuietLit, pageQuiet).toFixed(3)} < 1.14`)
          if (contrast(pageQuietLit, s.card) < APART)
            fail("R23", where, `--control-hover on page-laid quiet vs white rest ${contrast(pageQuietLit, s.card).toFixed(3)} < ${APART}`)
        }
        for (const [spot, cls, set, under] of grounds) {
          const as = (token) => standsAs(token, cls, set, under)
          for (const [token, least] of Object.entries(STANDS))
            if (contrast(as(token), under) < least)
              fail("R21", where, `${token} on the ${spot} ${contrast(as(token), under).toFixed(3)} < ${least}`)
          if ((cls === "light" || spot === "popover" || spot === "night popover") && contrast(as("--overlay-band"), under) < 1.055)
            fail("R21", where, `--overlay-band on the ${spot} ${contrast(as("--overlay-band"), under).toFixed(3)} < 1.055`)
          if (contrast(as("--border"), under) > 1.75) fail("R4", where, `separator on the ${spot} over 1.75`)
          for (const [token, rest, least] of ADDS)
            if (contrast(as(token), as(rest)) < least)
              fail("R21", where, `${token} on the ${spot} only ${contrast(as(token), as(rest)).toFixed(3)} off ${rest}`)
          // Popover .row-host re-anchors --press off --accent via --press-a.
          if (spot === "popover" || spot === "night popover") {
            const acc = as("--accent")
            const popPress = overlay(acc, washTokens(cls, set).card.wash, washTokens(cls, set).card["press-a"])
            if (contrast(popPress, acc) < 1.15)
              fail("R21", where, `popover row --press off --accent on ${spot} ${contrast(popPress, acc).toFixed(3)} < 1.15`)
          }
          // Card-laid pills (--table-hover + border-border), --label & status washes must separate on hovered rows.
          if (spot === "card") {
            const rowBg = as("--table-hover")
            if (contrast(as("--label"), rowBg) < 1.11)
              fail("R21", where, `--label on --table-hover only ${contrast(as("--label"), rowBg).toFixed(3)} < 1.11`)
            const borderOnRow = contrast(overlay(rowBg, washTokens(cls, set).line, washTokens(cls, set).shared["--line-a"]), rowBg)
            if (borderOnRow < 1.2)
              fail("R21", where, `--border on --table-hover only ${borderOnRow.toFixed(3)} < 1.2`)
            for (const fill of ["--card", "--table-hover"]) {
              const under = fill === "--card" ? set.card : as(fill)
              const line = standsAs("--divider", cls, set, under)
              if (contrast(line, under) < 1.13)
                fail("R21", where, `--divider on ${fill} only ${contrast(line, under).toFixed(3)} < 1.13`)
            }
            // The line across a card stays as clear when the card lights up.
            const inner = (under) => contrast(standsAs("--inner-line", cls, set, under), under)
            if (inner(rowBg) < inner(set.card) - 0.02 || inner(set.card) <= contrast(as("--divider"), under))
              fail("R21", where, `--inner-line ${inner(set.card).toFixed(3)} at rest, ${inner(rowBg).toFixed(3)} lit`)
            // The line between rows lies on what the rows lie on, never on a lit row.
            if (contrast(as("--row-divider"), under) < 1.13)
              fail("R21", where, `--row-divider only ${contrast(as("--row-divider"), under).toFixed(3)} < 1.13`)
            const minRowDist = cls === "dark" ? 0.036 : 0.025
            for (const n of ["warn", "info", "danger"])
              if (distance(standsAs(`--${n}-pill`, cls, set, rowBg), rowBg) < minRowDist)
                fail("R21", where, `--${n}-pill on --table-hover too close ${distance(standsAs(`--${n}-pill`, cls, set, rowBg), rowBg).toFixed(3)}`)
          }
          if (cls === "dark" && contrast(as("--pill-bg"), under) < STANDS["--table-hover"])
            fail("R21", where, `--pill-bg on the ${spot} ${contrast(as("--pill-bg"), under).toFixed(3)} < ${STANDS["--table-hover"]}`)
          // A status wash parts by colour as well as by light: danger's, the
          // palest, sets the floor (scaled to Light's 1.18 wash vs Dark's 1.26).
          const minWashDist = cls === "dark" ? 0.022 : 0.016
          for (const n of ["ok", "warn", "info", "danger"])
            if (distance(as(`--${n}-bg`), under) < minWashDist) fail("R21", where, `--${n}-bg blends into the ${spot} ${distance(as(`--${n}-bg`), under).toFixed(3)}`)
          // R23 at rest, lit, latched and disabled (no fill) part on every surface.
          const lit = as("--control-hover")
          const look = { rest: overlay(under, cls === "dark" ? washTokens(cls, set).card.wash : set.card, cls === "dark" ? CONTROL_REST : 1), lit, pressed: as("--control-on"), disabled: under }
          const states = Object.entries(look)
          for (const [i, [a, x]] of states.entries())
            for (const [b, y] of states.slice(i + 1))
              if (!(a === "rest" && b === "disabled" && contrast(x, under) < 1.001) && contrast(x, y) < APART)
                fail("R23", where, `a control ${a} and ${b} on the ${spot} only ${contrast(x, y).toFixed(3)} apart`)
          // R1 pill ink exception (--label-fg: 76% Light / 90% Dark & Night).
          const labelFg = mixOklab(set.text, set.muted, cls === "dark" ? 0.1 : 0.24)
          // What is well wears the neutral pill: its green icon has to show there.
          const okIcons = [statusTokens(cls).ok].flatMap((x) => [x.icon, x.pageIcon, x.quietIcon])
          const okOn = (pill) => Math.min(...okIcons.map((c) => contrast(c, pill)))
          if (okOn(as("--pill-bg")) < 3) fail("R17", where, `--ok-icon on --pill-bg on the ${spot} ${ratio(okOn(as("--pill-bg")))} < 3`)
          // On a lit row, in a table or a popover, a badge keeps its look:
          // Dark's lifts by the step it has at rest, Light's stays white and never
          // darker than the row. Its text and icon stay readable (R1, R17, R21).
          // The bare page has no rows.
          for (const row of spot === "page" ? [] : ["--table-hover", "--accent"]) {
            const ground = as(row)
            for (const n of ["neutral", "warn", "info", "danger"]) {
              const token = n === "neutral" ? "--pill-bg" : `--${n}-pill`
              const pill = standsAs(token, cls, set, ground)
              const [step, atRest] = [contrast(pill, ground), contrast(as(token), under)]
              if (cls === "dark" ? pill[0] <= ground[0] || Math.abs(step - atRest) > PILL_STEP : n === "neutral" && pill[0] < ground[0])
                fail("R21", where, `${token} stands ${step.toFixed(3)} off ${row} on the ${spot}, ${atRest.toFixed(3)} at rest`)
              const ink = n === "neutral" ? labelFg : statusTokens(cls)[n].text
              if (contrast(ink, pill) < 4.5)
                fail("R1", where, `text of ${token} on ${row} on the ${spot} ${ratio(contrast(ink, pill))} < 4.5`)
              if (n === "neutral" && okOn(pill) < 3)
                fail("R17", where, `--ok-icon on ${token} on ${row} on the ${spot} ${ratio(okOn(pill))} < 3`)
            }
          }
          // And in a status box: rest, hover, latched, and neutral --pill-bg part cleanly (R23)
          // while clearing WCAG AA >= 4.5:1 text/icons and moving strictly in mode direction (R1/R21).
          if (BASES.some((x) => x.id === name)) for (const n of ["ok", "warn", "info", "danger"]) {
            const t = statusTokens(cls)[n], box = as(`--${n}-bg`)
            const hoverInBox = overlay(box, t.pigment, t.boxHoverAlpha)
            const latchedInBox = overlay(box, t.pigment, t.boxSelectedAlpha)
            const ctrlRestInBox = cls === "dark" ? overlay(box, t.pigment, CONTROL_REST) : set.card
            const ctrlHoverInBox = cls === "dark"
              ? overlay(box, t.pigment, t.boxCtrlHoverAlpha)
              : overlay(set.card, t.pigment, t.boxCtrlHoverAlpha)
            const ctrlOnInBox = overlay(box, t.pigment, t.boxOnAlpha)
            const pillInBox = cls === "dark" ? overlay(box, t.pigment, t.boxHoverAlpha) : set.card
            if (okOn(pillInBox) < 3) fail("R17", where, `--ok-icon on --pill-bg in a ${n} box on the ${spot} ${ratio(okOn(pillInBox))} < 3`)
            if (contrast(pillInBox, box) < (cls === "dark" ? 1.1 : 1.14))
              fail("R21", where, `--pill-bg in a ${n} box on the ${spot} ${contrast(pillInBox, box).toFixed(3)} < ${cls === "dark" ? 1.1 : 1.14}`)
            if (contrast(labelFg, pillInBox) < (cls === "dark" ? 6.5 : 7))
              fail("R1", where, `--label-fg on --pill-bg in a ${n} box on the ${spot} ${ratio(contrast(labelFg, pillInBox))} < ${cls === "dark" ? 6.5 : 7}`)
            if (contrast(cls === "dark" ? hoverInBox : ctrlHoverInBox, box) < 1.1)
              fail("R23", where, `a lit control in a ${n} box on the ${spot} only ${contrast(cls === "dark" ? hoverInBox : ctrlHoverInBox, box).toFixed(3)} off it`)
            if (cls === "dark" && (ctrlHoverInBox[0] <= ctrlRestInBox[0] || contrast(ctrlHoverInBox, ctrlRestInBox) < APART))
              fail("R23", where, `Dark status-box --control-hover vs rest in ${n} on ${spot} (${ctrlRestInBox[0].toFixed(3)} -> ${ctrlHoverInBox[0].toFixed(3)}, ${contrast(ctrlHoverInBox, ctrlRestInBox).toFixed(3)})`)
            if (contrast(latchedInBox, hoverInBox) < APART)
              fail("R23", where, `status-box hover vs latched in ${n} on ${spot} only ${contrast(latchedInBox, hoverInBox).toFixed(3)} apart`)
            if (contrast(ctrlOnInBox, ctrlHoverInBox) < APART)
              fail("R23", where, `status-box --control-hover vs --control-on in ${n} on ${spot} only ${contrast(ctrlOnInBox, ctrlHoverInBox).toFixed(3)} apart`)
            if (contrast(set.muted, hoverInBox) < 4.5)
              fail("R1", where, `muted text on status-box hover in ${n} on ${spot} ${ratio(contrast(set.muted, hoverInBox))} < 4.5`)
            if (contrast(set.text, ctrlHoverInBox) < 5.5)
              fail("R1", where, `text on status-box --control-hover in ${n} on ${spot} ${ratio(contrast(set.text, ctrlHoverInBox))} < 5.5`)
            if (contrast(set.text, ctrlOnInBox) < 4.5)
              fail("R1", where, `text on status-box --control-on in ${n} on ${spot} ${ratio(contrast(set.text, ctrlOnInBox))} < 4.5`)
            if (spot === "card" || spot === "quiet" || spot === "popover" || spot === "night sidebar" || spot === "night quiet" || spot === "night popover") {
              if (contrast(t.text, hoverInBox) < 4.5)
                fail("R1", where, `--${n}-fg on status-box hover on ${spot} ${ratio(contrast(t.text, hoverInBox))} < 4.5`)
              if (contrast(t.text, ctrlHoverInBox) < 4.5)
                fail("R1", where, `--${n}-fg on status-box --control-hover on ${spot} ${ratio(contrast(t.text, ctrlHoverInBox))} < 4.5`)
              if (contrast(t.text, ctrlOnInBox) < 4.5)
                fail("R1", where, `--${n}-fg on status-box --control-on on ${spot} ${ratio(contrast(t.text, ctrlOnInBox))} < 4.5`)
            }
            if (cls === "dark" && t.boxInput && contrast(t.boxInput, box) < STATUS_BOX_STEPS.dark.input - 0.15)
              fail("R3", where, `Dark status-box nested outline border in ${n} on ${spot} ${ratio(contrast(t.boxInput, box))}`)
          }
          if (contrast(standsAs("--label", cls, set, lit), lit) < 1.12) fail("R21", where, `a label in a lit control on the ${spot}`)
          for (const token of ["--state-hover", "--state-selected", "--label", "--muted", "--control-readonly", "--overlay-band", "--table-hover", "--label-hover", "--control-hover", "--control-on", "--secondary-hover", "--press", "--segment-track", "--segment-pill"]) {
            // Active tab pills (--segment-pill) and hovered label buttons (--label-hover)
            // render primary --foreground text, never --muted-foreground.
            const primaryOnly = token === "--segment-pill" || token === "--label-hover"
            const minText = token === "--label-hover" ? 6 : token === "--segment-pill" ? 6.5 : 7
            if (contrast(set.text, as(token)) < minText)
              fail("R1", where, `text on ${token} on the ${spot} ${ratio(contrast(set.text, as(token)))}`)
            if (!primaryOnly && contrast(set.muted, as(token)) < 4.5)
              fail("R1", where, `muted text on ${token} on the ${spot} ${ratio(contrast(set.muted, as(token)))} < 4.5`)
          }
          // R1 pill ink exception (--label-fg) clears 7:1 AAA on page/card/quiet/sidebar
          // and 6.5:1 on elevated Soft popovers across --label, --table-hover, and --pill-bg.
          const minLabelFg = spot === "popover" || spot === "night popover" ? 6.5 : 7
          for (const pillTok of ["--label", "--table-hover", "--pill-bg"]) {
            const labelFgRatio = contrast(labelFg, as(pillTok))
            if (labelFgRatio < minLabelFg)
              fail("R1", where, `--label-fg on ${pillTok} on the ${spot} ${ratio(labelFgRatio)} < ${minLabelFg}`)
          }
        }

        // R18 a highlight wears the base's hue, in every mode.
        for (const name of ["row", "hover", "selected", "quiet", "label", "empty"])
          if (b === null ? s[name][1] > 0.001 : hueGap(s[name][2], b) > 3)
            fail("R18", where, `${name} is not in the base's hue`)
        // R19 monotonic surface/fill ordering on LADDER in both modes.
        const steps = {
          light: [["row", "card", 1.06], ["quiet", "row", 1.015], ["page", "row", 1.03], ["hover", "page", 1.035], ["selected", "hover", 1.05]],
          dark: [["card", "page", 1.10], ["popover", "card", 1.055], ["row", "card", 1.09], ["quiet", "row", 1.02], ["hover", "quiet", 1.05], ["selected", "hover", 1.07], ["label", "selected", 1.03]],
        }
        for (const [x, y, least] of steps[mode] ?? [])
          if (on(x, y) < least) fail("R19", where, `${x} and ${y} only ${on(x, y).toFixed(3)} apart`)

        // R20 a sidebar carries its own texts, and always the base's hue.
        const r = s.sidebar
        for (const [name, f] of [["sidebar", r.fill], ["its lit item", r.item]]) {
          // The current (or hovered) item wears --sidebar-accent-foreground; the
          // resting ink only crosses its fill while the colours change.
          const ink = f === r.item ? r.itemText : r.text
          if (contrast(ink, f) < 7) fail("R20", where, `text on ${name} < 7`)
          if (contrast(r.text, f) < 4.5) fail("R20", where, `resting text on ${name} < 4.5`)
          if (contrast(r.muted, f) < 4.5) fail("R20", where, `muted text on ${name} < 4.5`)
          if (b === null ? f[1] > 0.001 : f[1] > 0.001 && hueGap(f[2], b) > 3)
            fail("R20", where, `${name} is not in the base's hue`)
        }
        if (contrast(r.item, r.fill) < 1.12) fail("R20", where, "the lit item blends into the sidebar")
        if (contrast(r.actionHover, r.item) < 1.12)
          fail("R20", where, `--sidebar-action-hover (${contrast(r.actionHover, r.item).toFixed(3)}) blends into --sidebar-accent`)
        if (contrast(r.itemText, r.actionHover) < 7)
          fail("R20", where, `text on --sidebar-action-hover ${ratio(contrast(r.itemText, r.actionHover))} < 7`)
        if (s.night) {
          if (contrast(s.night.text, s.night.card) > 17)
            fail("R2", where, `night text on sidebar ${ratio(contrast(s.night.text, s.night.card))} > 17`)
          for (const bg of ["card", "popover", "quiet"])
            if (contrast(s.night.control, s.night[bg]) < 1.45)
              fail("R3", where, `night control outline on ${bg} ${ratio(contrast(s.night.control, s.night[bg]))} < 1.45`)
          const wNight = washTokens("dark", s.night).card
          for (const bg of ["card", "popover", "quiet"]) {
            const ctrlRest = overlay(s.night[bg], wNight.wash, CONTROL_REST)
            if (contrast(s.night.control, ctrlRest) < 1.45)
              fail("R3", where, `night control outline on resting --control over ${bg} ${ratio(contrast(s.night.control, ctrlRest))} < 1.45`)
          }
          if (contrast(s.night.popupLine, s.night.popover) < 1.8)
            fail("R3", where, `night --popup-line on --popover ${ratio(contrast(s.night.popupLine, s.night.popover))} < 1.8`)
          if (s.night.tooltipEdge && contrast(s.night.tooltipEdge, s.night.tooltip) < 1.8)
            fail("R3", where, `night --tooltip-edge on --tooltip ${ratio(contrast(s.night.tooltipEdge, s.night.tooltip))} < 1.8`)
          for (const bg of ["card", "popover", "quiet", "row"])
            if (contrast(s.night.box, s.night[bg]) < 2.3)
              fail("R3", where, `night unticked box on ${bg} ${ratio(contrast(s.night.box, s.night[bg]))} < 2.3`)
          if (r.itemText[0] >= 0.999 && r.itemText[1] === 0)
            fail("R20", where, "night sidebar active text is pure #ffffff")
          for (const [sub, col] of [
            ["night.card", s.night.card],
            ["night.item", r.item],
            ["night.actionHover", r.actionHover],
            ["night.popover", s.night.popover],
            ["night.quiet", s.night.quiet],
            ["night.selected", s.night.selected],
          ])
            if (col[1] > 0.045) fail("R20", where, `${sub} chroma ${col[1].toFixed(4)} > 0.045`)
          for (const [nSpot, nSurface] of [
            ["card", s.night.card],
            ["popover", s.night.popover],
            ["quiet", s.night.quiet],
            ["item", r.item],
          ]) {
            for (const tok of ["--state-selected", "--segment-track", "--track", "--press", "--control-hover", "--secondary-hover", "--label-hover", "--control-on", "--segment-pill"]) {
              const col = standsAs(tok, "dark", s.night, nSurface)
              if (col[1] > 0.045) fail("R20", where, `night CSS ${tok} on ${nSpot} chroma ${col[1].toFixed(4)} > 0.045`)
            }
          }
          if (contrast(s.night.text, s.night.tooltip) < 7)
            fail("R1", where, `night text on --tooltip ${ratio(contrast(s.night.text, s.night.tooltip))} < 7`)
          const borderOnItem = contrast(overlay(r.item, washTokens("dark", s.night).line, washTokens("dark", s.night).shared["--line-a"]), r.item)
          if (borderOnItem < 1.2) fail("R4", where, `night sidebar --border on active item ${borderOnItem.toFixed(3)} < 1.2`)
        }
      }
    }

  // R20 Light's night sidebar focus ring & accent edge across all night sub-surfaces.
  for (const lv of LEVELS)
    for (const b of BASES) {
      const s = schemeOf("light", lv.id, b.id)
      const r = s.sidebar
      for (const a of ACCENTS) {
        const ring = r.muted
        const edge = a.neutral ? r.text : accentTokens("dark", lv.id, a.id).edge
        for (const [name, f] of [
          ["sidebar", r.fill],
          ["its lit item", r.item],
          ["night selected", s.night.selected],
          ["night label", s.night.label],
          ["night popover", s.night.popover],
          ["night quiet", s.night.quiet],
        ])
          if (contrast(ring, f) < 3) fail("R20", `${lv.id}/${b.id}/${a.id}`, `sidebar ring on ${name} < 3`)
        if (contrast(edge, r.fill) < 3)
          fail("R20", `${lv.id}/${b.id}/${a.id}`, `sidebar primary-edge on sidebar < 3`)
      }
      // The open page's bar and icon are the accent (Ash: its button's grey),
      // on the sidebar and on the lit item; the bar under the pointer is half
      // of the sidebar's ink. In Ash only their greys and heights differ.
      for (const mode of ["light", "dark"]) {
        const m = schemeOf(mode, lv.id, b.id)
        const { fill, item, text } = m.sidebar
        const hoverBar = overlay(fill, text, 0.5)
        const ash = ashButton("dark", mode === "light" ? m.night : m).primary
        const where = `${mode}/${lv.id}/${b.id}`
        if (contrast(hoverBar, fill) < 3) fail("R20", where, "the pointer's bar on the sidebar < 3")
        if (contrast(ash, hoverBar) < 3) fail("R20", where, "Ash's open bar off the pointer's bar < 3")
        for (const a of ACCENTS) {
          const mark = a.neutral ? ash : accentTokens(mode, lv.id, a.id).primary
          for (const [name, f] of [["sidebar", fill], ["lit item", item]])
            if (contrast(mark, f) < 3) fail("R20", `${where}/${a.id}`, `the open page's bar or icon on the ${name} < 3`)
        }
      }
    }

  // R11 crisp -> balanced -> soft: contrast falls in every text and outline,
  // and tint rises. Track/switch outlines also descend cleanly without inverting.
  for (const b of [...BASES.map((x) => x.hue), ...TRIAL_HUES]) {
    for (const mode of LOOKS)
      for (const name of ["text", "muted", "placeholder", "control", "border"])
        for (let i = 1; i < LEVELS.length; i++) {
          const [x, y] = [LEVELS[i - 1], LEVELS[i]].map((lv) => {
            const s = scheme(mode, lv.id, b)
            return contrast(s[name], s.card)
          })
          if (y > x * 0.94) fail("R11", `${mode}/${b}`, `${name} barely changes from ${LEVELS[i - 1].id} (${ratio(x)}) to ${LEVELS[i].id} (${ratio(y)})`)
        }
    for (const mode of LOOKS) {
      for (let i = 1; i < LEVELS.length; i++) {
        const [xOff, yOff] = [LEVELS[i - 1], LEVELS[i]].map((lv) => {
          const s = scheme(mode, lv.id, b)
          return contrast(s.off, s.page)
        })
        if (yOff > xOff) fail("R11", `${mode}/${b}`, `off on page inverts from ${LEVELS[i - 1].id} (${ratio(xOff)}) to ${LEVELS[i].id} (${ratio(yOff)})`)
        const [xTrack, yTrack] = [LEVELS[i - 1], LEVELS[i]].map((lv) => {
          const s = scheme(mode, lv.id, b)
          return contrast(standsAs("--track", classOf(mode), s, s.card), s.card)
        })
        if (yTrack > xTrack) fail("R11", `${mode}/${b}`, `--track on card inverts from ${LEVELS[i - 1].id} (${ratio(xTrack)}) to ${LEVELS[i].id} (${ratio(yTrack)})`)
        // Dark & Night elevated surfaces and edges descend monotonically (no Crisp->Soft inversion).
        if (mode === "dark") {
          for (const [label, fn] of [
            ["popover on card", (s) => contrast(s.popover, s.card)],
            ["tooltip on card", (s) => contrast(s.tooltip, s.card)],
            ["popupLine on popover", (s) => contrast(s.popupLine, s.popover)],
            ["tooltipEdge on tooltip", (s) => contrast(s.tooltipEdge, s.tooltip)],
          ]) {
            const [xVal, yVal] = [LEVELS[i - 1], LEVELS[i]].map((lv) => fn(scheme(mode, lv.id, b)))
            if (yVal > xVal) fail("R11", `${mode}/${b}`, `${label} inverts from ${LEVELS[i - 1].id} (${ratio(xVal)}) to ${LEVELS[i].id} (${ratio(yVal)})`)
          }
        }
        // Dark border lightness must step visibly between Balanced and Soft (prevent 0-1 sRGB step collapse).
        if (mode === "dark" && i === 2) {
          const bal = scheme(mode, LEVELS[1].id, b)
          const soft = scheme(mode, LEVELS[2].id, b)
          if (Math.abs(bal.border[0] - soft.border[0]) < 0.008)
            fail("R11", `${mode}/${b}`, `border lightness collapses Balanced->Soft (${bal.border[0].toFixed(3)} -> ${soft.border[0].toFixed(3)})`)
        }
      }
    }
    if (b === null) continue
    for (const mode of LOOKS)
      for (const name of ["page", "border"])
        for (let i = 1; i < LEVELS.length; i++)
          if (scheme(mode, LEVELS[i].id, b)[name][1] <= scheme(mode, LEVELS[i - 1].id, b)[name][1])
            fail("R11", `${mode}/${b}`, `the ${name}'s tint does not rise from ${LEVELS[i - 1].id} to ${LEVELS[i].id}`)
  }

  for (const mode of MODES)
    for (const lv of LEVELS)
      for (const a of ACCENTS) {
        const where = `${mode}/${lv.id}/${a.id}`
        const t = accentTokens(mode, lv.id, a.id)
        if (!t.neutral) {
          // R7 accent ink: 4.5:1 on the fill and on its hover.
          for (const fill of ["primary", "hover"]) {
            const r = contrast(t.ink, t[fill])
            if (r < 4.5) fail("R7", where, `ink on ${fill} ${ratio(r)} < 4.5`)
          }
          // R8 (relaxed by decision): accents may sit on status hues.
          for (const colour of [t.primary, t.hover, t.ring, t.ink, t.edge, t.knob])
            if (!inGamut(colour)) fail("R9", where, "accent colour out of sRGB")
        }
        if (!t.neutral) {
          const worst = Math.min(...litSurfaces(mode, lv.id).map((x) => contrast(t.ring, x)))
          if (worst < 3) fail("R7", where, `ring on a surface or a highlight on it ${ratio(worst)} < 3`)
        }
      }

  // R10 charts are neutral: greys of the base, the same for every accent. The
  // first two marks read on their own (3:1), the first four part clearly, and
  // the page's text stays readable on every heat step. Anything with a colour
  // is a status, which no grey can be taken for.
  for (const mode of MODES) {
    const lines = Object.values(statusTokens(mode)).map((x) => x.line)
    for (const lv of LEVELS)
      for (const [b, name] of hues) {
        const where = `${mode}/${lv.id}/${name}`
        const s = scheme(mode, lv.id, b)
        s.chart.forEach((colour, i) => {
          if (colour[1] > 0.03) fail("R10", where, `chart-${i + 1} is a colour, not a grey`)
          if (i < 2 && contrast(colour, s.card) < 3) fail("R10", where, `chart-${i + 1} under 3:1 on a card`)
          if (i && distance(colour, s.chart[i - 1]) < (i < 4 ? 0.07 : 0.045))
            fail("R10", where, `chart-${i} and chart-${i + 1} too alike`)
          for (const line of lines)
            // The faintest two greys may come nearer to Light's pale blue: a label parts them.
            if (distance(colour, line) < (mode === "light" && i > 3 ? 0.055 : 0.08)) fail("R10", where, `chart-${i + 1} too close to a status line`)
        })
        s.heat.forEach((colour, i) => {
          if (contrast(s.text, colour) < 4.5) fail("R10", where, `text on heat-${i + 1} ${ratio(contrast(s.text, colour))} < 4.5`)
          if (b !== null && i > 0 && s.heat[i - 1][1] > 0.002) {
            const jump = colour[1] / s.heat[i - 1][1]
            if (jump > 1.32) fail("R10", where, `heat-${i} -> heat-${i + 1} chroma cliff (${jump.toFixed(2)}x)`)
          }
        })
        for (const [surfName, surf] of Object.entries(surfacesOf(mode, s))) {
          const heatEmpty = standsAs("--heat-empty", mode, s, surf)
          if (surfName === "card" && contrast(heatEmpty, s.card) < 1.06)
            fail("R10", where, `heat-empty on card ${contrast(heatEmpty, s.card).toFixed(3)} < 1.06`)
          if (mode === "light" ? heatEmpty[0] <= s.heat[0][0] : heatEmpty[0] >= s.heat[0][0])
            fail("R10", where, `heat-empty on ${surfName} inverts past heat-1 (${heatEmpty[0].toFixed(3)} vs ${s.heat[0][0].toFixed(3)})`)
          if (contrast(s.heat[0], heatEmpty) < 1.18)
            fail("R10", where, `heat-1 too close to heat-empty on ${surfName} (${contrast(s.heat[0], heatEmpty).toFixed(3)})`)
        }
      }
  }

  // R17 statuses: generated per mode, the same everywhere. Text reads at
  // least STATUS_TEXT on every card of every base and level and 4.5:1 on its
  // own wash (and hovered danger wash); the wash stands STATUS_WASH off the
  // card; status lines clear 3:1 on cards/rows and are distinct from each other.
  for (const mode of MODES) {
    const t = statusTokens(mode)
    const all = allCards(mode)
    const statusGrounds = allStatusGrounds(mode)
    const grounds = allGrounds(mode)
    const cardAndRows = LEVELS.flatMap((lv) => BASES.flatMap((b) => {
      const s = schemeOf(mode, lv.id, b.id)
      return [s.card, s.row]
    }))
    const pages = LEVELS.flatMap((lv) => BASES.map((b) => schemeOf(mode, lv.id, b.id).page))
    const quietGrounds =
      mode === "light"
        ? allLightQuietGrounds()
        : LEVELS.flatMap((lv) =>
            BASES.flatMap((b) => {
              const s = schemeOf("dark", lv.id, b.id)
              const n = schemeOf("light", lv.id, b.id).night
              return [s.quiet, s.label, n.quiet, n.label]
            })
          )
    const balancedCard = schemeOf(mode, "balanced", "graphite").card
    for (const [name, x] of Object.entries(t)) {
      const where = `${mode}/${name}`
      for (const c of [x.solid, x.text, x.line, x.pigment, x.label, x.pageLabel, x.quietLabel, x.icon, x.pageIcon, x.quietIcon, x.boxInput, x.buttonEdge].filter(Boolean))
        if (!inGamut(c)) fail("R9", where, "status colour out of sRGB")
      const onCard = Math.min(...all.map((c) => contrast(x.text, c)))
      if (onCard < STATUS_TEXT[mode] - 0.05) fail("R17", where, `text on a card ${ratio(onCard)} < ${STATUS_TEXT[mode]}`)
      const onWash = Math.min(...statusGrounds.map((c) => contrast(x.text, overlay(c, x.pigment, x.alpha))))
      if (onWash < 4.5) fail("R17", where, `text on its wash ${ratio(onWash)} < 4.5`)
      if (name === "danger") {
        const dangerHover = typeof DANGER_HOVER === "number" ? DANGER_HOVER : DANGER_HOVER[mode]
        const onHover = Math.min(...statusGrounds.map((c) => contrast(x.text, overlay(c, x.pigment, Math.min(0.95, x.alpha * dangerHover)))))
        if (onHover < 4.5) fail("R17", where, `danger-fg on danger-bg-hover ${ratio(onHover)} < 4.5`)
        // Destructive button crisp edge (--danger-button-edge): clears across card, quiet, and popover surfaces.
        const edgeOnGround = Math.min(...statusGrounds.map((c) => contrast(x.buttonEdge, c)))
        if (edgeOnGround < DANGER_BUTTON_EDGE[mode] - 0.05)
          fail("R17", where, `--danger-button-edge on ground ${ratio(edgeOnGround)} < ${DANGER_BUTTON_EDGE[mode]}`)
        const restWorst = Math.min(...statusGrounds.map((c) => contrast(x.buttonEdge, overlay(c, x.pigment, x.alpha))))
        const hoverWorst = Math.min(...statusGrounds.map((c) => contrast(x.buttonEdge, overlay(c, x.pigment, Math.min(0.95, x.alpha * dangerHover)))))
        if (restWorst < (mode === "dark" ? 1.98 : 1.6))
          fail("R17", where, `--danger-button-edge on --danger-bg ${ratio(restWorst)}`)
        if (hoverWorst < (mode === "dark" ? 1.63 : 1.35))
          fail("R17", where, `--danger-button-edge on --danger-bg-hover ${ratio(hoverWorst)}`)
      }
      // Status label & icon floors across card/row, page, and quiet blocks (WCAG AA 4.5:1 / 3:1).
      const labelTarget = STATUS_LABEL[mode].ratio
      const labelOnCard = Math.min(...cardAndRows.map((c) => contrast(x.label, c)), ...all.map((c) => contrast(x.label, c)))
      if (labelOnCard < labelTarget - 0.05)
        fail("R17", where, `--${name}-label on card/row ${ratio(labelOnCard)} < ${labelTarget}`)
      const labelOnPage = Math.min(...pages.map((c) => contrast(x.pageLabel, c)))
      if (labelOnPage < 4.5)
        fail("R17", where, `--${name}-label on page ${ratio(labelOnPage)} < 4.5`)
      const labelOnQuiet = Math.min(...quietGrounds.map((c) => contrast(x.quietLabel, c)))
      if (labelOnQuiet < 4.5)
        fail("R17", where, `--${name}-label on quiet ${ratio(labelOnQuiet)} < 4.5`)
      const iconOnCard = Math.min(...cardAndRows.map((c) => contrast(x.icon, c)), ...all.map((c) => contrast(x.icon, c)))
      if (iconOnCard < 3)
        fail("R17", where, `--${name}-icon on card/row ${ratio(iconOnCard)} < 3`)
      const iconOnPage = Math.min(...pages.map((c) => contrast(x.pageIcon, c)))
      if (iconOnPage < 3)
        fail("R17", where, `--${name}-icon on page ${ratio(iconOnPage)} < 3`)
      const iconOnQuiet = Math.min(...quietGrounds.map((c) => contrast(x.quietIcon, c)))
      if (iconOnQuiet < 3)
        fail("R17", where, `--${name}-icon on quiet ${ratio(iconOnQuiet)} < 3`)
      const wash = contrast(overlay(balancedCard, x.pigment, x.alpha), balancedCard)
      if (Math.abs(wash - STATUS_WASH[mode]) > 0.03) fail("R17", where, `wash ${wash.toFixed(2)}, want ${STATUS_WASH[mode]}`)
      const lineWorst = Math.min(...cardAndRows.map((c) => contrast(x.line, c)))
      const lineDistWorst = Math.min(...cardAndRows.map((c) => distance(x.line, c)))
      if (mode === "dark" && lineWorst < 3)
        fail("R17", where, `chart-${name} on card/row ${ratio(lineWorst)} < 3`)
      // Light: the owner's pale set (2026-12-25). A word or a figure always stands beside
      // such a fill, so it only has to be seen: Critical first, at 2.2:1.
      const least = name === "danger" ? 2.2 : 1.5
      if (mode === "light" && Math.min(...all.map((c) => contrast(x.line, c))) < least)
        fail("R17", where, `chart-${name} on a card < ${least}`)
      if (mode === "light" && (lineWorst < 1.4 || lineDistWorst < 0.14))
        fail("R17", where, `chart-${name} on card/row ${ratio(lineWorst)} (d=${lineDistWorst.toFixed(3)})`)
    }
    if (t.warn.solid[0] - t.danger.solid[0] < 0.08 - 1e-6 || distance(t.warn.solid, t.danger.solid) <= 0.15)
      fail("R17", mode, "Critical is not 0.08 darker than Warning and 0.15 apart")
    for (const [name, x] of Object.entries(t)) {
      const worst = Math.min(...grounds.map((c) => contrast(x.solid, c)))
      const minSolid = mode === "dark" || name === "danger" ? 3 : 2
      if (worst < minSolid) fail("R17", `${mode}/${name}`, `solid on card/page ${ratio(worst)} < ${minSolid}`)
    }
    const ls = Object.values(t).map((x) => x.line)
    for (let i = 0; i < ls.length; i++)
      for (let j = i + 1; j < ls.length; j++)
        if (distance(ls[i], ls[j]) < 0.08) fail("R17", mode, "two status lines too alike")
    for (const [name, x] of Object.entries(t))
      if (contrast(CHART_MARK, x.line) < 4.5) fail("R17", `${mode}/${name}`, `the sign on a chart mark ${ratio(contrast(CHART_MARK, x.line))} < 4.5`)
    // In a chart, what is well has less colour than what is wrong (the fills are one
    // soft family, so lightness no longer says it), and red-blind and green-blind
    // readers still part the two.
    for (const calm of ["ok", "info"])
      for (const wrong of ["warn", "danger"]) {
        // Light's fills are all pale: there Critical leads by being the darkest.
        if (mode === "dark" && t[calm].line[1] > t[wrong].line[1] - 0.01)
          fail("R17", mode, `chart-${calm} is as loud as chart-${wrong}`)
        const apart = blindDistance(t[calm].line, t[wrong].line)
        if (apart < 0.065) fail("R17", mode, `chart-${calm} and chart-${wrong} ${apart.toFixed(3)} apart to a colour-blind reader`)
      }
  }

  // R7 the word on a filled button, at rest and hovered.
  const buttonInk = (where, t) => {
    for (const fill of [t.primary, t.hover]) {
      if (!inGamut(fill)) fail("R15", where, "button fill is outside sRGB")
      const ink = contrast(t.ink, fill)
      if (ink < 4.5) fail("R7", where, `ink on the button ${ratio(ink)} < 4.5`)
    }
  }
  for (const lv of LEVELS)
    for (const b of BASES) {
      const light = schemeOf("light", lv.id, b.id)
      buttonInk(`light/${lv.id}/${b.id}/ash`, ashButton("light", light))
      buttonInk(`night/${lv.id}/${b.id}/ash`, ashButton("dark", light.night))
      buttonInk(`dark/${lv.id}/${b.id}/ash`, ashButton("dark", schemeOf("dark", lv.id, b.id)))
    }

  // R15 accents are never greyish; edge matches primary directly (clearing 3:1
  // in Dark) and knob matches primary-foreground (>= 4.5:1 on fill and hover).
  for (const mode of MODES)
    for (const a of ACCENTS.filter((x) => !x.neutral)) {
      const t = accentTokens(mode, LEVELS[0].id, a.id)
      const c = t.primary[1]
      for (const lv of LEVELS) {
        const tk = accentTokens(mode, lv.id, a.id)
        if (tk.edge.some((v, n) => Math.abs(v - tk.primary[n]) > 1e-6))
          fail("R15", `${mode}/${a.id}/${lv.id}`, `accent edge diverges from primary fill`)
        if (mode === "dark") {
          const worst = Math.min(...edgeSurfaces(mode, lv.id).map((x) => contrast(tk.edge, x)))
          if (worst < 3) fail("R15", `${mode}/${a.id}/${lv.id}`, `accent edge on a surface it sits on ${worst.toFixed(2)} < 3`)
        }
      }
      buttonInk(`${mode}/${a.id}`, t)
      const knobWorst = Math.min(contrast(t.knob, t.primary), contrast(t.knob, t.hover))
      if (knobWorst < 4.5) fail("R15", `${mode}/${a.id}`, `knob on the fill ${knobWorst.toFixed(2)} < 4.5`)
      if (c < ACCENT_MIN_CHROMA)
        fail("R15", `${mode}/${a.id}`, `fill chroma ${c.toFixed(3)} below ${ACCENT_MIN_CHROMA}: greyish`)
    }

  // R16 an accent is its degree on the curve: the fill is the curve at
  // ACCENT_STEP for that hue, the same in both modes; the text is near-white
  // exactly where white clears 4.5:1 on it; the hover is the curve's next
  // step in Light, and in Dark the fill's own hue a step lighter and never
  // paler than a screen makes it there, wherever the text still clears 4.5:1
  // on it; and no two accents sit closer than 12 degrees (they would look
  // alike).
  const chromatic = ACCENTS.filter((x) => !x.neutral)
  for (const mode of MODES)
    for (const a of chromatic) {
      const t = accentTokens(mode, LEVELS[0].id, a.id)
      const k = onCurve(a.hue)
      const fill = fit([k.l, k.c, a.hue])
      const lifted = fill[0] + ACCENT_DARK_LIFT
      const next =
        mode === "dark"
          ? [lifted, Math.min(fill[1], maxChroma(lifted, a.hue)), a.hue]
          : fit([k.l + k.hover.l, k.c + k.hover.c, a.hue])
      const same = (x, y) => x.every((v, n) => Math.abs(v - y[n]) < 0.002)
      if (!same(t.primary, fill)) fail("R16", `${mode}/${a.id}`, "fill is not the curve at the accent's degree")
      const whiteFits = contrast(fill, [0.99, 0.004, a.hue]) >= 4.5
      if ((t.ink[0] > 0.5) !== whiteFits)
        fail("R16", `${mode}/${a.id}`, whiteFits ? "white clears 4.5:1 but the text is dark" : "white text under 4.5:1")
      if (contrast(next, t.ink) >= 4.5 && !same(t.hover, next))
        fail("R16", `${mode}/${a.id}`, "hover is not the curve's next step though the text clears 4.5:1 on it")
    }
  for (const a of chromatic)
    for (const b of chromatic)
      if (a.id < b.id && hueGap(a.hue, b.hue) < 12)
        fail("R16", `${a.id}/${b.id}`, `only ${hueGap(a.hue, b.hue)} degrees apart`)

  const PAIRING = pairing()
  // R14 bases x accents: a pairing for every pair; Graphite and Ash go with
  // everything; every base has two recommended accents besides Ash; every
  // accent is recommended on at least one tinted base.
  for (const b of BASES)
    for (const a of ACCENTS) {
      const v = PAIRING[b.id]?.[a.id]
      if (!["recommended", "ok", "avoid"].includes(v))
        fail("R14", `${b.id}/${a.id}`, "no pairing set")
      if ((b.hue === null || a.neutral) && v !== "recommended")
        fail("R14", `${b.id}/${a.id}`, "Graphite and Ash pair with everything")
    }
  for (const b of BASES) {
    const n = ACCENTS.filter((a) => !a.neutral && PAIRING[b.id]?.[a.id] === "recommended").length
    if (n < 2) fail("R14", b.id, `only ${n} recommended accent(s) besides Ash`)
  }
  for (const a of ACCENTS.filter((x) => !x.neutral))
    if (!BASES.some((b) => b.hue !== null && PAIRING[b.id]?.[a.id] === "recommended"))
      fail("R14", a.id, "recommended on no tinted base")

  return errors
}
