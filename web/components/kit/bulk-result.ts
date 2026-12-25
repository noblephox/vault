import { toastUndo } from "@/components/kit/undo-toast"
import { ApiError, describeError } from "@/lib/api"
import { num, plural, type Noun } from "@/lib/format"
import { namesSummary } from "@/lib/selection"

/**
 * How an action is said: `did` what it did, `todo` the same in "Could not ...".
 * `to` stands behind the rows: "Set 3 checks to Disabled".
 */
export type BulkVerb = { did: string; todo: string; to?: string }

const say = (verb: string, rows: string, { to }: BulkVerb) =>
  [verb, rows, to].filter(Boolean).join(" ")

/** "Could not pause 3 items": the title when none went through. */
export const bulkFailed = (verb: BulkVerb, noun: Noun, total: number) =>
  `Could not ${say(verb.todo, plural(total, noun), verb)}`

/**
 * The toast after an action on several rows, the same words for every one:
 * all of them ("Paused 3 items"), only some ("Paused 2 of 3 items", a warning)
 * or none. `noun` is the table's `selectionNoun`: a bare word gets an s, so
 * give `{ one: "policy", other: "policies" }` where that is not the plural.
 * `reason` is the first refusal's. Leave the selection alone, so that
 * the refused rows stay ticked.
 */
export function bulkResult(
  verb: BulkVerb,
  noun: Noun,
  { done, total, reason }: { done: number; total: number; reason?: string }
) {
  if (done === total) {
    return { title: say(verb.did, plural(total, noun), verb), type: "success" }
  }
  return done > 0
    ? {
        title: say(verb.did, `${num(done)} of ${plural(total, noun)}`, verb),
        description: reason,
        type: "warning",
      }
    : {
        title: bulkFailed(verb, noun, total),
        description: reason,
        type: "error",
      }
}

/**
 * Writes row by row, past a refused one, where the backend has no bulk
 * endpoint. `done` holds each row's answer; `refused` is the first error, or
 * the one that got no answer at all: there it stops, for the next row would
 * wait as long. With nothing `done`, throw `refused`: `useBulkRunner` or the
 * ConfirmDialog says it.
 */
export async function bulkEach<T>(
  ids: readonly string[],
  write: (id: string) => Promise<T>
) {
  const done = new Map<string, T>()
  let refused: unknown
  for (const id of ids) {
    try {
      done.set(id, await write(id))
    } catch (err) {
      refused ??= err
      if (err instanceof ApiError && err.outcomeUnknown) {
        refused = err
        break
      }
    }
  }
  return {
    done,
    refused,
    reason: refused === undefined ? undefined : describeError(refused),
  }
}

/**
 * The toast after a bulk delete that took at least one row: names them, and its
 * Undo brings back those rows and no others. What an undo could not bring back
 * is what "Try again" takes up.
 */
export function toastBulkDeleted(
  noun: Noun,
  {
    deleted,
    total,
    reason,
    restore,
  }: {
    deleted: readonly { id: string; name: string }[]
    total: number
    reason?: string
    /** Restores these, past a refused one, and shows them in the list again. */
    restore: (
      ids: string[]
    ) => Promise<{ succeeded: string[]; failed: { reason: string }[] }>
  }
) {
  let left = deleted.map(({ id }) => id)
  const { title } = bulkResult({ did: "Deleted", todo: "delete" }, noun, {
    done: left.length,
    total,
  })
  toastUndo({
    title,
    description: reason ?? namesSummary(deleted.map(({ name }) => name)),
    type: left.length === total ? "success" : "warning",
    onUndo: async () => {
      const { succeeded, failed } = await restore(left)
      const back = new Set(succeeded)
      left = left.filter((id) => !back.has(id))
      if (left.length === 0) return
      const why = failed[0]?.reason
      if (left.length === deleted.length) throw new Error(why)
      return bulkResult({ did: "Restored", todo: "restore" }, noun, {
        done: deleted.length - left.length,
        total: deleted.length,
        reason: why,
      })
    },
  })
}
