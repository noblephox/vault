import * as React from "react"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { ChangeList } from "@/components/kit/change-list"
import { DataTable, type Columns } from "@/components/kit/data-table"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { FilterSheetContext } from "@/components/kit/filter-bar"
import { MainAside } from "@/components/kit/layout"
import { OptionRow } from "@/components/kit/option-list"
import {
  QueryFilters,
  type QueryFilterField,
} from "@/components/kit/query-filters"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { KpiCard } from "@/components/widgets/kpi-card"
import { RankedList } from "@/components/widgets/ranked-list"
import type { FilterRule } from "@/lib/filter-engine"

afterEach(() => {
  cleanup()
})

type SampleRow = { id: string; name: string; status: "ok" | "critical" }

const SAMPLE_FIELDS: QueryFilterField<SampleRow>[] = [
  {
    id: "status",
    label: "Status",
    kind: "select",
    options: [
      { value: "ok", label: "Normal" },
      { value: "critical", label: "Critical" },
    ],
  },
  {
    id: "name",
    label: "Name",
    kind: "text",
  },
]

function QueryHarness({
  initial = [],
  inSheet = false,
}: {
  initial?: FilterRule[]
  inSheet?: boolean
}) {
  const [rules, setRules] = React.useState<FilterRule[]>(initial)
  const tree = (
    <QueryFilters
      fields={SAMPLE_FIELDS}
      rules={rules}
      onChange={setRules}
    />
  )
  return inSheet ? (
    <FilterSheetContext value={true}>{tree}</FilterSheetContext>
  ) : (
    tree
  )
}

describe("auto-1-8 deferred decisions & live QA invariants", () => {
  it("ADEF-01A: auto-prunes a brand-new draft chip on dismiss and shows Reset whenever rules exist", () => {
    render(<QueryHarness />)
    fireEvent.click(
      document.querySelector<HTMLElement>('[data-slot="filters-add"]')!
    )
    fireEvent.click(screen.getByRole("option", { name: "Status" }))
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull()
    expect(
      screen.getByRole("button", { name: "Reset filters" })
    ).toBeInTheDocument()

    // Dismiss the operator popover without choosing an operator -> draft auto-pruned
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    })
    expect(document.querySelector('[data-slot="filter-chip"]')).toBeNull()
  })

  it("ADEF-02A: renders direct 1-click X remove on incomplete chips and kebab actions on active chips", () => {
    const { rerender } = render(
      <QueryFilters
        fields={SAMPLE_FIELDS}
        rules={[{ id: "r1", field: "status", operator: "is", values: [] }]}
        onChange={() => {}}
      />
    )
    expect(
      screen.getByRole("button", { name: "Remove Status filter" })
    ).toBeInTheDocument()
    expect(
      document.querySelector('[data-slot="filter-actions"]')
    ).toBeNull()

    rerender(
      <QueryFilters
        fields={SAMPLE_FIELDS}
        rules={[
          { id: "r1", field: "status", operator: "is", values: ["ok"] },
        ]}
        onChange={() => {}}
      />
    )
    expect(
      document.querySelector('[data-slot="filter-actions"]')
    ).not.toBeNull()
    expect(
      document.querySelector('[data-slot="filter-remove"]')
    ).toBeNull()
  })

  it("ADEF-03A: stacks FilterChip into a 2-row joined chip inside mobile FilterSheetContext when operator takes a value", () => {
    render(
      <QueryHarness
        inSheet
        initial={[
          { id: "r1", field: "status", operator: "is", values: ["ok"] },
          { id: "r2", field: "name", operator: "empty", values: [] },
        ]}
      />
    )
    const chips = document.querySelectorAll('[data-slot="filter-chip"]')
    expect(chips[0]).toHaveAttribute("data-stacked", "true")
    expect(chips[1]).not.toHaveAttribute("data-stacked")
  })

  it("ADEF-04A & ADEF-11A: OptionRow is as round as a button, with a 0ms instant highlight without transition classes", () => {
    render(
      <ul role="listbox">
        <OptionRow
          mark="tick"
          selected={false}
          reserveTick={false}
          label="Critical"
          hint={25}
          onSelect={() => {}}
        />
      </ul>
    )
    const opt = screen.getByRole("option")
    expect(opt.className).toContain("rounded-md")
    expect(opt.className).not.toContain("duration-150")
  })

  it("ADEF-06A & ADEF-07A: bordered controls carry shadow-control, Alert default uses surface ring/shadow, and icon-sm uses size-3.5", () => {
    const { container } = render(
      <>
        <Input aria-label="Probe" />
        <Alert>
          <AlertTitle>Notice</AlertTitle>
          <AlertDescription>Details</AlertDescription>
        </Alert>
        <Button size="icon-sm" aria-label="Small icon" />
      </>
    )
    const input = screen.getByLabelText("Probe")
    expect(input.className).toContain("shadow-control")
    const alert = container.querySelector('[data-slot="alert"]')!
    expect(alert.className).toContain("ring-1")
    expect(alert.className).toContain("shadow-surface")
    const btn = screen.getByRole("button", { name: "Small icon" })
    expect(btn.className).toContain("size-3.5")
  })

  it("ADEF-09A: DataTable showTotal reuses selectionNoun when summary is omitted", () => {
    const cols: Columns<SampleRow> = [
      { accessorKey: "name", header: "Name" },
    ]
    render(
      <DataTable<SampleRow>
        label="Rules"
        columns={cols}
        data={[{ id: "1", name: "alpha", status: "ok" }]}
        getRowId={(r) => r.id}
        selectionNoun={{ one: "rule", other: "rules" }}
        empty="None"
      />
    )
    const summary = document.querySelector('[data-slot="table-summary"]')
    expect(summary?.textContent).toBe("1 rule")
  })

  it("ADEF-13A, ADEF-14A & ADEF-16A: sticky MainAside scrolls without a fade, RankedList rows carry hover:bg-table-hover, and KpiCard supports semantic tone", () => {
    const { container } = render(
      <>
        <MainAside sticky aside={<div>Aside</div>}>
          <div>Main</div>
        </MainAside>
        <RankedList
          label="Check"
          columns={["Fired"]}
          rows={[{ key: "a", name: "Latency", share: 1, values: ["12"] }]}
        />
        <KpiCard label="Avg health" value="82.4%" tone="danger" />
      </>
    )
    const aside = container.querySelector("aside")!
    expect(aside.className).toContain("overflow-y-auto")
    expect(aside.className).not.toContain("scroll-fade")

    const rankedRows = container.querySelectorAll(
      '[data-slot="ranked-list"] [role="row"]'
    )
    expect(rankedRows[1]?.className).toContain("hover:bg-table-hover")

    const kpiValue = screen.getByText("82.4%")
    expect(kpiValue.className).toContain("text-danger-label")
  })

  it("Auto-6 & Auto-7 live catches: DefinitionList, Definition, and ChangeList stamp canonical data-slot attributes", () => {
    const { container } = render(
      <>
        <DefinitionList columns={2}>
          <Definition label="Parent">Root policy</Definition>
        </DefinitionList>
        <ChangeList
          changes={[{ label: "Mode", from: "off", to: "on" }]}
        />
      </>
    )
    expect(
      container.querySelector('[data-slot="definition-list"]')
    ).not.toBeNull()
    expect(container.querySelector('[data-slot="definition"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="change-list"]')).not.toBeNull()
  })
})
