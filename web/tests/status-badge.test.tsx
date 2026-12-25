import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  defineStatuses,
  StatusBadge,
  statusOf,
  TONE_CLASS,
  UNKNOWN_STATUS,
} from "@/components/kit/status-badge"
import { ActivityFeed } from "@/components/widgets/activity-feed"
import { Delta } from "@/components/widgets/delta"

describe("StatusBadge", () => {
  it("renders the label and a spinning icon when busy", () => {
    const { container } = render(
      <StatusBadge look={{ tone: "info", label: "running", busy: true }} />
    )
    expect(screen.getByText("running")).toBeTruthy()
    expect(container.querySelector(".animate-spin")).not.toBeNull()
  })

  it("reads the title instead of a bare count", () => {
    render(
      <StatusBadge look={UNKNOWN_STATUS} title="3 unknown">
        3
      </StatusBadge>
    )
    // The visible "3" is hidden from screen readers; the title is read.
    expect(screen.getByText("3").getAttribute("aria-hidden")).toBe("true")
    expect(screen.getByText("3 unknown").className).toContain("sr-only")
  })
})

describe("What is well is quiet", () => {
  const Icon = (props: object) => <svg {...props} />

  it("gives ok the neutral pill and a green icon, and a wash to the rest", () => {
    expect(TONE_CLASS.ok.split(" ").sort()).toEqual(
      [...TONE_CLASS.neutral.split(" "), "[&>svg]:text-ok-icon"].sort()
    )
    for (const tone of ["warn", "danger", "info"] as const)
      expect(TONE_CLASS[tone]).toContain(`bg-${tone}-pill`)
  })

  it("holds on badges, feed icons and deltas alike", () => {
    const { container } = render(
      <>
        <StatusBadge look={{ tone: "ok", label: "Active" }} />
        <ActivityFeed
          label="Events"
          items={[{ key: "a", icon: Icon as never, title: "Done", tone: "ok" }]}
        />
        <Delta value={2} text="+2%" />
      </>
    )
    for (const slot of ["badge", "activity-badge", "delta"]) {
      const pill = container.querySelector(`[data-slot="${slot}"]`)!
      expect(pill.className).toContain("bg-pill")
      expect(pill.className).toContain("[&>svg]:text-ok-icon")
      expect(pill.className).not.toContain("bg-ok-bg")
    }
  })
})

describe("statusOf", () => {
  const RUN = defineStatuses({ complete: { tone: "ok", label: "complete" } })

  it("falls back to unknown for states the map doesn't know", () => {
    expect(statusOf(RUN, "complete").label).toBe("complete")
    expect(statusOf(RUN, "exploded")).toBe(UNKNOWN_STATUS)
    expect(statusOf(RUN, "constructor")).toBe(UNKNOWN_STATUS)
    expect(statusOf(RUN, null)).toBe(UNKNOWN_STATUS)
  })
})
