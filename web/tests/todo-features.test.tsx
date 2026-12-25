import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const mockNotFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND")
})
vi.mock("next/navigation", () => ({
  notFound: () => mockNotFound(),
}))

import { FolderIcon } from "lucide-react"

import { DataTable, type Columns } from "@/components/kit/data-table"
import { DateField } from "@/components/kit/date-field"
import { DateRangeField } from "@/components/kit/date-range-field"
import { defineEntities } from "@/components/kit/entity-chip"
import { FilterBar, FilterField, FilterToggle } from "@/components/kit/filter-bar"
import { KeyValueGrid } from "@/components/kit/key-value-grid"
import { VIEWPORT_FLOORS } from "@/components/kit/layout"
import { LinkButton } from "@/components/kit/link-button"
import { ListTable } from "@/components/kit/list-table"
import { Meter, MeterStack } from "@/components/kit/meter"
import { MultiSelect } from "@/components/kit/multi-select"
import { NumberField } from "@/components/kit/number-field"
import { Section } from "@/components/kit/page-header"
import { Pager } from "@/components/kit/pager"
import { SearchInput } from "@/components/kit/search-input"
import { SIDEBAR_AUTO_COLLAPSE_BELOW } from "@/components/kit/sidebar-auto-collapse"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useLive } from "@/hooks/use-live"
import { usePoll } from "@/hooks/use-poll"
import { ApiError } from "@/lib/api"
import { dayRange } from "@/lib/format"
import { orNotFound } from "@/lib/server-api"

afterEach(() => {
  cleanup()
  mockNotFound.mockClear()
})

describe("orNotFound (lib/server-api)", () => {
  it("returns resolved value on success", async () => {
    await expect(orNotFound(Promise.resolve({ ok: true }))).resolves.toEqual({
      ok: true,
    })
  })

  it("calls notFound() on ApiError 404 and rethrows other errors", async () => {
    await expect(
      orNotFound(Promise.reject(new ApiError(404, "Missing")))
    ).rejects.toThrow("NEXT_NOT_FOUND")
    expect(mockNotFound).toHaveBeenCalledTimes(1)

    await expect(
      orNotFound(Promise.reject(new ApiError(500, "Boom")))
    ).rejects.toThrow("Boom")
    expect(mockNotFound).toHaveBeenCalledTimes(1)
  })
})

describe("usePoll & useLive keepPreviousData", () => {
  it("keeps previous data mounted while fetching a new key", async () => {
    let resolveSecond!: (value: string) => void
    const fetcher = vi
      .fn<(signal: AbortSignal) => Promise<string>>()
      .mockResolvedValueOnce("page-1")
      .mockImplementationOnce(
        () =>
          new Promise<string>((resolve) => {
            resolveSecond = resolve
          })
      )

    const { result, rerender } = renderHook(
      ({ k }) => usePoll(fetcher, { key: k, keepPreviousData: true }),
      { initialProps: { k: "a" } }
    )
    await waitFor(() => expect(result.current.data).toBe("page-1"))

    expect(result.current.loading).toBe(false)

    rerender({ k: "b" })
    // Previous data stays mounted while "b" is in flight, and says so at once.
    expect(result.current.data).toBe("page-1")
    expect(result.current.initial).toBe(false)
    expect(result.current.loading).toBe(true)

    act(() => resolveSecond("page-2"))
    await waitFor(() => expect(result.current.data).toBe("page-2"))
    expect(result.current.loading).toBe(false)
  })

  it("useLive with keepPreviousData keeps SSR seed while first filter change loads", async () => {
    let resolveNext!: (value: string) => void
    const fetcher = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveNext = resolve
        })
    )

    const { result, rerender } = renderHook(
      ({ k }) =>
        useLive(fetcher, {
          key: k,
          initial: "ssr-seed",
          initialKey: "all",
          initialAt: Date.now(),
          every: 30_000,
          keepPreviousData: true,
        }),
      { initialProps: { k: "all" } }
    )
    expect(result.current.data).toBe("ssr-seed")

    rerender({ k: "failed" })
    expect(result.current.data).toBe("ssr-seed")

    act(() => resolveNext("failed-rows"))
    await waitFor(() => expect(result.current.data).toBe("failed-rows"))
  })

  it("useLive with keepPreviousData does not leak a mismatched SSR initialKey on mount", () => {
    const fetcher = vi.fn(() => new Promise<string>(() => {}))
    const { result } = renderHook(() =>
      useLive(fetcher, {
        key: "failed",
        initial: "all-rows-seed",
        initialKey: "all",
        initialAt: Date.now(),
        every: 30_000,
        keepPreviousData: true,
      })
    )
    expect(result.current.data).toBeUndefined()
    expect(result.current.seeded).toBe(false)
  })
})

