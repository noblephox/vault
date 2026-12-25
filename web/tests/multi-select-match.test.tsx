import { useState } from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FilterField, FilterSheetContext } from "@/components/kit/filter-bar"
import { MultiSelect } from "@/components/kit/multi-select"
import { defineStatuses, statusOptions } from "@/components/kit/status-badge"
function Tags({ start }: { start: string[] }) {
  const [value, setValue] = useState(start)
  return (
    <FilterField id="tags" label="Tags" active={value.length > 0}>
      <MultiSelect
        id="tags"
        labelledBy="tags-label"
        value={value}
        onChange={setValue}
        options={["canary", "audited", "nightly"].map((tag) => ({
          value: tag,
          label: tag,
          count: 2,
        }))}
      />
    </FilterField>
  )
}
const pill = () => document.getElementById("tags")!

describe("MultiSelect: picks mean any of them", () => {
  it("has no Any / All switch: a plain list of checkboxes", () => {
    render(<Tags start={["canary"]} />)
    fireEvent.click(pill())
    expect(screen.queryByRole("radiogroup")).toBeNull()
    expect(screen.queryByRole("radio")).toBeNull()
    expect(screen.getByRole("listbox")).toHaveAttribute(
      "aria-multiselectable",
      "true"
    )
    const options = screen.getAllByRole("option")
    expect(options).toHaveLength(3)
    for (const option of options)
      expect(option.querySelector('[data-slot="option-checkbox"]')).not.toBeNull()
    // Up from the first option stays in the list (no switch above it).
    options[0].focus()
    fireEvent.keyDown(options[0], { key: "ArrowUp" })
    expect(document.activeElement).toBe(options[0])
  })

  it("the pill reads the first pick and +N more", () => {
    const { unmount } = render(<Tags start={["canary", "audited"]} />)
    expect(pill()).toHaveTextContent("canary+1")
    expect(pill()).toHaveAccessibleName("Tags: canary +1")
    unmount()
    render(<Tags start={["canary", "audited", "nightly"]} />)
    expect(pill()).toHaveTextContent("canary+2")
    expect(pill()).not.toHaveTextContent("&")
  })

  it("sets +N in the label's size, so it doesn't sit low beside capitals", () => {
    render(<Tags start={["canary", "audited"]} />)
    const count = Array.from(pill().querySelectorAll("span")).find(
      (el) => el.textContent === "+1"
    )
    expect(count).toBeDefined()
    // A smaller font (text-xs) on the same baseline reads as sunk next to
    // the label's capitals; the count inherits the label's size instead.
    expect(count!.className).not.toMatch(/\btext-xs\b/)
    expect(count!.className).toMatch(/\btext-muted-foreground\b/)
  })

  it("stays open for multiple picks inside the phone Filters sheet", () => {
    render(
      <FilterSheetContext value={true}>
        <Tags start={[]} />
      </FilterSheetContext>
    )
    fireEvent.click(pill())
    fireEvent.click(screen.getByRole("option", { name: /canary/ }))
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("option", { name: /audited/ }))
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("option", { name: /nightly/ }))
    expect(screen.getByRole("listbox")).toBeInTheDocument()
    expect(pill()).toHaveTextContent("canary+2")
  })
})

describe("MultiSelect: the keys under a search box", () => {
  const names = ["Ada", "Alan", "Off", "Anna", "Bea", "Cal", "Dan", "Eve"]
  function Owners({ from = names }: { from?: string[] }) {
    const [value, setValue] = useState<string[]>([])
    return (
      <>
        <MultiSelect
          aria-label="Owner"
          value={value}
          onChange={setValue}
          options={from.map((name) => ({
            value: name,
            label: name,
            count: name === "Off" ? 0 : 1,
          }))}
          searchAt={0}
        />
        <output>{value.join()}</output>
      </>
    )
  }
  const box = () => screen.getByRole("searchbox")
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement!, { key })
  /** The one lit row, which a screen reader is told of too. */
  const lit = () => {
    const rows = [...document.querySelectorAll("[data-lit]")]
    expect(rows.map((row) => row.id).join() || null).toBe(
      box().getAttribute("aria-activedescendant")
    )
    return rows.map((row) => row.textContent).join()
  }
  const open = () => {
    fireEvent.click(screen.getByRole("button", { name: "Owner" }))
    box().focus()
  }

  it("arrows go on from the lit row, whoever lit it, and round at the ends", () => {
    render(<Owners />)
    open()
    expect(lit()).toMatch(/^Ada/)
    press("ArrowDown")
    expect(lit()).toMatch(/^Alan/)
    // Past the greyed-out row.
    press("ArrowDown")
    expect(lit()).toMatch(/^Anna/)
    fireEvent.pointerMove(screen.getByRole("option", { name: /Cal/ }), {
      clientX: 31,
      clientY: 47,
    })
    press("ArrowDown")
    expect(lit()).toMatch(/^Dan/)
    press("ArrowDown")
    press("ArrowDown")
    expect(lit()).toMatch(/^Ada/)
    press("ArrowUp")
    expect(lit()).toMatch(/^Eve/)
    expect(box()).toHaveFocus()
  })

  it("a letter, Down and Enter pick the second match; typing on starts anew", () => {
    render(<Owners />)
    open()
    fireEvent.change(box(), { target: { value: "a" } })
    press("ArrowDown")
    press("Enter")
    expect(screen.getByRole("status")).toHaveTextContent(/^Alan$/)
    expect(lit()).toMatch(/^Alan/)
    press("ArrowDown")
    press("Enter")
    expect(screen.getByRole("status")).toHaveTextContent(/^Alan,Anna$/)
    fireEvent.change(box(), { target: { value: "an" } })
    expect(lit()).toMatch(/^Alan/)
    fireEvent.change(box(), { target: { value: "zz" } })
    expect(lit()).toBe("")
    press("ArrowDown")
    press("Enter")
    expect(screen.getByRole("status")).toHaveTextContent(/^Alan,Anna$/)
  })

  it("rows that come after the list has opened: the first is lit", () => {
    const { rerender } = render(<Owners from={["Off"]} />)
    open()
    expect(lit()).toBe("")
    rerender(<Owners />)
    expect(lit()).toMatch(/^Ada/)
    press("ArrowDown")
    expect(lit()).toMatch(/^Alan/)
  })
})

describe("statusOptions", () => {
  it("draws each state with its badge's icon, and counts a missing one as 0", () => {
    const map = defineStatuses({
      up: { tone: "ok", label: "Up" },
      down: { tone: "danger", label: "Down" },
    })
    const options = statusOptions(map, ["down", "up"], { down: 3 })
    expect(options.map((o) => [o.value, o.text, o.count])).toEqual([
      ["down", "Down", 3],
      ["up", "Up", 0],
    ])
    const { container } = render(<>{options[0].label}</>)
    expect(container.querySelector("svg.text-danger-icon")).not.toBeNull()
    expect(container).toHaveTextContent("Down")
  })
})
