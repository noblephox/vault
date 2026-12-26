import { render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { TagSuggestions } from "@/app/(vault)/_components/tag-suggestions"

afterEach(() => vi.restoreAllMocks())

it("offers as many tags as two rows hold", () => {
  // Rows of 24 letters.
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(
    function (this: HTMLElement) {
      let used = 0
      let row = 0
      for (const button of this.parentElement!.children) {
        if ((button as HTMLElement).hidden) continue
        const wide = button.textContent!.length
        if (used && used + wide > 24) {
          row += 1
          used = 0
        }
        used += wide
        if (button === this) break
      }
      return row * 40
    }
  )
  const show = (tags: string[]) => (
    <TagSuggestions tags={tags} disabled={false} onPick={() => {}} />
  )
  const { rerender } = render(
    show(["work", "home", "infra", "finance", "a-tag-of-twenty-lett", "it"])
  )
  const names = () => screen.getAllByRole("button").map((b) => b.textContent)
  // The long one has no room; a short one after it does.
  expect(names()).toEqual(["+ work", "+ home", "+ infra", "+ finance", "+ it"])
  rerender(show(["a-tag-of-twenty-lett", "work"]))
  expect(names()).toEqual(["+ a-tag-of-twenty-lett", "+ work"])
})
