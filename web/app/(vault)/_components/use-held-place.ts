"use client"

import * as React from "react"

/** Longer than a dialog takes to close. */
const WAIT_MS = 2000

const cards = () => [
  ...document.querySelectorAll<HTMLElement>("[data-slot=card][data-entry]"),
]

/**
 * After a delete the focused card is gone, and the focus with it. The keyboard
 * goes on at the card that took its place, or at "New ..." when none is left.
 * Call `hold` before the delete, and what it returns after it. A focus that is
 * not lost is left alone. `neighbour` is for the dialogs the delete was made in,
 * which give the focus back themselves; without a delete it is null.
 */
export function useHeldPlace() {
  const frame = React.useRef(0)
  const held = React.useRef<{ at: number; until: number } | null>(null)
  React.useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const neighbour = React.useCallback((): HTMLElement | null => {
    if (!held.current || performance.now() > held.current.until) return null
    const left = cards()
    const at = Math.min(Math.max(held.current.at, 0), left.length - 1)
    return (
      left[at]?.querySelector<HTMLElement>("[aria-haspopup=menu]") ??
      document.querySelector<HTMLElement>("[data-slot=page-actions] button")
    )
  }, [])

  const hold = React.useCallback(
    (id: string) => {
      const at = cards().findIndex((card) => card.dataset.entry === id)
      return () => {
        held.current = { at, until: performance.now() + WAIT_MS }
        const look = () => {
          const { activeElement, body } = document
          if (!activeElement || activeElement === body)
            neighbour()?.focus({ preventScroll: true })
          // A dialog that is still closing holds it.
          else if (neighbour()) frame.current = requestAnimationFrame(look)
        }
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(look)
      }
    },
    [neighbour]
  )
  return { hold, neighbour }
}