describe("Meter variant='inline' & MeterStack", () => {
  it("renders compact single-line accessible meters inside MeterStack without clamping overflow text", () => {
    const { container } = render(
      <MeterStack>
        <Meter variant="inline" label="CPU" value={64} max={100} warnAt={0.85} />
        <Meter variant="inline" label="Memory" value={120} max={100} warnAt={0.85} />
      </MeterStack>
    )
    expect(
      container.querySelector('[data-slot="meter-stack"]')
    ).toHaveClass("gap-1")
    const meters = screen.getAllByRole("meter")
    expect(meters).toHaveLength(2)
    expect(meters[0]).toHaveAttribute("aria-valuenow", "64")
    expect(screen.getByText("64%")).toBeInTheDocument()
    expect(screen.getByText("120%")).toHaveClass("text-warn-label")
    expect(screen.getByText("Memory")).not.toHaveClass("w-8")
  })

  it("turns amber only from warnAt: a full meter without it stays neutral", () => {
    render(
      <>
        <Meter label="Sample rate" value={100} max={100} />
        <Meter label="CPU" value={100} max={100} warnAt={0.85} />
      </>
    )
    const [rate, cpu] = screen.getAllByRole("meter")
    expect(rate.firstElementChild).toHaveClass("bg-chart-value")
    expect(cpu.firstElementChild).toHaveClass("bg-chart-warn")
    const [rateValue, cpuValue] = screen.getAllByText("100%")
    expect(rateValue).not.toHaveClass("text-warn-label")
    expect(cpuValue).toHaveClass("text-warn-label")
  })
})

