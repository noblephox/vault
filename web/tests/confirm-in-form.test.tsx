import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { ApiError, BACKEND_DOWN, OUTCOME_UNKNOWN } from "@/lib/api"

/**
 * A ConfirmDialog (and LeaveGuardDialog, built on it) is portaled out of the
 * page's DOM, but React passes synthetic events up the component tree, portals
 * included. Rendered inside a <form>, the dialog's own submit used to reach
 * that form's onSubmit: "Discard changes" on a create page's leave guard created the
 * record it was meant to throw away.
 */
describe("ConfirmDialog inside a form", () => {
  it("confirming never submits the form around it", async () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
    const onConfirm = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <input name="name" defaultValue="draft" />
        <ConfirmDialog
          open
          onOpenChange={() => {}}
          title="Leave without saving?"
          description="1 change is lost: Name."
          action="Discard changes"
          onConfirm={onConfirm}
        />
      </form>
    )
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard changes" })
    )
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("Enter in the type-to-confirm box confirms, and only the dialog", async () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault())
    const onConfirm = vi.fn()
    render(
      <form onSubmit={onSubmit}>
        <ConfirmDialog
          open
          onOpenChange={() => {}}
          title="Remove paimon-sync?"
          description="Gone."
          action="Remove node"
          typeToConfirm="paimon-sync"
          onConfirm={onConfirm}
        />
      </form>
    )
    const input = await screen.findByRole("textbox")
    fireEvent.change(input, { target: { value: "paimon-sync" } })
    fireEvent.submit(input)
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it("the text to type has its own copy button", async () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Remove paimon-sync?"
        description="Gone."
        action="Remove node"
        typeToConfirm="paimon-sync"
        onConfirm={() => {}}
      />
    )
    expect(
      await screen.findByRole("button", { name: /copy the text to type/i })
    ).toBeTruthy()
    expect(screen.getByText("paimon-sync").className).toContain("text-sm")
    // An error under a field ends without a full stop.
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "paimon-sink" },
    })
    expect(screen.getByRole("status")).toHaveTextContent(/ignored\)$/)
  })

  it("the place to fall back to does not take focus from who has it", async () => {
    const dialog = (open: boolean) => (
      <>
        <button>Opener of the dialog under it</button>
        <h1 tabIndex={-1}>Page</h1>
        <ConfirmDialog
          open={open}
          onOpenChange={() => {}}
          title="Discard changes?"
          description="1 change is lost: Name."
          action="Discard changes"
          onConfirm={() => {}}
          returnFocus={() => {
            // The dialog under this one closes in the same moment.
            screen.getByText("Opener of the dialog under it").focus()
            return screen.getByText("Page")
          }}
        />
      </>
    )
    const { rerender } = render(dialog(true))
    await screen.findByRole("button", { name: "Discard changes" })
    rerender(dialog(false))
    const opener = screen.getByText("Opener of the dialog under it")
    await vi.waitFor(() => expect(opener).toHaveFocus())
    await new Promise((done) => setTimeout(done, 50))
    expect(opener).toHaveFocus()
  })
})

describe("ConfirmDialog whose action fails", () => {
  it.each([
    [new ApiError(503, "503 Service Unavailable"), BACKEND_DOWN],
    [new ApiError(503, "503"), BACKEND_DOWN],
    [new ApiError(403, "You may not delete items."), "You may not delete items."],
    [new ApiError(504, OUTCOME_UNKNOWN, undefined, true), OUTCOME_UNKNOWN],
    [new Error("Saved elsewhere."), "Saved elsewhere."],
  ])("shows %s as a sentence", async (error, text) => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete item?"
        description="Gone."
        action="Delete item"
        onConfirm={() => Promise.reject(error)}
      />
    )
    const button = await screen.findByRole("button", { name: "Delete item" })
    fireEvent.click(button)
    expect((await screen.findByRole("alert")).textContent).toBe(text)
    const locked = error instanceof ApiError && error.outcomeUnknown
    expect(button.getAttribute("aria-disabled")).toBe(locked ? "true" : null)
  })
})
