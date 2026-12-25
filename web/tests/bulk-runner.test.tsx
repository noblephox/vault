import { act, render, renderHook, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

const { add } = vi.hoisted(() => ({ add: vi.fn() }))
vi.mock("@/components/ui/toast", () => ({ toast: { add } }))

import { BulkBar, BulkButton, useBulkRunner } from "@/components/kit/bulk-bar"
import { bulkEach, bulkFailed, bulkResult } from "@/components/kit/bulk-result"
import { ApiError } from "@/lib/api"

describe("useBulkRunner", () => {
  it("says a failure once, as an error toast, when given `failed`", async () => {
    const { result } = renderHook(() => useBulkRunner())
    await act(() =>
      result.current.run("pause", () => Promise.reject(new Error("boom")), {
        failed: "Could not pause 3 items",
      })
    )
    expect(add).toHaveBeenCalledTimes(1)
    expect(add).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Could not pause 3 items",
        type: "error",
      })
    )
    expect(result.current.busy).toBeNull()
  })

  it("rethrows without `failed`, for a ConfirmDialog to show", async () => {
    add.mockClear()
    const { result } = renderHook(() => useBulkRunner())
    await expect(
      act(() =>
        result.current.run("delete", () => Promise.reject(new Error("boom")))
      )
    ).rejects.toThrow("boom")
    expect(add).not.toHaveBeenCalled()
  })
})

describe("bulkResult", () => {
  const SET = { did: "Set", todo: "set", to: "to Disabled" }

  it("says all, some of how many, or none", () => {
    const say = (done: number) =>
      bulkResult(SET, "check", { done, total: 3, reason: "Locked" })
    expect(say(3)).toEqual({ title: "Set 3 checks to Disabled", type: "success" })
    expect(say(2)).toEqual({
      title: "Set 2 of 3 checks to Disabled",
      description: "Locked",
      type: "warning",
    })
    expect(say(0)).toEqual({
      title: "Could not set 3 checks to Disabled",
      description: "Locked",
      type: "error",
    })
    expect(bulkFailed(SET, "check", 1)).toBe("Could not set 1 check to Disabled")
  })
})

describe("bulkEach", () => {
  it("goes on past a refused row and keeps the first reason", async () => {
    const write = vi.fn(async (id: string) => {
      if (id !== "a") throw new ApiError(409, `${id} is locked`)
      return id
    })
    const { done, reason } = await bulkEach(["b", "a", "c"], write)
    expect(write).toHaveBeenCalledTimes(3)
    expect([...done.keys()]).toEqual(["a"])
    expect(reason).toContain("b is locked")
  })

  it("stops at a write that got no answer", async () => {
    const lost = new ApiError(0, "timeout")
    lost.outcomeUnknown = true
    const write = vi.fn(async (id: string) => {
      if (id === "b") throw lost
    })
    const { done, refused } = await bulkEach(["a", "b", "c"], write)
    expect(write).toHaveBeenCalledTimes(2)
    expect(done.size).toBe(1)
    expect(refused).toBe(lost)
  })
})

describe("BulkBar", () => {
  it("in Select Mode hands focus to the table when the last row goes", () => {
    const shown = (count: number) => (
      <div data-slot="list-table">
        <table data-table-home="" tabIndex={-1} />
        <BulkBar count={count} active onClear={() => {}}>
          <BulkButton onClick={() => {}}>Acknowledge</BulkButton>
        </BulkBar>
      </div>
    )
    // jsdom has no layout, and tableHome() takes the rendering on screen.
    const rects = vi
      .spyOn(Element.prototype, "getClientRects")
      .mockReturnValue([{}] as unknown as DOMRectList)
    const { rerender } = render(shown(2))
    act(() => screen.getByRole("button", { name: "Acknowledge" }).focus())
    rerender(shown(1))
    expect(screen.getByRole("button", { name: "Acknowledge" })).toHaveFocus()
    rerender(shown(0))
    expect(screen.getByRole("table")).toHaveFocus()
    rects.mockRestore()
  })
})