describe("DateField clearable & DateRangeField", () => {
  it("formats smart ranges compactly and normalizes inverted ranges", () => {
    expect(dayRange("2026-11-10", "2026-11-18")).toBe("10–18 Nov 2026")
    expect(dayRange("2026-11-18", "2026-11-10")).toBe("10–18 Nov 2026")
    expect(dayRange("2026-10-28", "2026-11-04")).toBe(
      "28 Oct – 04 Nov 2026"
    )
    expect(dayRange("2026-12-28", "2027-01-04")).toBe(
      "28 Dec 2026 – 04 Jan 2027"
    )
    expect(dayRange("2026-12-04", "2026-12-05")).toBe(
      "04–05 Dec 2026"
    )
  })

  it("DateField clearable clears value via sibling 24px button and returns focus to trigger", () => {
    const onChange = vi.fn()
    render(
      <DateField
        aria-label="Due"
        value="2026-11-18"
        today="2026-11-18"
        clearable
        onChange={onChange}
      />
    )
    const trigger = screen.getByRole("button", { name: "Due: 18 Nov 2026" })
    const clearBtn = screen.getByRole("button", { name: "Clear Due" })
    expect(clearBtn.parentElement?.tagName).toBe("DIV")
    expect(clearBtn).toHaveClass("size-6")
    fireEvent.click(clearBtn)
    expect(onChange).toHaveBeenCalledWith("")
    expect(document.activeElement).toBe(trigger)
  })

  it("DateRangeField uses a single calendar with Apply draft flow, direction, and minDays/maxDays limits", async () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <DateRangeField
        aria-label="Window"
        value={{ from: "2026-11-10", to: "2026-11-18" }}
        today="2026-11-18"
        onChange={onChange}
      />
    )
    const trigger = screen.getByRole("button", {
      name: "Window: 10–18 Nov 2026",
    })
    expect(trigger).toBeInTheDocument()

    // A ready-made range has nothing to confirm: it applies and closes.
    fireEvent.click(trigger)
    const presetBtn = await waitFor(
      () => screen.getByRole("button", { name: "Last 7d" }),
      { timeout: 4000 }
    )
    expect(
      document.querySelectorAll('[data-slot="calendar-header"]')
    ).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull()
    fireEvent.click(presetBtn)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({
      from: "2026-11-12",
      to: "2026-11-18",
    })
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="unified-calendar"]')
      ).toBeNull()
    )

    // Single-day committed range with minDays=3 & maxDays=7 disables invalid end dates while picking.
    onChange.mockClear()
    rerender(
      <DateRangeField
        aria-label="Window"
        value={{ from: "2026-11-18", to: "2026-11-18" }}
        today="2026-11-18"
        direction="future"
        minDays={3}
        maxDays={7}
        onChange={onChange}
      />
    )
    fireEvent.click(
      screen.getByRole("button", { name: "Window: 18 Nov 2026" })
    )
    const day18 = await waitFor(
      () => {
        const el = document.querySelector<HTMLButtonElement>(
          'button[data-day="2026-11-18"]'
        )
        expect(el).not.toBeNull()
        return el!
      },
      { timeout: 4000 }
    )
    // Past day disabled by direction="future"; Today preset disabled by minDays=3.
    expect(
      document.querySelector('button[data-day="2026-11-17"]')
    ).toBeDisabled()
    expect(screen.getByRole("button", { name: "Today" })).toBeDisabled()

    day18.focus()
    fireEvent.click(day18)
    // GEN-102: Start day stays enabled & focused when minDays >= 2; only invalid end dates disable.
    expect(day18).not.toBeDisabled()
    expect(document.activeElement).toBe(day18)
    // While picking end: day19 (2 days < minDays 3) and day26 (9 days > maxDays 7) are disabled.
    expect(
      document.querySelector('button[data-day="2026-11-19"]')
    ).toBeDisabled()
    expect(
      document.querySelector('button[data-day="2026-11-26"]')
    ).toBeDisabled()
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled()

    // Re-clicking the start day while picking end keeps the start staged without finalizing a 1-day range.
    fireEvent.click(day18)
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()

    // GEN-98: Mobile preset rail uses a compact horizontal wrapping strip.
    const presetsStrip = document.querySelector('[data-slot="calendar-presets"]')
    expect(presetsStrip).toHaveClass("grid", "grid-cols-3")

    const day20 = document.querySelector<HTMLButtonElement>(
      'button[data-day="2026-11-20"]'
    )!
    expect(day20).not.toBeDisabled()
    fireEvent.click(day20)
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    expect(onChange).toHaveBeenCalledWith({
      from: "2026-11-18",
      to: "2026-11-20",
    })
  })

  it("Pass #15 (GEN-96, GEN-103, GEN-109): default clearable, data-slot when non-clearable, and active FilterField aria-label", () => {
    const onDateChange = vi.fn()
    const onRangeChange = vi.fn()
    const { container } = render(
      <div>
        <DateField
          aria-label="Standalone date"
          value="2026-11-18"
          today="2026-11-18"
          onChange={onDateChange}
        />
        <DateRangeField
          aria-label="Standalone range"
          value={{ from: "2026-11-10", to: "2026-11-18" }}
          today="2026-11-18"
          onChange={onRangeChange}
        />
        <DateField
          aria-label="Required date"
          value="2026-11-18"
          today="2026-11-18"
          clearable={false}
        />
        <DateRangeField
          aria-label="Required range"
          value={{ from: "2026-11-10", to: "2026-11-18" }}
          today="2026-11-18"
          clearable={false}
        />
        <FilterField
          id="ff-date"
          label="Due"
          active
          onClear={() => {}}
        >
          <DateField
            id="ff-date"
            labelledBy="ff-date-label"
            value="2026-11-18"
            today="2026-11-18"
          />
        </FilterField>
        <FilterField
          id="ff-range"
          label="Date"
          active
          onClear={() => {}}
        >
          <DateRangeField
            id="ff-range"
            labelledBy="ff-range-label"
            value={{ from: "2026-11-10", to: "2026-11-18" }}
            today="2026-11-18"
          />
        </FilterField>
        <FilterField id="ff-range-empty" label="Updated" active={false}>
          <DateRangeField
            id="ff-range-empty"
            labelledBy="ff-range-empty-label"
            value={{ from: "", to: "" }}
            today="2026-11-18"
          />
        </FilterField>
      </div>
    )

    // GEN-96: Standalone DateField and DateRangeField are clearable by default.
    fireEvent.click(screen.getByRole("button", { name: "Clear Standalone date" }))
    expect(onDateChange).toHaveBeenCalledWith("")
    fireEvent.click(
      screen.getByRole("button", { name: "Clear Standalone range" })
    )
    expect(onRangeChange).toHaveBeenCalledWith({ from: "", to: "" })

    // Explicit clearable={false} omits inline clear button while still emitting data-slot (GEN-109).
    expect(
      screen.queryByRole("button", { name: "Clear Required date" })
    ).toBeNull()
    expect(
      screen.queryByRole("button", { name: "Clear Required range" })
    ).toBeNull()
    const requiredDateTrigger = screen.getByRole("button", {
      name: "Required date: 18 Nov 2026",
    })
    expect(requiredDateTrigger).toHaveAttribute("data-slot", "date-field")
    const requiredRangeTrigger = screen.getByRole("button", {
      name: "Required range: 10–18 Nov 2026",
    })
    expect(requiredRangeTrigger).toHaveAttribute("data-slot", "date-range-field")
    expect(container.querySelectorAll('[data-slot="date-field"]')).toHaveLength(2)
    expect(
      container.querySelectorAll('[data-slot="date-range-field"]')
    ).toHaveLength(2)

    // GEN-103: Active FilterField date controls announce both filter label and picked value.
    const ffDateBtn = document.getElementById("ff-date")!
    expect(ffDateBtn).toHaveAttribute("aria-label", "Due: 18 Nov 2026")
    expect(ffDateBtn).not.toHaveAttribute("aria-labelledby")
    const ffRangeBtn = document.getElementById("ff-range")!
    expect(ffRangeBtn).toHaveAttribute("aria-label", "Date: 10–18 Nov 2026")
    expect(ffRangeBtn).not.toHaveAttribute("aria-labelledby")

    // Inactive FilterField keeps aria-labelledby pointing at the filter label.
    const ffEmptyBtn = document.getElementById("ff-range-empty")!
    expect(ffEmptyBtn).toHaveAttribute("aria-labelledby", "ff-range-empty-label")
    expect(ffEmptyBtn).not.toHaveAttribute("aria-label")
  })
})

