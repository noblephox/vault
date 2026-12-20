import * as React from "react"
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Sparkline } from "@/components/widgets/sparkline"
import {
  compileClientFilter,
  filterRows,
  type FilterFieldSchema,
  type FilterRule,
} from "@/lib/filter-engine"

afterEach(() => {
  cleanup()
})

describe("Perf-1..5 optimizations & loading animation invariants", () => {
  it("Perf-2: Sparkline renders pure Fritsch-Carlson monotone SVG without Recharts", () => {
    const { container, rerender } = render(
      <Sparkline data={[10, 42, 18, 65, 30]} height={24} tone="good" />
    )
    const svg = container.querySelector('svg[data-slot="sparkline"]')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute("viewBox")).toBe("0 0 112 24")
    const path = svg?.querySelector("path")
    expect(path).not.toBeNull()
    expect(path?.getAttribute("d")).toMatch(/^M[\d.,]+C/)
    expect(path?.getAttribute("stroke")).toBe("var(--chart-ok)")
    expect(container.querySelector(".recharts-wrapper")).toBeNull()

    // Single-point fallback draws a centered dot
    rerender(<Sparkline data={[50]} height={24} />)
    expect(container.querySelector('svg[data-slot="sparkline"] circle')).not.toBeNull()

    // Constant series draws a clean horizontal midline
    rerender(<Sparkline data={[42, 42, 42]} height={24} />)
    expect(container.querySelector('svg[data-slot="sparkline"] path')?.getAttribute("d")).toContain(",12.00")
  })

  it("Perf-1: ConfirmDialog mounts idle Spinner paused with animate-none for zero idle GPU spin", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete item?"
        description="This cannot be undone."
        action="Delete"
        onConfirm={() => {}}
      />
    )
    const spinner = document.querySelector('[data-slot="spinner"]')
    expect(spinner).not.toBeNull()
    expect(spinner?.getAttribute("class")).toContain("animate-none")
  })

  it("Perf-3: pre-compiled filterRows & compileClientFilter match identically and stay fast on 2,000 rows", () => {
    type Row = {
      id: number
      status: string
      region: string
      latency: number
      tags: string[]
      name: string
    }
    const statuses = ["ok", "warn", "critical"]
    const regions = ["US-EAST", "EU-WEST", "AP-SOUTH"]
    const rows: Row[] = Array.from({ length: 2000 }, (_, i) => ({
      id: i,
      status: statuses[i % 3],
      region: regions[i % 3],
      latency: (i * 17) % 500,
      tags: i % 2 === 0 ? ["prod", "eu"] : ["batch"],
      name: `service-${i}`,
    }))
    const fields: FilterFieldSchema<Row>[] = [
      { id: "status", label: "Status", kind: "select" },
      { id: "region", label: "Region", kind: "select" },
      { id: "latency", label: "Latency", kind: "number" },
      { id: "tags", label: "Tags", kind: "multiselect" },
      { id: "name", label: "Name", kind: "text" },
    ]
    const rules: FilterRule[] = [
      { id: "r1", field: "status", operator: "any_of", values: ["warn", "critical"] },
      { id: "r2", field: "latency", operator: "between", values: ["100", "350"] },
      { id: "r3", field: "tags", operator: "is", values: ["prod"] },
      { id: "r4", field: "name", operator: "contains", values: ["service-1"] },
    ]

    const t0 = performance.now()
    const filtered = filterRows(rows, rules, fields)
    const pred = compileClientFilter(rules, fields)
    const predRows = rows.filter(pred)
    const elapsed = performance.now() - t0

    expect(predRows.map((r) => r.id)).toEqual(filtered.rows.map((r) => r.id))
    expect(filtered.rows.length).toBeGreaterThan(0)
    expect(filtered.counts.status.warn).toBeGreaterThan(0)
    expect(elapsed).toBeLessThan(200)
  })
})
