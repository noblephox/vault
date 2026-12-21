/** Comma-separated tag input helpers shared by the credential and TOTP dialogs. */

const SUGGESTION_LIMIT = 8

/** Every tag in use, most used first (ties alphabetical). */
export function rankTags(tagLists: Iterable<readonly string[]>): string[] {
  const counts = new Map<string, number>()
  for (const tags of tagLists)
    for (const tag of new Set(tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([tag]) => tag)
}

/** Splits the input into tags already chosen and the last segment. */
function splitInput(raw: string) {
  const parts = raw.split(",").map((t) => t.trim())
  const last = parts.pop() ?? ""
  return { chosen: parts.filter(Boolean), last }
}

/** Known tags that extend `last` ("tag9" -> "tag90"), excluding itself. */
function extensionsOf(open: readonly string[], last: string): string[] {
  const needle = last.toLowerCase()
  return open.filter((t) => t !== last && t.toLowerCase().startsWith(needle))
}

/**
 * Up to 8 suggestions from the ranked tags not chosen yet. While a tag is
 * being typed they narrow to it (prefix matches first). A last segment that
 * is already a known tag counts as chosen unless longer tags extend it.
 */
export function suggestTags(
  ranked: readonly string[],
  raw: string,
  limit = SUGGESTION_LIMIT
): string[] {
  const { chosen, last } = splitInput(raw)
  const open = ranked.filter((t) => !chosen.includes(t))
  if (!last) return open.slice(0, limit)
  if (ranked.includes(last)) {
    const longer = extensionsOf(open, last)
    return (longer.length ? longer : open.filter((t) => t !== last)).slice(
      0,
      limit
    )
  }
  const needle = last.toLowerCase()
  const starts = open.filter((t) => t.toLowerCase().startsWith(needle))
  const contains = open.filter(
    (t) => !starts.includes(t) && t.toLowerCase().includes(needle)
  )
  return [...starts, ...contains].slice(0, limit)
}

/**
 * The input after picking a suggestion: it replaces the tag being typed (or
 * the known tag it extends), and is appended after a finished tag.
 */
export function applyTagSuggestion(
  raw: string,
  tag: string,
  known: readonly string[]
): string {
  const { chosen, last } = splitInput(raw)
  const replacesLast =
    !known.includes(last) || (tag !== last && tag.startsWith(last))
  const kept = replacesLast || !last ? chosen : [...chosen, last]
  return [...kept.filter((t) => t !== tag), tag].join(", ")
}