describe("REVIEW.md Pass #10 structural fixes", () => {
  it("Tabs root and TabsContent carry min-w-0, Switch has align-middle, NumberField uses compact width, Section locks header row", () => {
    const { container } = render(
      <div>
        <Tabs defaultValue="a">
          <TabsList>
            <TabsTrigger value="a">Tab A</TabsTrigger>
          </TabsList>
          <TabsContent value="a">Content</TabsContent>
        </Tabs>
        <Switch aria-label="Toggle" />
        <NumberField aria-label="Days" defaultValue={30} />
        <Section title="Activity">
          <div>Body</div>
        </Section>
      </div>
    )
    expect(container.querySelector('[data-slot="tabs"]')).toHaveClass("min-w-0")
    expect(container.querySelector('[data-slot="tabs-content"]')).toHaveClass(
      "min-w-0"
    )
    expect(container.querySelector('[data-slot="switch"]')).toHaveClass(
      "align-middle"
    )
    expect(container.querySelector('[data-slot="number-field"]')).toHaveClass(
      "w-(--number-field-w)"
    )
    const section = container.querySelector("section")
    expect(section).toHaveClass("grid-cols-[minmax(0,1fr)]")
    expect(section).toHaveClass("content-start")
    expect(section).toHaveClass("gap-2")
    expect(section).not.toHaveClass("grid-rows-[auto_minmax(0,1fr)]")
  })

  it("ListTable keeps <th> headers whitespace-nowrap even when column sets wrap='clamp-2'", () => {
    render(
      <ListTable
        label="Services"
        columns={[
          {
            id: "name",
            header: "Service name",
            wrap: "clamp-2",
            cell: (r: { id: string; name: string }) => r.name,
          },
        ]}
        rows={[{ id: "1", name: "alpha" }]}
        getRowId={(r) => r.id}
        empty="none"
      />
    )
    const th = screen.getByRole("columnheader", { name: "Service name" })
    expect(th).toHaveClass("whitespace-nowrap")
    expect(th).not.toHaveClass("whitespace-normal")
  })

  it("TODO #2/#3: exports viewport floors, earlier sidebar collapse (1280px), KeyValueGrid wrap safety, and DialogContent size presets", () => {
    expect(VIEWPORT_FLOORS).toEqual({
      mobile: 375,
      desktop: 1024,
      ultrawide: [1920, 2560, 3440],
    })
    expect(SIDEBAR_AUTO_COLLAPSE_BELOW).toBe(1280)

    const { container } = render(
      <>
        <KeyValueGrid
          values={{
            signature:
              "t=1796561200,v1=4f9a8e7d6c5b4a3210fedcba9876543210fedcba9876543210",
          }}
        />
        <Dialog open>
          <DialogContent size="lg">
            <DialogTitle>Inspection</DialogTitle>
            <div>Details</div>
          </DialogContent>
        </Dialog>
      </>
    )
    const dl = container.querySelector("dl")
    expect(dl).toHaveClass(
      "grid-cols-[fit-content(min(14rem,42%))_minmax(0,1fr)]"
    )
    const valSpan = container.querySelector("dd span")
    expect(valSpan).toHaveClass("[overflow-wrap:anywhere]")

    const popup = document.querySelector('[data-slot="dialog-content"]')
    expect(popup).toHaveAttribute("data-size", "lg")
    expect(popup).toHaveClass("sm:max-w-[min(42rem,calc(100%-2rem))]")
  })

  it("REVIEW.md Pass #12 (GEN-83 & GEN-86): LinkButton h-8 default, SearchInput optional id/aria-label, defineEntities zero-arg href, NumberField step='any'", () => {
    const entities = defineEntities({
      overview: { icon: FolderIcon, href: () => "/demo" },
      item: {
        icon: FolderIcon,
        href: (p: { id: string }) => `/demo/items/${p.id}`,
      },
    })
    expect(entities.hrefFor({ kind: "overview" })).toBe("/demo")
    expect(entities.hrefFor({ kind: "item", id: "abc" })).toBe("/demo/items/abc")

    const { container } = render(
      <form>
        <LinkButton href="/demo">Open</LinkButton>
        <SearchInput
          value=""
          onChange={() => {}}
          aria-label="Filter items"
          placeholder="Filter"
        />
        <entities.Chip to={{ kind: "overview" }}>Overview</entities.Chip>
        <NumberField
          aria-label="Batch size"
          name="batch"
          min={10}
          max={1000}
          step={50}
          value={500}
        />
      </form>
    )

    expect(screen.getByRole("link", { name: "Open" })).toHaveClass("h-8")
    const search = screen.getByRole("searchbox", { name: "Filter items" })
    expect(search.id).not.toBe("")
    expect(screen.getByRole("link", { name: "Overview" })).toHaveAttribute(
      "href",
      "/demo"
    )

    const hiddenNumber = container.querySelector<HTMLInputElement>(
      'input[type="number"]'
    )!
    expect(hiddenNumber.step).toBe("any")
    expect(hiddenNumber.checkValidity()).toBe(true)
  })

  it("TODO #1/#2 & REVIEW Pass #13: Pager jump popover, FilterBar pills with their own clear + checkbox FilterToggle, content-sized date triggers, MultiSelect title, NumberField auto-width", () => {
    const onPageChange = vi.fn()
    const onClearTags = vi.fn()
    const onResetAll = vi.fn()
    const onToggleErrors = vi.fn()

    const { container } = render(
      <div>
        <Pager
          total={64}
          offset={0}
          count={8}
          page={1}
          pageSize={8}
          totalPages={8}
          hasPrev={false}
          hasNext
          onPrev={() => {}}
          onNext={() => {}}
          onPageChange={onPageChange}
        />
        <FilterBar active={2} onClear={onResetAll}>
          <FilterField
            id="ms-test"
            label="Tags"
            active
            onClear={onClearTags}
          >
            <MultiSelect
              id="ms-test"
              labelledBy="ms-test-label"
              value={["prod", "eu-west"]}
              onChange={() => {}}
              options={[
                { value: "prod", label: "prod" },
                { value: "eu-west", label: "eu-west" },
              ]}
            />
          </FilterField>
          <FilterToggle
            checked={false}
            onCheckedChange={onToggleErrors}
          >
            Has errors
          </FilterToggle>
        </FilterBar>
        <DateField aria-label="Due" value="2026-11-18" today="2026-11-18" />
        <DateRangeField
          aria-label="Window"
          value={{ from: "2026-11-10", to: "2026-11-18" }}
          today="2026-11-18"
        />
        <NumberField
          aria-label="Rows limit"
          min={10}
          max={10000}
          unit="rows"
          value={10000}
        />
      </div>
    )

    // 1. Pager jump-to-page popover submits clamped page number.
    const jumpTrigger = container.querySelector<HTMLButtonElement>("[data-pager-jump]")!
    expect(jumpTrigger).not.toBeNull()
    fireEvent.click(jumpTrigger)
    const pageInput = screen.getByLabelText("Go to page")
    fireEvent.change(pageInput, { target: { value: "5" } })
    fireEvent.click(screen.getByRole("button", { name: "Go" }))
    expect(onPageChange).toHaveBeenCalledWith(5)

    // 2. A set filter is its own chip: a filled pill that names itself, with
    //    its own × and no summary row; Reset shows once two filters are set.
    const pill = container.querySelector<HTMLElement>(
      '[data-slot="filter-field"]'
    )!
    expect(pill).toHaveAttribute("data-active", "true")
    expect(pill).toHaveTextContent("prod")
    expect(
      container.querySelector('[data-slot="active-filter-chips"]')
    ).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Clear Tags filter" }))
    expect(onClearTags).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }))
    expect(onResetAll).toHaveBeenCalledTimes(1)

    // 3. FilterToggle is a checkbox pill: the box says it is a thing you tick.
    const togglePill = container.querySelector<HTMLElement>(
      '[data-slot="filter-toggle"]'
    )!
    const toggleBox = screen.getByRole("checkbox", { name: "Has errors" })
    expect(togglePill).toContainElement(toggleBox)
    expect(toggleBox).toHaveAttribute("aria-checked", "false")
    fireEvent.click(toggleBox)
    expect(onToggleErrors).toHaveBeenCalledWith(true)

    // 4. GEN-87: MultiSelect trigger does not attach a native title attribute.
    const msTrigger = document.getElementById("ms-test")!
    expect(msTrigger).not.toHaveAttribute("title")

    // 5. GEN-88 / TODO #1: Date controls are content-sized (w-auto, no fixed/min-w-36/40).
    const dueTrigger = screen.getByRole("button", { name: "Due: 18 Nov 2026" })
    expect(dueTrigger.closest('[data-slot="date-field"]')).toHaveClass("w-auto")
    expect(dueTrigger).not.toHaveClass("w-36", "min-w-36")
    const rangeTrigger = screen.getByRole("button", {
      name: "Window: 10–18 Nov 2026",
    })
    expect(rangeTrigger.closest('[data-slot="date-range-field"]')).toHaveClass(
      "w-auto"
    )
    expect(rangeTrigger).not.toHaveClass("min-w-40")

    // 6. GEN-89: NumberField auto-computes minWidth for wide formatted max + unit.
    const nf = container.querySelector<HTMLElement>('[data-slot="number-field"]')!
    expect(nf.style.minWidth).toContain("ch")
  })

  it("DataTable renders its pager tightly below the table (no cap inside it) with manual page jump", () => {
    type R = { id: string; name: string }
    const cols: Columns<R> = [{ accessorKey: "name", header: "Name" }]
    const rows: R[] = Array.from({ length: 15 }, (_, i) => ({
      id: `r-${i + 1}`,
      name: `Row ${i + 1}`,
    }))
    const { container } = render(
      <DataTable label="Sample" columns={cols} data={rows} pageSize={5} empty="none" />
    )
    // No controls cap inside the table surface: it has one head. The one
    // pager sits directly below the table card.
    expect(container.querySelector('[data-slot="table-toolbar"]')).toBeNull()
    expect(container.querySelector(".surface [data-slot='table-strip']")).toBeNull()
    expect(container.querySelector(".surface [data-slot='table-foot']")).toBeNull()
    expect(container.querySelectorAll("[data-pager]")).toHaveLength(1)
    expect(
      container.querySelector('[data-slot="table-foot"] [data-pager="bottom"]')
    ).not.toBeNull()

    // Jump to page 3 via middle button popover.
    fireEvent.click(container.querySelector("[data-pager-jump]")!)
    fireEvent.change(screen.getByLabelText("Go to page"), {
      target: { value: "3" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Go" }))
    expect(screen.getByText("Row 11")).toBeInTheDocument()
  })
})
