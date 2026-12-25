import { useEffect, useState } from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch: _prefetch,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string
    prefetch?: boolean
  }) => {
    void _prefetch
    // eslint-disable-next-line no-restricted-syntax -- test stand-in for next/link
    return <a href={href} {...rest} />
  },
}))

import { BulkBar } from "@/components/kit/bulk-bar"
import { CopyButton } from "@/components/kit/copy-button"
import { DataTable, type Columns } from "@/components/kit/data-table"
import { DateTimeField } from "@/components/kit/date-field"
import { FormField } from "@/components/kit/form-layout"
import { useFormState } from "@/components/kit/form-state"
import { MultiSelect } from "@/components/kit/multi-select"
import { SidebarContent } from "@/components/ui/sidebar"
import { Switch } from "@/components/ui/switch"
import { TreeList, type TreeNode } from "@/components/widgets/tree-list"
import { useRowSelection } from "@/hooks/use-row-selection"
import { DURATION } from "@/lib/motion"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete document.body.dataset.hasBulkBar
})

describe("Round 4 regression invariants", () => {
  it("A3-13 / A3-14: BulkBar clears body[data-has-bulk-bar] immediately on close while snapshotting trailing during the exit", () => {
    vi.useFakeTimers()

    const { rerender } = render(
      <BulkBar
        variant="sticky"
        active
        count={1}
        onClear={() => {}}
        trailing={<button type="button">Done</button>}
      >
        <button type="button">Pause</button>
      </BulkBar>
    )

    expect(document.body.dataset.hasBulkBar).toBe("true")
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument()

    // Transition open: true -> false while caller drops `trailing`
    rerender(
      <BulkBar
        variant="sticky"
        active={false}
        count={0}
        onClear={() => {}}
        trailing={undefined}
      >
        <button type="button">Pause</button>
      </BulkBar>
    )

    // Body clearance marker clears immediately so toasts & padding glide back
    expect(document.body.dataset.hasBulkBar).toBeUndefined()
    // Bar stays mounted during its exit (as long as the checkbox column) with snapshotted "Done"
    const bar = document.querySelector<HTMLElement>('[data-slot="bulk-bar"]')
    expect(bar).not.toBeNull()
    expect(bar).toHaveAttribute("data-state", "closed")
    expect(bar).toHaveTextContent("Done")

    act(() => {
      vi.advanceTimersByTime(DURATION.fold + 32)
    })
    expect(document.querySelector('[data-slot="bulk-bar"]')).toBeNull()
  })

  it("A3-15: DataTable Select Mode applies inert on non-link cells without remounting cell subtrees", () => {
    type Row = { id: string; name: string }
    const rows: Row[] = [{ id: "row-1", name: "alpha" }]
    let mountCount = 0

    function StatefulCell() {
      const [clicks, setClicks] = useState(0)
      useEffect(() => {
        mountCount += 1
      }, [])
      return (
        <button
          type="button"
          data-testid="stateful-cell"
          onClick={() => setClicks((c) => c + 1)}
        >
          clicks:{clicks}
        </button>
      )
    }

    const columns: Columns<Row> = [
      { accessorKey: "name", header: "Name" },
      {
        id: "counter",
        header: "Counter",
        cell: () => <StatefulCell />,
      },
    ]

    function Harness() {
      const selection = useRowSelection()
      return (
        <DataTable<Row>
          label="Items"
          columns={columns}
          data={rows}
          getRowId={(r) => r.id}
          rowHref={(r) => `/items/${r.id}`}
          rowLabel={(r) => `Open ${r.name}`}
          empty="No items"
          selection={selection}
          bulkActions={() => <button type="button">Archive</button>}
        />
      )
    }

    render(<Harness />)

    const cellButton = screen.getByTestId("stateful-cell")
    const cellTd = cellButton.closest("td")!
    expect(mountCount).toBe(1)
    expect(cellTd.hasAttribute("inert")).toBe(false)

    fireEvent.click(cellButton)
    expect(cellButton).toHaveTextContent("clicks:1")

    // Enter Select Mode via row context menu
    fireEvent.contextMenu(cellTd.closest("tr")!)
    expect(mountCount).toBe(1)
    expect(cellButton).toHaveTextContent("clicks:1")
    expect(cellTd.hasAttribute("inert")).toBe(true)

    // Exit Select Mode via Done button
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(mountCount).toBe(1)
    expect(cellButton).toHaveTextContent("clicks:1")
    expect(cellTd.hasAttribute("inert")).toBe(false)
  })

  it("R4-19 / A3-11: TreeList collapses and expands branches and moves focus between parent and child via ArrowLeft/ArrowRight", () => {
    const nodes: TreeNode[] = [
      { key: "root", parent: null, title: "Global policy", href: "/policies/root" },
      { key: "child", parent: "root", title: "EU policy", href: "/policies/eu" },
    ]

    render(<TreeList label="Policies" nodes={nodes} />)

    const foldButton = screen.getByRole("button", { name: "Fold Global policy" })
    const rootLink = screen.getByRole("link", { name: "Open Global policy" })

    // Branches start open; ArrowLeft collapses
    expect(foldButton).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("link", { name: "Open EU policy" })
    ).toBeInTheDocument()
    rootLink.focus()
    fireEvent.keyDown(rootLink, { key: "ArrowLeft" })
    expect(
      screen.getByRole("button", { name: "Unfold Global policy" })
    ).toHaveAttribute("aria-expanded", "false")

    // ArrowRight expands the collapsed branch
    fireEvent.keyDown(rootLink, { key: "ArrowRight" })
    expect(
      screen.getByRole("button", { name: "Fold Global policy" })
    ).toHaveAttribute("aria-expanded", "true")

    // ArrowRight on an already-open branch moves focus to its first child
    fireEvent.keyDown(rootLink, { key: "ArrowRight" })
    const childLink = screen.getByRole("link", { name: "Open EU policy" })
    expect(childLink).toHaveFocus()

    // ArrowLeft on a leaf child returns focus to the parent row link
    fireEvent.keyDown(childLink, { key: "ArrowLeft" })
    expect(rootLink).toHaveFocus()
  })

  it("R4-29: DateTimeField reports invalid time via onTimeErrorChange and resets cleanly when value changes (Undo)", () => {
    const onTimeErrorChange = vi.fn()

    const { rerender } = render(
      <DateTimeField
        id="window-start"
        label="Start (UTC)"
        value="2026-12-10T10:00"
        onChange={() => {}}
        onTimeErrorChange={onTimeErrorChange}
      />
    )

    const timeInput = screen.getByRole("textbox", {
      name: "Start (UTC) time, HH:MM",
    })
    expect(onTimeErrorChange).toHaveBeenLastCalledWith(null)

    fireEvent.change(timeInput, { target: { value: "25:99" } })
    fireEvent.blur(timeInput)

    expect(timeInput).toHaveAttribute("aria-invalid", "true")
    expect(onTimeErrorChange).toHaveBeenLastCalledWith(
      expect.stringContaining("00:00 to 23:59")
    )

    // Parent resets value (e.g. Undo / Discard) -> clears stale draft and error
    rerender(
      <DateTimeField
        id="window-start"
        label="Start (UTC)"
        value="2026-12-10T08:30"
        onChange={() => {}}
        onTimeErrorChange={onTimeErrorChange}
      />
    )

    expect(timeInput).toHaveValue("08:30")
    expect(timeInput).not.toHaveAttribute("aria-invalid")
    expect(onTimeErrorChange).toHaveBeenLastCalledWith(null)
  })

  it("A3-35 & A3-34: FormField layout='switch' renders field-note conditionally with stable items-start alignment, and labelled CopyButton locks width with both resting and Copied labels", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    function SwitchForm() {
      const { form } = useFormState(
        { enabled: true, reserved: false },
        {
          enabled: { label: "Enabled" },
          reserved: { label: "Reserved" },
        }
      )
      return (
        <>
          <FormField form={form} name="enabled" id="item-enabled" layout="switch">
            {({ id, value, onChange }) => (
              <Switch id={id} checked={value} onCheckedChange={onChange} />
            )}
          </FormField>
          <FormField
            form={form}
            name="reserved"
            id="item-reserved"
            layout="switch"
            reserveNote
          >
            {({ id, value, onChange }) => (
              <Switch id={id} checked={value} onCheckedChange={onChange} />
            )}
          </FormField>
        </>
      )
    }

    const { container } = render(
      <div>
        <SwitchForm />
        <CopyButton value="payload" label="payload JSON" text="Copy JSON" />
      </div>
    )

    // A3-35 (FIX-14A / FIX-08): conditional field-note (absent at rest without hint/error,
    // mounts when toggled/dirty or opt-in reserveNote), while Switch stays items-start with 0 class flip.
    const switchField = container.querySelector<HTMLElement>('[data-name="enabled"]')!
    expect(switchField.querySelector('[data-slot="field-note"]')).toBeNull()
    expect(switchField.className).toContain("items-start")
    expect(switchField.className).toContain("has-[>[role=switch]]:items-start")
    const classBeforeToggle = switchField.className

    const switchControl = screen.getByRole("switch", { name: "Enabled" })
    await act(async () => {
      fireEvent.click(switchControl)
    })
    expect(switchField.querySelector('[data-slot="field-note"]')).not.toBeNull()
    expect(switchField.className).toBe(classBeforeToggle)

    const reservedField = container.querySelector<HTMLElement>('[data-name="reserved"]')!
    expect(reservedField.querySelector('[data-slot="field-note"]')).not.toBeNull()

    // A3-34: labelled CopyButton overlays both resting and "Copied" labels in one inline-grid cell
    const copyBtn = screen.getByRole("button", { name: "Copy JSON" })
    const resting = screen.getByText("Copy JSON")
    const copied = screen.getByText("Copied")
    expect(resting.parentElement).toBe(copied.parentElement)
    expect(resting.parentElement?.className).toContain("inline-grid")
    expect(resting).not.toHaveAttribute("aria-hidden")
    expect(copied).toHaveAttribute("aria-hidden", "true")

    await act(async () => {
      fireEvent.click(copyBtn)
    })
    expect(writeText).toHaveBeenCalledWith("payload")
    expect(resting).toHaveAttribute("aria-hidden", "true")
    expect(copied).not.toHaveAttribute("aria-hidden")
  })

  it("FIX-035: standalone form MultiSelect exposes selected values to assistive tech alongside its label", () => {
    const options = [
      { value: "data", label: "#data-pipelines" },
      { value: "alerts", label: "#platform-alerts" },
      { value: "ops", label: "#ops" },
    ]

    function FormHarness() {
      const { form } = useFormState(
        { channels: ["data", "alerts"] },
        { channels: { label: "Channels" } }
      )
      return (
        <FormField form={form} name="channels" id="group-channels">
          {({ id, labelId, value, onChange, invalid }) => (
            <MultiSelect
              id={id}
              labelledBy={labelId}
              value={value}
              onChange={onChange}
              invalid={invalid}
              options={options}
            />
          )}
        </FormField>
      )
    }

    render(<FormHarness />)
    const formTrigger = screen.getByRole("button", { name: "Channels" })
    expect(formTrigger).toHaveAccessibleName("Channels")
    expect(formTrigger).toHaveAccessibleDescription(
      "#data-pipelines, #platform-alerts"
    )

    cleanup()

    // Also works with a plain external <label htmlFor> without labelledBy
    render(
      <div>
        <label htmlFor="ext-channels">Channels</label>
        <MultiSelect
          id="ext-channels"
          value={["data", "alerts"]}
          onChange={() => {}}
          options={options}
        />
      </div>
    )
    const plainTrigger = screen.getByLabelText("Channels")
    expect(plainTrigger).toHaveAccessibleName("Channels")
    expect(plainTrigger).toHaveAccessibleDescription(
      "#data-pipelines, #platform-alerts"
    )
  })

  it("S-05: SidebarContent toggles data-can-scroll-up and data-can-scroll-down symmetrically", () => {
    const { container } = render(
      <SidebarContent>
        <div>Nav items</div>
      </SidebarContent>
    )
    const content = container.querySelector<HTMLDivElement>(
      '[data-slot="sidebar-content"]'
    )!

    // Non-overflowing nav: neither top nor bottom hairline is shown
    Object.defineProperty(content, "clientHeight", { configurable: true, value: 400 })
    Object.defineProperty(content, "scrollHeight", { configurable: true, value: 300 })
    Object.defineProperty(content, "scrollTop", { configurable: true, writable: true, value: 0 })
    fireEvent.scroll(content)
    expect(content).not.toHaveAttribute("data-can-scroll-up")
    expect(content).not.toHaveAttribute("data-can-scroll-down")

    // Overflowing nav at top: bottom hairline on, top off
    Object.defineProperty(content, "scrollHeight", { configurable: true, value: 600 })
    content.scrollTop = 0
    fireEvent.scroll(content)
    expect(content).not.toHaveAttribute("data-can-scroll-up")
    expect(content).toHaveAttribute("data-can-scroll-down", "true")

    // Scrolled mid-way: both hairlines on
    content.scrollTop = 80
    fireEvent.scroll(content)
    expect(content).toHaveAttribute("data-can-scroll-up", "true")
    expect(content).toHaveAttribute("data-can-scroll-down", "true")

    // Scrolled to bottom: top hairline on, bottom disappears
    content.scrollTop = 200
    fireEvent.scroll(content)
    expect(content).toHaveAttribute("data-can-scroll-up", "true")
    expect(content).not.toHaveAttribute("data-can-scroll-down")
  })
})
