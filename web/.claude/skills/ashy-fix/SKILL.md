---
name: ashy-fix
description: >-
  Maintainer procedure for fixing a reported problem in the Ashy kit itself
  (this repository): reproduce it, place it in a layer and family, work out
  what else it reaches, fix it once at the owner, guard it, and log it. Use
  for "/ashy-fix <what is wrong>", a screenshot of a visual bug, or any request
  to fix, polish or clean up kit components, tokens, demo screens or rules.
  Not for building screens in a downstream project (that is the `ashy` skill).
---

# Fixing Ashy

One report in, one root-cause fix out. The goal is a kit where each behaviour
has one owner, so the fix lands there and every screen gets it. A fix that
only makes the reported screen look right is not done.

Read `docs/KIT_MAP.md` first: layers, families, invariants, guards.

## 1. Reproduce and measure

- Open the route in a real browser at the width in the report. Measure the
  defect with numbers (rects, computed styles), not by eye.
- If it cannot be reproduced, stop and ask for the route, width, theme and data.
- Find the width band or state that triggers it. Bugs in fold, squeeze and
  budget logic live between breakpoints.

## 2. Place it

Name the **layer** and **family** (`docs/KIT_MAP.md`) and the **owner**: the
one file whose job the broken behaviour is. Ask "if a new screen were written
tomorrow, would it hit this too?" If yes, the owner is in the kit, not the screen.

## 3. Scope it

```bash
npm run kit:map -- <owner>
```

From its output, check each of these and write down what you found:

- **Siblings**: does the same defect exist in the family's other files?
- **Importers and routes**: which screens can the fix change?
- **Hand-written copies**: `grep` the screens for the same markup done by hand.
  Three or more copies means the kit is missing a component.
- **Rules**: does a rule in `.agents/skills/ashy/SKILL.md` or
  `docs/DESIGN_GUIDELINES.md` exist only to work around this? It goes when the fix lands.

## 4. Choose the fix class

Take the first that applies:

1. **Delete**: the cause is code or an option that should not exist.
2. **Fix the owner**: the component breaks its own invariant.
3. **Promote**: screens hand-write a pattern; make it a kit component and
   move every copy to it in the same change.
4. **Guard**: the code is right but nothing stops the mistake; add a lint rule or check.
5. **Rule**: only for a judgment no code can make. One rule, in one file.

Never:

- Patch the reported screen while the owner stays broken.
- Add a pixel size, `!` class or override in a screen to undo a kit class.
- Add a prop that only one screen uses.
- Fix one of `ListTable` / `DataTable` and leave the other.
- Add a CSS selector to `app/kit.css` that names one more special case; fix
  the component that needs the exception.

**A choice about how something looks is made in `/studio`, not in prose or a
chat mock.** Build the options in `app/studio/page.tsx` out of the real kit
components (`Specimen`, `SpecimenGrid`, `useTweaks` from `components/studio/`),
give the user the URL, and let them pick or copy the tweak JSON back. A mock
drawn outside the app renders differently from the app and decides nothing.

**Stop and ask the user** before starting when the fix changes a public prop
or export, changes how more than the affected family looks, deletes a kit
file, or when two fix classes are both reasonable and lead to different APIs.
Show the placement, the scope and your recommendation.

## 5. Guard first

Before the fix, make a check fail on the defect:

- An invariant that already exists in `docs/KIT_MAP.md`: extend its guard
  until it catches this case (a missed width, route or state).
- A new invariant: add it to the family in `docs/KIT_MAP.md` with its guard.
  Prefer geometry and behaviour (`e2e/audit.ts`, Testing Library) over
  asserting class names; a class-name test passes on a broken layout.
- Take the "before" pictures: `npm run visual:base`.

## 6. Fix, then prove the blast radius

Make the change at the owner. Then:

```bash
npm run palette:check && npm run typecheck && npm run lint && npm test
npm run kit:check && npm run ashy:manifest && npm run ashy:verify
cmp AGENTS.md CLAUDE.md && cmp AGENTS.md GEMINI.md
npm run studio:check   # after npm run studio:reset: the studio is empty in every commit
npm run e2e            # production build; set E2E_PORT if 3000 is taken
npm run visual:diff    # every route that now looks different
```

Every route in the visual diff is either in the scope from step 3 (look at
it: is the change right?) or a regression (fix it). Check the reported case
in the browser at the original width, in light and dark.

If the change is to props, behaviour or tokens, update the component's doc
comment and its page under `app/(docs)/`. If it makes a rule unnecessary,
delete the rule.

## 7. Log it

Put the studio back to empty first (`npm run studio:reset`): what it showed
is now in the kit, the docs page and the log.

Record the kit-level fix in `CHANGELOG.md` (and update or close the tracking
GitHub issue with layer, family, owner, scope, fix class, and guard). Anything
found on the way and not fixed gets its own issue; do not fix unrelated things
in the same change.

Report to the user: what was wrong and where it belonged, what else was
affected, what changed, what now guards it, and what was left open.
