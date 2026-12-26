"use client"

import * as React from "react"

import { CutText } from "@/components/kit/cut-text"
import { Button } from "@/components/ui/button"
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"

const ROWS = 2

/** Hides each button that would start a row too many. */
function keepRows(list: HTMLElement) {
  const buttons = [...list.children] as HTMLElement[]
  for (const button of buttons) button.hidden = false
  let row = 0
  let top = -1
  for (const button of buttons) {
    if (button.offsetTop <= top) continue
    if (row === ROWS) button.hidden = true
    else {
      row += 1
      top = button.offsetTop
    }
  }
}

/** Tags to add with one press, as many as two rows hold. */
export function TagSuggestions({
  tags,
  disabled,
  onPick,
}: {
  tags: readonly string[]
  disabled: boolean
  onPick: (tag: string) => void
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const names = tags.join()
  useIsomorphicLayoutEffect(() => {
    const list = ref.current
    if (!list) return
    keepRows(list)
    if (typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => keepRows(list))
    watch.observe(list)
    return () => watch.disconnect()
  }, [names])

  if (tags.length === 0) return null
  return (
    <div
      ref={ref}
      className="relative flex flex-wrap items-center gap-2 pt-0.5"
    >
      {tags.map((tag) => (
        <Button
          key={tag}
          type="button"
          variant="outline"
          disabled={disabled}
          className="max-w-full min-w-0"
          onClick={() => onPick(tag)}
        >
          <CutText className="min-w-0">{`+ ${tag}`}</CutText>
        </Button>
      ))}
    </div>
  )
}
