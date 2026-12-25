import { act, fireEvent, render, screen } from "@testing-library/react"
import { Trash2Icon, PencilIcon } from "lucide-react"
import { describe, expect, it, vi } from "vitest"

import { RowMenu } from "@/components/kit/row-menu"
import { TooltipProvider } from "@/components/ui/tooltip"

const wrap = (ui: React.ReactNode) =>
  render(<TooltipProvider>{ui}</TooltipProvider>)

describe("RowMenu with one item is that action as a button", () => {
  it("in a page header: a labelled button, no menu", () => {
    const onSelect = vi.fn()
    wrap(
      <RowMenu
        label="More actions for catalog-sync"
        size="icon"
        variant="outline"
        items={[
          {
            label: "Delete item",
            icon: Trash2Icon,
            onSelect,
            destructive: "dialog",
          },
        ]}
      />
    )
    expect(screen.queryByRole("button", { name: /More actions/ })).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Delete item" }))
    expect(onSelect).toHaveBeenCalledTimes(1)
  })

  it("in a row: an icon button named by the item", () => {
    wrap(
      <RowMenu
        label="Actions for invoice 2041"
        items={[
          { label: "Edit invoice 2041", icon: PencilIcon, onSelect: () => {} },
        ]}
      />
    )
    expect(
      screen.getByRole("button", { name: "Edit invoice 2041" })
    ).toBeInTheDocument()
  })

  it("a heading or a controlled open keeps the menu", () => {
    wrap(
      <RowMenu
        label="Actions for x"
        open={false}
        onOpenChange={() => {}}
        items={[{ label: "Delete", onSelect: () => {}, destructive: "dialog" }]}
      />
    )
    expect(
      screen.getByRole("button", { name: "Actions for x" })
    ).toBeInTheDocument()
  })
})

describe("RowMenu separators", () => {
  it("draws no line above the destructive group when nothing is above it", async () => {
    wrap(
      <RowMenu
        label="Actions for x"
        items={[
          { label: "Delete", onSelect: () => {}, destructive: "dialog" },
          { label: "Reset", onSelect: () => {}, destructive: "dialog" },
        ]}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: "Actions for x" }))
    await screen.findByRole("menu")
    expect(
      document.querySelectorAll('[data-slot="dropdown-menu-separator"]')
    ).toHaveLength(0)
  })
})

describe("RowMenu while an action runs", () => {
  const later = () => {
    let done = () => {}
    const wait = new Promise<void>((resolve) => (done = resolve))
    return { wait, done: () => done() }
  }
  const rest = (ms: number) => act(() => new Promise((f) => setTimeout(f, ms)))

  it("is busy from the click until the promise settles, and does not open", async () => {
    const { wait, done } = later()
    wrap(
      <RowMenu
        label="Actions for x"
        items={[
          { label: "Edit", onSelect: () => {} },
          { label: "Mute", onSelect: () => wait },
        ]}
      />
    )
    const button = screen.getByRole("button", { name: "Actions for x" })
    fireEvent.click(button)
    fireEvent.click(await screen.findByRole("menuitem", { name: "Mute" }))
    expect(button).toHaveAttribute("aria-busy", "true")
    await rest(50)
    fireEvent.click(button)
    await rest(50)
    expect(screen.queryByRole("menuitem")).toBeNull()
    done()
    // The wait itself, then the timer its render starts.
    await rest(400)
    await rest(50)
    expect(button).not.toHaveAttribute("aria-busy")
    fireEvent.click(button)
    expect(await screen.findByRole("menuitem", { name: "Mute" })).toBeVisible()
  })

  it("a menu of one shows it on its button", async () => {
    const { wait, done } = later()
    wrap(
      <RowMenu
        label="Actions for x"
        items={[{ label: "Mute", onSelect: () => wait }]}
      />
    )
    const button = screen.getByRole("button", { name: "Mute" })
    fireEvent.click(button)
    expect(button).toHaveAttribute("aria-busy", "true")
    done()
    // The wait itself, then the timer its render starts.
    await rest(400)
    await rest(50)
    expect(button).not.toHaveAttribute("aria-busy")
  })
})
