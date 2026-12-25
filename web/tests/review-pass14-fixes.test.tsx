import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

let currentPath = "/reports/squads/10"

vi.mock("next/navigation", () => ({
  usePathname: () => currentPath,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}))

import { AshyBreadcrumb } from "@/components/kit/crumbs"
import { Facts } from "@/components/kit/facts"
import { FILTER_BARE } from "@/components/kit/filter-context"
import { AshyProvider } from "@/components/kit/ashy-context"
import { SearchSelect } from "@/components/kit/search-select"
import { Stat, StatGrid } from "@/components/kit/stat"

const navGroups = [
  {
    label: "Monitors",
    items: [
      { href: "/reports", label: "Reports" },
      { href: "/squads", label: "Squads" },
    ],
  },
]

describe("Pass #14 kit bug fixes (GEN-90..GEN-93)", () => {
  it("GEN-90: AshyBreadcrumb hidden wins over labels and supports path-scoped entries", () => {
    currentPath = "/reports/squads/10"
    const { rerender } = render(
      <AshyProvider now="2026-12-07T12:00:00Z">
        <AshyBreadcrumb
          groups={navGroups}
          home="/"
          labels={{ squads: "Squads", "10": "Ozon Tier-1" }}
          hidden={["/reports/squads"]}
        />
      </AshyProvider>
    )
    expect(screen.getByText("Reports")).toBeInTheDocument()
    expect(screen.getByText("Ozon Tier-1")).toBeInTheDocument()
    expect(screen.queryByText("Squads")).toBeNull()

    // Top-level /squads/10 is NOT hidden by "/reports/squads"
    currentPath = "/squads/10"
    rerender(
      <AshyProvider now="2026-12-07T12:00:00Z">
        <AshyBreadcrumb
          groups={navGroups}
          home="/"
          labels={{ squads: "Squads", "10": "Ozon Tier-1" }}
          hidden={["/reports/squads"]}
        />
      </AshyProvider>
    )
    expect(screen.getByText("Squads")).toBeInTheDocument()
    expect(screen.getByText("Ozon Tier-1")).toBeInTheDocument()
  })

  it("GEN-91: Facts and StatGrid use @container queries and Facts locks <dt> to one truncated line", () => {
    const { container } = render(
      <div>
        <Facts
          items={[
            { label: "Active series", value: 42 },
            { label: "Mesh requests", value: 120 },
            { label: "Collector lag", value: "3s" },
            { label: "Open alerts", value: 2 },
          ]}
        />
        <StatGrid>
          <Stat label="Critical" value={3} />
          <Stat label="Warning" value={5} />
        </StatGrid>
      </div>
    )

    const facts = container.querySelector('[data-slot="facts"]')
    const factsList = container.querySelector('[data-slot="facts-list"]')
    expect(facts?.className).toContain("@container/facts")
    expect(factsList?.parentElement).toBe(facts)
    expect(factsList?.className).toContain("@[48rem]/facts:grid-flow-col")
    expect(factsList?.className).not.toContain("lg:grid-flow-col")

    const dt = screen.getByText("Active series")
    expect(dt.className).toContain("truncate")
    expect(dt.className).toContain("h-4")
    expect(dt.className).toContain("kicker")
    // Readable in full: no tooltip repeating it (tests/cut-text.test.tsx).
    expect(dt).not.toHaveAttribute("title")

    const statGrid = container.querySelector('[data-slot="stat-grid"]')
    const statGridList = container.querySelector('[data-slot="stat-grid-list"]')
    expect(statGrid?.className).toContain("@container/stats")
    expect(statGridList?.parentElement).toBe(statGrid)
    expect(statGridList?.className).toContain("@[48rem]/stats:grid-flow-col")
    expect(statGridList?.className).not.toContain("sm:grid-flow-col")
  })

  it("Facts sets numbers in fixed-width digits, and words in their own", () => {
    render(
      <Facts
        items={[
          { label: "Region", value: "AP-SOUTH" },
          { label: "Tier", value: "tier-3" },
          { label: "Latency", value: "270 ms" },
          { label: "Invoice", value: "$1,240.50" },
        ]}
      />
    )
    for (const word of ["AP-SOUTH", "tier-3"])
      expect(screen.getByText(word).className).not.toContain("tabular-nums")
    for (const figure of ["270 ms", "$1,240.50"])
      expect(screen.getByText(figure).className).toContain("tabular-nums")
  })

  it("GEN-92: FILTER_BARE resets vertical padding with py-0", () => {
    expect(FILTER_BARE.split(/\s+/)).toContain("py-0")
    // A Button's own 40px on touch is higher than the pill's inside.
    expect(FILTER_BARE.split(/\s+/)).toContain("pointer-coarse:min-h-0")
  })

  it("GEN-93: SearchSelect lets Escape bubble when closed and suppresses title while open", () => {
    const onParentKeyDown = vi.fn()
    render(
      <div onKeyDown={onParentKeyDown}>
        <SearchSelect
          options={[
            { value: "1", label: "Ozon Tier-1", detail: "12 series" },
            { value: "2", label: "EU Core", detail: "8 series" },
          ]}
          value="1"
          onChange={vi.fn()}
          placeholder="Pick squad"
        />
      </div>
    )

    const input = screen.getByRole("combobox")
    expect(input).toHaveAttribute("title", "Ozon Tier-1 (12 series)")

    // When closed, Escape propagates to enclosing overlay (Sheet/Dialog)
    input.focus()
    fireEvent.keyDown(input, { key: "Escape" })
    expect(onParentKeyDown).toHaveBeenCalledTimes(1)
    expect(onParentKeyDown.mock.calls[0][0].key).toBe("Escape")

    // When opened, title is suppressed so native tooltip cannot overlap popup
    fireEvent.click(screen.getByRole("button", { name: "Show options" }))
    expect(input).toHaveAttribute("aria-expanded", "true")
    expect(input).not.toHaveAttribute("title")
  })
})
