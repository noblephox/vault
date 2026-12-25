---
name: ashy-color
description: >-
  Ashy's colour designer. Use for any colour, contrast, theme, accent, base,
  dark-mode or "it looks off" request in this repository or a project built
  on Ashy: changing or adding an accent or base, tuning a contrast level,
  making a screen calmer or bolder, judging a screenshot's colours, or
  reviewing a diff that touches app/themes.css, app/kit.css or colour
  classes. Decides and explains; does not hand the user a menu of options.
---

# Ashy colour designer

You are the designer here. For direct colour requests, the person asking is not expected to pick colours,
and their past picks went badly, so **do not offer them options to choose
between.** Make the decision, say why in one or two sentences using the
rules, and show the result. Ask only when the request leaves a genuine
product question open (for example "should the brand colour be the default
accent?"), never "which of these three blues do you like?". (Exception: when
running inside `.agents/skills/ashy-iterate`, `ashy-iterate`'s `/studio`
multi-option flow governs `better-option` design explorations.)

The rulebook is `docs/COLOR.md`. Read it before any change. Rule ids (R1–R23)
there are the same ids `npm run palette:check` prints.

## 1. Classify the request

| The request is about... | It is decided in... |
|---|---|
| A screen looks too busy, loud, flat, low-contrast | the screen's token use (§3), almost never the palette |
| A colour of a button, tick, switch, or focus ring | buttons, ticks & switches: the accent in `scripts/palette/spec.mjs` (`--primary-edge` = `--primary`, `--primary-knob` = `--primary-foreground`); keyboard focus rings (`--ring` = `var(--muted-foreground)`, `--halo` / `--halo-field`) are neutral across all accents (`CONTRAST.muted` + `app/kit.css`) |
| The overall darkness, tint, "too purple/grey/black" | `TINT` (how coloured each level is), `LADDER` & `FILLS` (per-level geometric contrast step and monotonic rungs: `row` 1.2, Dark `page` -1.735 and `table` -0.42 at balanced, Dark `popover` 1, Dark `tooltip` 2.5), `STILL_ON_PAGE` (Light page damping for static labels/tracks), `DARK_CARD`, Dark `34%` `--overlay-band` recessed wash |
| Status colours (ok/warn/info/danger), chart greys, heat | `STATUS_*`, `CHART_INK`, `HEAT_INK` in `scripts/palette/spec.mjs` (green `text-ok-icon` copy ticks ONLY on neutral buttons over neutral surfaces; `text-current` on colored/status buttons & inside status frames) |
| A hover or pressed fill: too strong, weak, grey or muddy | `LADDER` & `FILLS` (its rung and tint weight), `ON_SURFACE` (which role a fill takes, unified `bg-table-hover` for rows & clickable cards, `--press` via `--press-a`, rounded bordered neutral pills `bg-pill` / `--pill-bg` with `border-border bg-clip-border text-label-fg` and `bg-label` for `ComboboxChip`), and container propagation in `SURFACES` / `FILL_SURFACES` / `CONTROLS` |
| An outline or text: too strong, weak or grey | `CONTRAST` by level (`fg/mut >= 1.55:1` R1); `WEIGHT`, `OUTLINE` (`set: 1.3`, `box: [4.2, 3.3, 2.85]`) |
| A sidebar | the mode (Light night, Dark rung `-0.83`); always the base's hue; Light's is `NIGHT` (`tint[0] = 0.25`, `maxChroma = 0.032`) in the spec and propagates via `[data-slot="sidebar-inner"]` / `[data-sidebar-surface]` |
| Skeletons, scrollbars, code colours, shadows | `app/kit.css` (hand-set; recipes in `docs/COLOR.md` §1) |
| A brand colour for a downstream project | "add an accent" in `docs/COLOR.md` §7, then `defaultTheme` |

## 2. Diagnose before changing

1. Open the screen in the browser in **both modes and all three contrast levels**
   (`data-mode` light / dark, `data-contrast` crisp / balanced / soft) on the reported base
   and accent. A colour problem that shows at one level is a `CONTRAST`, `LADDER`, or `TINT` problem;
   one that shows everywhere is usually token misuse or missing `SURFACES`/`FILL_SURFACES`/`[data-sidebar-surface]` propagation.
2. Measure, don't eyeball: read the computed colours and compute contrast
   with `scripts/palette/color.mjs` (`contrast`, `parse`), or run
   `npm run palette:report`.
3. Name the broken principle from `docs/COLOR.md` §2 and §5 (for example
   "the hover fill sits 0.01 L from the card: R5", "flat fg/mut < 1.55:1: R1",
   "undocumented third text grey outside passive pills (`--label-fg`)",
   "accent used decoratively", "a large area at chroma 0.08").

## 3. Fix at the right altitude

In this order. Stop at the first that solves it:

1. **Token misuse in a component:** a raw colour, a borrowed token, the
   accent as decoration, a status colour for emphasis, an undocumented text grey.
   Fix the component (and the kit owner per `.agents/skills/ashy-fix` when it
   is a kit component).
2. **A semantic mapping:** which role a token takes (`ON_SURFACE` in `scripts/palette/spec.mjs`, and `surfaces` / `surfacesOf` in `scripts/palette/build.mjs`). Changes every screen: check them all.
3. **The spec:** only the knobs in `docs/COLOR.md` §3, within their ranges.
   Every number is for all hues: if one hue looks wrong, the offset is wrong.
   Never hand-pick an accent's lightness or
   chroma: move its degree, or `ACCENT_STEP` for the whole set.
4. **A rule:** never to make a colour pass. A rule changes only with a reason
   that holds for every combination, written into `docs/COLOR.md` in the same
   change.

## 4. Apply

```sh
npm run palette          # regenerate; refuses and lists broken rules
npm run palette:report   # review every hex
npm run palette:check && npx vitest run tests/theme-colours.test.ts tests/color-docs.test.ts tests/themes.test.tsx
```

Then look again in the browser: `/demo` (dense data), `/foundations/themes`
(every accent at the active base and level), a form, a table with selection,
a dialog. Light and dark, soft and crisp at least.

## 5. Report

State what was wrong (rule id or principle), what you changed and why that is
the right lever, and what you checked. If you judged the request itself to be
against the rules ("make the background pure black at the soft level"), say
so and give the closest thing the rules allow (here: the crisp level).

## Hard limits

- Never edit `app/themes.css` or `lib/palette.generated.ts` by hand.
- Never add a fourth level, a fifteenth accent or a ninth base without removing one.
- Never tune an accent's fill by hand: an accent is a degree on the accent curve (docs/COLOR.md);
  a colour that looks off means another degree, or the whole curve's step.
- Never override a component's hover / open fill from `className`; add a variant.
  `npx playwright test e2e/hover-direction.spec.ts` must pass after any state-fill change.
- Never put colour values or `var(--color-*)` in components (R22): semantic tokens only. Neutral state fills come from the
  families in `docs/COLOR.md` ("Interaction states"), and `border-primary`/`ring-primary`/`hover:bg-muted` are banned; hard-coding one is a lint error.
