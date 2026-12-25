import { act, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { credential, fakeServer } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

/** Tabs of one browser: a message reaches every other one. */
const channels = new Set<FakeChannel>()
const said: unknown[] = []
class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null
  constructor(readonly name: string) {
    channels.add(this)
  }
  postMessage(data: unknown) {
    said.push(data)
    for (const other of channels)
      if (other !== this && other.name === this.name) other.onmessage?.({ data })
  }
  close() {
    channels.delete(this)
  }
}

describe("locking one tab locks all", () => {
  beforeEach(() => {
    said.length = 0
    vi.stubGlobal("BroadcastChannel", FakeChannel)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const twoTabs = async () => {
    const server = fakeServer({ credentials: [credential("Airline")] })
    const a = await unlocked(server, <p>tab a</p>)
    const b = await unlocked(server, <p>tab b</p>)
    return { server, a, b }
  }

  it("locks the other tabs too, and tells them only to lock", async () => {
    const { a, b } = await twoTabs()
    act(() => a.vault().lockVault())
    expect(a.vault().unlocked).toBe(false)
    expect(b.vault().unlocked).toBe(false)
    expect(said).toEqual(["lock"])
  })

  it("leaves the tab in use alone when a forgotten one locks by itself", async () => {
    const { a, b } = await twoTabs()
    act(() => a.vault().lockVault("idle"))
    expect(b.vault().unlocked).toBe(true)
    expect(screen.getByText("tab b")).toBeInTheDocument()
  })

  it("locks them after a reset, which they then know of", async () => {
    const { a, b } = await twoTabs()
    await act(() => a.vault().resetVault("master"))
    expect(b.vault().unlocked).toBe(false)
    await waitFor(() =>
      expect(b.vault().status).toEqual({ initialized: false })
    )
  })
})
