"use client"

import * as React from "react"

import type { FormState } from "@/components/kit/form-state"

/**
 * Keeps an open form in step with its record when the vault is reloaded under
 * it. A field nobody typed in takes the newer value, so saving never puts an
 * old one back; what was typed stays. Returns the fields that were changed on
 * both sides, by label: saving replaces the other change, so the form says so.
 *
 * `source`: what the record is read from, another object after every reload.
 * `record`: the record as the vault has it now (undefined: not in there).
 * `hold`: the form's own save is running, which changes the record too.
 * `sent`: what the form last sent without learning whether it was stored; that
 * turning up is the form's own change, not somebody else's.
 */
export function useLatestRecord<R, T extends object>({
  form,
  source,
  record,
  toDraft,
  hold,
  sent,
}: {
  form: FormState<T>
  source: unknown
  record: R | undefined
  toDraft: (record: R) => T
  hold: boolean
  sent?: { typed: T; stored: T } | null
}) {
  type K = keyof T & string
  const [seen, setSeen] = React.useState(source)
  const [both, setBoth] = React.useState<K[]>([])

  if (!hold && source !== seen) {
    setSeen(source)
    const theirs = record === undefined ? form.saved : toDraft(record)
    const mine = form.draft
    const names = Object.keys(theirs) as K[]
    const own =
      sent && names.every((name) => Object.is(theirs[name], sent.stored[name]))
    const before = own ? sent.typed : form.saved
    const typed = names.filter(
      (name) =>
        !Object.is(mine[name], before[name]) &&
        !Object.is(mine[name], theirs[name])
    )
    // Also ends the word about the conflict that led here.
    form.saveAs(theirs)
    for (const name of typed) form.set(name, mine[name])
    setBoth(
      own
        ? []
        : typed.filter(
            (name) =>
              both.includes(name) || !Object.is(theirs[name], before[name])
          )
    )
  }

  return {
    changedOnBothSides: both
      .filter((name) => !Object.is(form.draft[name], form.saved[name]))
      .map((name) => form.fields[name].label),
    /** The form was opened on another record. */
    restart: () => {
      setSeen(source)
      setBoth([])
    },
  }
}
