import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { CardList, type CardListProps } from "@/components/kit/card-list"
import { FilterBar } from "@/components/kit/filter-bar"
import { LinkCard } from "@/components/kit/link-card"

afterEach(cleanup)

type Row = { id: string; score: number | null }
const ROWS: Row[] = Array.from({ length: 8 }, (_, i) => ({
  id: `g${i + 1}`,
  score: i === 2 ? null : (i * 5) % 8,
}))

const list = (props: Partial<CardListProps<Row>> = {}) => (
  <CardList
    label="Groups"
    rows={ROWS}
    getRowId={(row) => row.id}
    renderCard={(row) => <LinkCard href={`/g/${row.id}`} title={row.id} />}
    empty={<p>Nothing</p>}
    pageSize={6}
    pageSizeOptions={[6, 12]}
    {...props}
  />
)
const shown = () =>
  screen.getAllByRole("listitem").map((item) => item.textContent)

describe("CardList", () => {
  it("pages like a table and starts over when the filters change", () => {
    const { rerender } = render(list({ filterKey: "a" }))
    expect(shown()).toHaveLength(6)
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    expect(shown()).toEqual(["g7", "g8"])
    rerender(list({ filterKey: "b" }))
    expect(shown()[0]).toBe("g1")
    // Rows went away under the last page: it steps back.
    fireEvent.click(screen.getByRole("button", { name: "Next" }))
    rerender(list({ filterKey: "b", rows: ROWS.slice(0, 3) }))
    expect(shown()).toEqual(["g1", "g2", "g3"])
  })

  it("has a table's foot on one page: a count without filters, the pager with them", () => {
    const { container, rerender } = render(
      list({ rows: ROWS.slice(0, 2), noun: { one: "group", other: "groups" } })
    )
    expect(container.textContent).toContain("2 groups")
    expect(container.querySelector("[data-pager]")).toBeNull()
    rerender(list({ rows: ROWS.slice(0, 2), filters: <i /> }))
    expect(container.querySelector("[data-pager]")).not.toBeNull()
  })

  it("steady={false}: the pager comes with the second page, filters or not", () => {
    const foot = (rows: readonly Row[], pageSize: number) =>
      list({ rows, pageSize, steady: false, filters: <i />, noun: "group" })
    const { container, rerender } = render(foot(ROWS.slice(0, 2), 12))
    expect(container.textContent).toContain("2 groups")
    expect(container.querySelector("[data-pager]")).toBeNull()
    // The pager told a screen reader what a search leaves; now this does.
    const told = () => container.querySelector("[aria-live]")!.textContent
    expect(told()).toBe("2 groups")
    rerender(foot([], 12))
    expect(told()).toBe("0 groups")
    expect(screen.queryByLabelText("Cards per page")).toBeNull()
    rerender(foot(ROWS, ROWS.length - 1))
    expect(container.querySelector("[data-pager]")).not.toBeNull()
  })

  it("keeps Sort while the filters are set, and has none for a single entry", () => {
    const sorts = [{ id: "id", label: "Name", value: (row: Row) => row.id }]
    const { container, rerender } = render(
      list({ sorts, rows: ROWS.slice(0, 1), filters: <FilterBar active={1} /> })
    )
    const sort = () =>
      container.querySelector('[data-slot="table-mobile-controls"]')
    expect(sort()).not.toBeNull()
    rerender(
      list({ sorts, rows: ROWS.slice(0, 1), filters: <FilterBar active={0} /> })
    )
    expect(sort()).toBeNull()
  })

  it("shows what is empty, and skeletons only for a first load", () => {
    const { container, rerender } = render(list({ rows: [] }))
    expect(screen.getByText("Nothing")).toBeInTheDocument()
    // Asked again: the message is still the answer on screen.
    rerender(list({ rows: [], loading: true, empty: <p>Other words</p> }))
    expect(screen.getByText("Nothing")).toBeInTheDocument()
    expect(container.querySelector('[data-slot="skeleton"]')).toBeNull()
    rerender(list({ loading: true }))
    expect(screen.getByRole("list")).toHaveAttribute("aria-busy", "true")
    cleanup()
    const first = render(list({ rows: [], loading: true }))
    expect(screen.queryByText("Nothing")).toBeNull()
    expect(
      first.container.querySelectorAll('[data-slot="skeleton"]').length
    ).toBeGreaterThan(0)
  })

  it("arrows move between cards and never turn the page", () => {
    render(list())
    const links = screen.getAllByRole("link")
    links[4].focus()
    fireEvent.keyDown(links[4], { key: "ArrowRight" })
    expect(links[5]).toHaveFocus()
    fireEvent.keyDown(links[5], { key: "ArrowRight" })
    expect(shown()[0]).toBe("g1")
    expect(links[5]).toHaveFocus()
  })
})
