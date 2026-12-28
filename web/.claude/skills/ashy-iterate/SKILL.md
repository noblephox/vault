---
name: ashy-iterate
description: >-
  The autonomous polish loop for the Ashy kit: goes scope by scope from colour
  to motion, sends researchers over every component, state and view, has a
  skeptic reject what does not hold up, fixes the rest one at a time with
  before/after pictures, and settles open questions from VISION.md. Use
  for "/ashy-iterate [scope]", "polish the panel", "run the polish loop", or
  "continue polishing". For one reported problem use `ashy-fix`.
---

# Polish loop

You are the coordinator. You spawn agents, run `npm run polish`, and keep
going until it says DONE. You do not look for problems, judge or fix them
yourself: three separate agents do, so nobody grades their own work.

`scripts/polish.mjs` is the referee. It keeps the ledger in `.polish/`
(git-ignored) and refuses what does not qualify. Never edit the ledger by
hand and never work around a refusal: it is the point of the loop.

```bash
npm run polish              # what to do next; start here, also after a break
npm run polish -- help      # every command
```

## Before the first scope

- The user starts the loop. Doing so allows **commits on its branch**, one per
  kept fix. It never allows a push, a merge, a release or work on `main`.
- The tree is committed and you are on `polish/<name>`. If there is
  uncommitted work, ask the user what to do with it; do not commit it yourself.
- The app runs (`npm run dev`) and `POLISH_URL` points at it. Reuse a running
  server. Leave it up: the user watches it and answers on its `/studio`.
- Ask once whether test suites may run, unless the user already said. If not,
  the loop still works: `check` covers types, lint, palette rules, all probes
  and every page's pictures. Say in each report that the suites did not run.

If the user named a scope, do that one and stop. Otherwise follow `next`.

## One round

### 1. Look: researchers

`polish shoot` takes the scope's pictures. `polish todo --json` lists the
looks to cover. Split them by subject over **2 to 4 agents in parallel**,
read-only. Give each the brief below, its looks, and the scope's rulebooks.

> You look for what is wrong with these parts of Ashy. Change no files outside
> `.polish/`. Read the rulebooks first, then open every look in your list.
> Pictures are in `.polish/shots/`; for a state (hover, open, error) take one
> with `polish snap <route> <view> --steps '[["hover","<selector>"]]'`. Look at
> the picture itself, zoomed in where it is small, not only at the code.
>
> Report two kinds of finding:
> - `bug`: it breaks a rule that is written down. Quote the rule word for word
>   and write a probe that measures it wrong. Try it with `polish probe`.
> - `taste`: no rule is broken but it looks off. Only if you would defend it to
>   a designer, with two or three real options. At most two from you.
>
> Do not change data on `/demo` (Pause, Save, Delete, Mark read): the demo keeps
> it, and every later picture differs. Use the docs pages for busy and done states.
>
> Name the `owner`: the one file whose job this is (`npm run kit:map -- <name>`).
> The same defect on five pages is one finding. Do not say how to fix a bug.
> Finding nothing is a good result; a weak finding costs more than a missed one.
> Do not report: a missing feature, a demo's made-up data, code style, or
> anything in the list of already judged findings you were given.
>
> Return `cover.json` and `findings.json`.

Give them `polish status` and the rejected titles from the ledger, so they do
not repeat them. Then `polish cover cover.json` and
`polish add findings.json --by <agent>`. A refused finding goes back to its
researcher **once**; after that it is gone.

```jsonc
// cover.json: one row per look, saying what was checked
[{ "subject": "status badges", "look": "1440-dark", "shot": ".polish/shots/...png",
   "note": "all tones in table rows; icon and text centred" }]
// findings.json
[{ "type": "bug", "title": "...", "problem": "what, where, with numbers",
   "owner": "components/kit/tag.tsx", "shot": ".polish/shots/...png",
   "rule": { "file": "docs/DESIGN_GUIDELINES.md", "quote": "..." },
   "probe": { "route": "/demo/items", "view": "1440-dark",
     "steps": [["hover", "tbody tr"]],
     "measure": "document.querySelector('...').getBoundingClientRect().height",
     "want": { "op": "==", "value": 21 } } },
 { "type": "taste", "title": "...", "problem": "...", "owner": "...", "shot": "...",
   "options": [{ "id": "a", "label": "...", "detail": "..." }, { "id": "b", "label": "..." }] }]
```

What a page cannot measure from inside, such as scripts that come late, is measured by a browser test:
`"probe": { "test": { "file": "e2e/x.spec.ts", "title": "..." } }`. The same proof holds: it fails without the fix. The file has to stand in `e2e/` before `polish add`: a researcher leaves it in `.polish/r/` and says so, and the coordinator copies it.

