import { act, fireEvent, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ashyStorageKey } from "@/lib/utils"

const DUE = ashyStorageKey("clipboard-due")

describe("the clipboard after a reload (G4)", () => {
  let writeText: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>
  beforeEach(() => {
    vi.useFakeTimers()
    window.sessionStorage.clear()
    writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    vi.spyOn(document, "hasFocus").mockReturnValue(true)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  /** The module as a freshly loaded page has it. */
  const load = async () => {
    vi.resetModules()
    return import("@/lib/use-clipboard-clear")
  }

  it("clears when the time is up, or at the first click after it, and only once", async () => {
    const before = await load()
    before.scheduleClipboardClear(30)
    // A time, nothing else.
    expect(window.sessionStorage.getItem(DUE)).toMatch(/^\d+$/)

    vi.clearAllTimers()
    const after = await load()
    writeText.mockRejectedValueOnce(new Error("NotAllowedError"))
    await vi.advanceTimersByTimeAsync(10_000)
    after.resumeClipboardClear()
    await vi.advanceTimersByTimeAsync(19_000)
    expect(writeText).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(writeText).toHaveBeenCalledTimes(1)
    fireEvent.pointerDown(document.body)
    await vi.advanceTimersByTimeAsync(0)
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(writeText).toHaveBeenLastCalledWith("")
    expect(window.sessionStorage.getItem(DUE)).toBeNull()

    vi.clearAllTimers()
    const again = await load()
    again.resumeClipboardClear()
    await vi.advanceTimersByTimeAsync(60_000)
    fireEvent.pointerDown(document.body)
    expect(writeText).toHaveBeenCalledTimes(2)
  })

  it("promises nothing over a reload when clearing is off", async () => {
    const { scheduleClipboardClear } = await load()
    scheduleClipboardClear(0)
    expect(window.sessionStorage.getItem(DUE)).toBeNull()
  })
})

describe("what the message promises (G9)", () => {
  afterEach(() => vi.restoreAllMocks())

  it.each([
    ["granted", /^Clears in 30s while this tab stays active\.$/],
    [null, /^After 30s, your next click or key press in Vault clears it\.$/],
  ])("permission %s", async (state, words) => {
    vi.resetModules()
    const { unlocked } = await import("./vault-unlocked")
    const { useSecretCopy } = await import("@/lib/use-clipboard-clear")
    const { toast } = await import("@/components/ui/toast")
    const { fakeServer } = await import("./vault-fake-server")
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
    })
    Object.defineProperty(navigator, "permissions", {
      value: {
        query: async () => {
          if (!state) throw new TypeError("not a permission")
          return { state }
        },
      },
      configurable: true,
    })
    const add = vi.spyOn(toast, "add")
    function Copy() {
      const copy = useSecretCopy()
      return <button onClick={() => void copy("pw", "password")}>copy</button>
    }
    await unlocked(fakeServer(), <Copy />)
    await act(async () => fireEvent.click(screen.getByText("copy")))
    expect(add.mock.calls[0][0].description).toMatch(words)
  })
})
