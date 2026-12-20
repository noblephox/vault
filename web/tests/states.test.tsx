import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import {
  ErrorState,
  PageSkeleton,
  SkeletonFilters,
  SkeletonTable,
} from "@/components/kit/states"

afterEach(cleanup)

describe("ErrorState", () => {
  it("nothing loaded: the full box says 'Could not load <what>'", () => {
    render(<ErrorState what="items" message="502" onRetry={() => {}} />)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveAttribute("data-slot", "error-state")
    expect(alert).toHaveTextContent("Could not load items")
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible()
  })

  it("data still on screen: a one-line strip says 'Could not refresh <what>'", () => {
    render(<ErrorState what="items" stale message="502" onRetry={() => {}} />)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveAttribute("data-slot", "error-strip")
    // One line, 48px: the reason sits beside the title, not under it.
    expect(alert.className).toContain("min-h-12")
    expect(alert.querySelectorAll("p")).toHaveLength(1)
    expect(alert).toHaveTextContent("Could not refresh items 502")
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible()
  })

  it("a title wins over what", () => {
    render(<ErrorState title="Lost the stream" what="items" stale />)
    expect(screen.getByRole("alert")).toHaveTextContent("Lost the stream")
  })
})

describe("route skeletons", () => {
  it("the title variant draws the title block only (a group's neutral fallback)", () => {
    const { container } = render(<PageSkeleton variant="title" delay={0} />)
    const root = container.querySelector('[data-slot="page-skeleton"]')!
    expect(root).toHaveAttribute("data-variant", "title")
    expect(root.children).toHaveLength(1)
    expect(root.querySelector(".surface")).toBeNull()
  })

  it("phoneList: below sm, calm two-line rows without a fake Sort row or noisy pager boxes", () => {
    const { container } = render(
      <SkeletonTable rows={3} phoneList={{ lines: 3 }} />
    )
    expect(
      container.querySelector('[data-slot="skeleton-phone-sort"]')
    ).toBeNull()
    const phoneRows = container.querySelectorAll(
      '[data-slot="skeleton-phone-row"]'
    )
    expect(phoneRows).toHaveLength(3)
    // Capped at 2 calm lines (20px title + 16px subtitle) so phone skeletons stay low-noise.
    expect(phoneRows[0]!.children).toHaveLength(2)
    expect(phoneRows[0]!.children[0]).toHaveClass("h-5")
    expect(phoneRows[0]!.children[1]).toHaveClass("h-4")
    // The table head and 44px rows are desktop-only.
    const surface = container.querySelector(".surface")!
    expect(surface.firstElementChild).toHaveClass("max-sm:hidden")
    // Footer reserves vertical height cleanly without fake pagination / page-size skeletons.
    const foot = container.querySelector('[data-slot="table-foot"]')!
    expect(foot).not.toBeNull()
    expect(foot.querySelectorAll('[data-slot="skeleton"]')).toHaveLength(0)
  })

  it("without phoneList: the column-built phone list (two lines, no Sort row)", () => {
    // Every table is a phone list below sm, so its skeleton is too.
    const { container } = render(<SkeletonTable rows={2} />)
    expect(
      container.querySelector('[data-slot="skeleton-phone-sort"]')
    ).toBeNull()
    const rows = container.querySelectorAll('[data-slot="skeleton-phone-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].children).toHaveLength(2)
  })

  it("SkeletonFilters draws a single calm filter placeholder regardless of pill count (no fake per-pill/Columns noise)", () => {
    const { container } = render(<PageSkeleton filters={6} rows={2} delay={0} />)
    const bar = container.querySelector('[data-slot="skeleton-filters"]')!
    expect(bar).not.toBeNull()
    expect(bar.className).not.toContain("pr-22")
    expect(
      container.querySelectorAll('[data-slot="skeleton-filter-pill"]')
    ).toHaveLength(1)
  })

  it("SkeletonFilters supports search-only (pills={0})", () => {
    const { container } = render(<SkeletonFilters pills={0} reset={false} />)
    const bar = container.querySelector('[data-slot="skeleton-filters"]')!
    expect(bar.className).not.toContain("pr-22")
    expect(
      container.querySelectorAll('[data-slot="skeleton-filter-pill"]')
    ).toHaveLength(0)
    // Only the search box skeleton is rendered when pills is 0.
    expect(bar.children).toHaveLength(1)
  })
})