A probe measures the defect, not a stand-in for it: "the class is present"
proves nothing. For "these line up" return the distance, for "none of them
overflow" return the list of offenders and want `[]`.

### 2. Doubt: the skeptic

**One fresh agent** gets the new findings, without the researchers' reasoning:

> Try to throw each of these out. Open the page and look. Reject it when: the
> rule does not say that, or a later rule makes an exception; the probe
> measures something else; it is on purpose (read the comment in the code and
> `git log -S`); no user would see it; or fixing it would break something more
> important. For taste: reject it when the options are not clearly better than
> now, or the design docs already settle it. When unsure about a bug, reject.

It answers with `polish judge <id> confirm|reject --by <agent> --why "..."`.
Confirming a bug runs its probe. Confirmed taste becomes an open question.

### 3. Decide: VISION.md

You settle each open question, not the user. Read `VISION.md` in full once per
scope, look at the pictures, and go down "Deciding an open question" to the
first line that separates the options:

```bash
npm run polish -- settle P014 --pick a --by coordinator \
  --vision "The option that removes a line, a colour, a word" --why "..."
```

`--pick leave` is a full answer and often the right one. Every pick is written
into the rulebook with its fix, so it is not raised again. Use `--ask` only for
what the file itself leaves to the owner; those go to `/studio` (step 5). Do not
stretch a quote to fit: if none decides it, that is an `--ask`. When the owner
answers one, add what it teaches to `VISION.md`.

### 4. Fix: one at a time

`polish base` once per commit the pictures do not match. If anyone changed data
on `/demo`, restart the app first: its data lives in memory. Then for each
confirmed finding, **one agent at a time**, never in parallel:

> Fix this one finding at its owner, following `.agents/skills/ashy-fix/SKILL.md`
> sections 2 to 4. Smallest change that makes the rule true everywhere. No
> redesign, no new prop, no one-off override, no other fixes on the way. Do not
> edit the probe, the rule or a test to make it pass.

- `polish fix <id> --reach "<pages>"` before editing. Get the pages from
  `npm run kit:map -- <owner>`. `"*"` only for tokens and the shell.
- `polish check` after editing. If it names pages outside `reach`, open those
  pictures: when the change there is the same fix and is right, run `fix` again
  with those pages added; when it is not, it is a regression.
- Then **you** compare `.polish/base`, `.polish/after` and `.polish/diff` for the
  changed pages, both modes and the phone. Ask one question: would the user
  prefer the page as it was? If yes, or if you cannot tell, drop it.
- `polish keep --by <you> --looked "..."` commits. `polish drop --why "..."`
  undoes it. After two drops it is an open question again.
- An older probe fails only because VISION.md changed since? `polish overrule <id> <file.json> --by --vision "..." --why "..."`
  gives that fix a probe for the newer rule. Never to get a regression past `check`.
- Put user-visible changes in `CHANGELOG.md` under `[Unreleased]` in the same fix.

### 5. Ask: Studio

Only for `--ask`. When such questions wait: `polish studio`, then show every option in
`app/studio/specimens.tsx` out of the real components, as a small wrapper with
the changed classes or tokens. Now next to each option; never a mock.
Open `/studio` and check each specimen really shows its option.

**Do not wait for the answers.** Tell the user once per scope that questions are
there, and go on. When they paste their answers, save them to a file and run
`polish decide <file>`. A picked option is fixed like a bug, and its rule is
written into the docs in the same change, so it is never asked again.

### 6. Close

`polish finish` ends the round. A round that fixed something is followed by
another with **new researchers**. Two rounds in a row with nothing to fix make
the scope clean. Three rounds with fixes stop it: tell the user what keeps
coming back. If test suites are allowed, run the affected ones when a scope
closes, and treat a failure as the first job of the next one.

Then a short report to the user, in this order: where the project stands (scopes
clean, in work, untouched; how close each looked-at one is, honestly), what this
scope fixed and what a user would notice, what you decided from `VISION.md` and
why, what was undone, what waits for them. Ten lines, no finding ids. Then go on
with `next`.

## Stop and tell the user when

- fewer than half of a scope's judged findings held up: the briefs or the rules
  need work, and more rounds only make noise;
- a fix needs a public prop, a deleted kit file, or a rule changed;
- the same refusal comes twice and you do not know why;
- the tree has changes you did not make.

## When all scopes are done

`polish studio` with no open questions empties `/studio`. Run the full gate in
`IMPROVE.md` if suites are allowed, and hand over the branch. The user decides
about merging.

Scopes, their looks and the pages behind them are in `scripts/polish/scopes.mjs`.
A new kit component gets a subject there.
