import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { CappedList } from "@/components/kit/capped-list"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { FormGrid } from "@/components/kit/form-layout"
import { CardGrid, CardStack, SplitRow } from "@/components/kit/layout"
import { Meter, MeterStack } from "@/components/kit/meter"
import { PageHeader, Section } from "@/components/kit/page-header"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ChartCard } from "@/components/widgets/chart-card"
import { KpiCard } from "@/components/widgets/kpi-card"
import { Sparkline } from "@/components/widgets/sparkline"

describe("layouts-1 structural fixes", () => {
  it("FIX-01: PageHeader uses conditional flow rows without phantom row-start-3/4 gaps, and Section supports multi-child content", () => {
    const { container: noActions } = render(
      <PageHeader title="Overview" description="Live fleet health" />
    )
    expect(noActions.querySelector('[data-slot="title-row"]')).toBeNull()
    expect(noActions.innerHTML).not.toContain("row-start-3")
    expect(noActions.innerHTML).not.toContain("row-start-4")

    const { container: multiActions } = render(
      <PageHeader
        title="Item"
        meta={<span>Active</span>}
        actions={
          <>
            <Button variant="outline">Pause</Button>
            <Button>Edit</Button>
          </>
        }
      />
    )
    const actionsSlot = multiActions.querySelector<HTMLElement>(
      '[data-slot="page-actions"]'
    )!
    // Beside the title while the line fits: wrapping decides, not the page's width.
    expect(actionsSlot.parentElement).toHaveClass("flex-wrap")
    expect(actionsSlot.className).not.toContain("/page:")

    const { container: sec } = render(
      <Section title="Signals">
        <div>First block</div>
        <div>Second block</div>
      </Section>
    )
    const section = sec.querySelector("section")!
    expect(section).toHaveClass("grid-cols-[minmax(0,1fr)]")
    expect(section).toHaveClass("content-start")
    expect(section).toHaveClass("gap-2")
    expect(section).not.toHaveClass("grid-rows-[auto_minmax(0,1fr)]")
  })

  it("FIX-06: FormGrid stays single-column without right, and ChartCard/KpiCard preserve data-slot='card' with data-widget", () => {
    const { container: single } = render(
      <FormGrid left={<div>Only left</div>} />
    )
    const singleGrid = single.querySelector<HTMLElement>(
      '[data-slot="form-grid"]'
    )!
    expect(singleGrid.className).toContain("gap-(--card-gap)")
    expect(singleGrid.className).not.toContain("@min-[52rem]/form:grid-cols-2")
    expect(singleGrid.children).toHaveLength(1)

    const { container: dual } = render(
      <FormGrid left={<div>Left</div>} right={<div>Right</div>} />
    )
    const dualGrid = dual.querySelector<HTMLElement>('[data-slot="form-grid"]')!
    expect(dualGrid.className).toContain("@min-[52rem]/form:grid-cols-2")
    expect(dualGrid.children).toHaveLength(2)

    const { container: widgets } = render(
      <>
        <ChartCard title="Throughput">
          <div>Chart body</div>
        </ChartCard>
        <KpiCard label="Active items" value={42} />
      </>
    )
    const chartCard = widgets.querySelector<HTMLElement>(
      '[data-widget="chart-card"]'
    )
    const kpiCard = widgets.querySelector<HTMLElement>(
      '[data-widget="kpi-card"]'
    )
    expect(chartCard).not.toBeNull()
    expect(chartCard!.getAttribute("data-slot")).toBe("card")
    expect(kpiCard).not.toBeNull()
    expect(kpiCard!.getAttribute("data-slot")).toBe("card")
  })

  it("FIX-07: Sparkline applies wrapper height and MeterStack collapses label column when hideLabel is set", () => {
    const { container } = render(
      <>
        <Sparkline data={[10, 20, 15, 25]} height={24} />
        <MeterStack>
          <Meter label="CPU" value={62} max={100} variant="inline" hideLabel />
          <Meter label="MEM" value={48} max={100} variant="inline" hideLabel />
        </MeterStack>
      </>
    )
    const wrap = container.querySelector<HTMLElement>(
      '[data-slot="sparkline-wrap"]'
    )!
    expect(wrap).not.toBeNull()
    expect(wrap.style.height).toBe("24px")

    const stack = container.querySelector<HTMLElement>(
      '[data-slot="meter-stack"]'
    )!
    expect(stack.className).toContain("grid-cols-[minmax(1rem,1fr)_auto]")
    expect(stack.className).toContain(
      "has-[>[data-slot=meter]:not([data-hide-label])]:grid-cols-[auto_minmax(1rem,1fr)_auto]"
    )
    const meters = container.querySelectorAll<HTMLElement>(
      '[data-slot="meter"][data-variant="inline"]'
    )
    expect(meters).toHaveLength(2)
    for (const meter of meters) {
      expect(meter.getAttribute("data-hide-label")).toBe("true")
      expect(meter.querySelector('[role="meter"]')!.className).toContain(
        "group-has-[>[data-slot=meter]:not([data-hide-label])]/meter-stack:col-start-2"
      )
    }
  })

  it("FIX-09: vertical TabsList uses w-auto and empty CappedList returns null", () => {
    const { container: tabsContainer } = render(
      <Tabs defaultValue="a" orientation="vertical">
        <TabsList>
          <TabsTrigger value="a">General</TabsTrigger>
          <TabsTrigger value="b">Security</TabsTrigger>
        </TabsList>
        <TabsContent value="a">General body</TabsContent>
        <TabsContent value="b">Security body</TabsContent>
      </Tabs>
    )
    const list = tabsContainer.querySelector<HTMLElement>(
      '[data-slot="tabs-list"]'
    )!
    expect(list.className).toContain("group-data-vertical/tabs:w-auto")
    expect(list.className).toContain("group-data-vertical/tabs:h-fit")
    expect(list.className).toContain("group-data-vertical/tabs:flex-col")

    const { container: emptyList } = render(
      <CappedList
        items={[]}
        noun="events"
        getKey={(_, i) => i}
        renderItem={() => <span>item</span>}
      />
    )
    expect(emptyList.firstChild).toBeNull()
  })

  it("FIX-13A & FIX-15A: CardGrid defaults to 19rem auto-fill with --card-gap; density='entries' stands 8px apart", () => {
    const { container } = render(
      <>
        <CardGrid>
          <div>Card A</div>
          <div>Card B</div>
        </CardGrid>
        <CardGrid density="entries">
          <div>Entry A</div>
          <div>Entry B</div>
        </CardGrid>
      </>
    )
    const [defaultGrid, entriesGrid] = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="card-grid"]')
    )
    expect(defaultGrid.getAttribute("data-density")).toBe("default")
    expect(defaultGrid.className).toContain("[--card-min:19rem]")
    expect(defaultGrid.className).toContain("auto-fill")
    expect(defaultGrid.className).not.toContain("auto-fit")
    expect(defaultGrid.className).toContain("[--grid-gap:var(--card-gap)]")

    expect(entriesGrid.getAttribute("data-density")).toBe("entries")
    expect(entriesGrid.className).toContain("[--grid-gap:0.5rem]")
  })

  it("FIX-20: SplitRow stretches asymmetric columns with --card-gap, CardStack balances nested section margins, and DefinitionList applies className to its outer wrapper", () => {
    const { container } = render(
      <>
        <SplitRow ratio="2:1">
          <div>Wide</div>
          <div>Narrow</div>
        </SplitRow>
        <SplitRow ratio="3:2">
          <div>Three</div>
          <div>Two</div>
        </SplitRow>
        <CardStack>
          <div>Top</div>
        </CardStack>
        <DefinitionList columns={3} className="custom-dl-wrapper">
          <Definition label="Region">EU-WEST</Definition>
        </DefinitionList>
      </>
    )

    const [split21, split32] = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="split-row"]')
    )
    expect(split21.className).toContain("items-stretch")
    expect(split21.className).toContain("gap-(--card-gap)")
    expect(split21.className).toContain("@min-[56rem]/page:grid-cols-3")
    expect(split21.className).toContain(
      "@min-[56rem]/page:[&>*:first-child]:col-span-2"
    )
    expect(split32.className).toContain("@min-[56rem]/page:grid-cols-5")
    expect(split32.className).toContain(
      "@min-[56rem]/page:[&>*:first-child]:col-span-3"
    )

    const stack = container.querySelector<HTMLElement>(
      '[data-slot="card-stack"]'
    )!
    expect(stack.className).toContain("gap-(--card-gap)")

    const outer = container.querySelector<HTMLElement>(".custom-dl-wrapper")!
    expect(outer).not.toBeNull()
    expect(outer.tagName).toBe("DIV")
    expect(outer.className).toContain("@container")
    const dl = outer.querySelector("dl")!
    expect(dl.className).not.toContain("custom-dl-wrapper")
  })

  it("a value too long for a phone's column breaks after its @, _ or -, a short one never", () => {
    const parts = (value: string) => {
      const { container } = render(
        <Definition label="Value">{value}</Definition>
      )
      return container.querySelector("dd")!.innerHTML.split("<wbr>")
    }
    expect(parts("billing@example.com")).toEqual(["billing@", "example.com"])
    expect(parts("settlement_core_1")).toEqual(["settlement_", "core_", "1"])
    expect(parts("settlement_core1")).toEqual(["settlement_core1"])
  })
})
