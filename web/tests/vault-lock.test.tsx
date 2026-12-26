import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Toaster, toast } from "@/components/ui/toast"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"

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

describe("the idle lock and unsaved text (G6)", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
  afterEach(() => {
    act(() => toast.close())
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const MINUTE = 60_000
  const page = () => document.body.textContent ?? ""

  const typing = async () => {
    const server = fakeServer()
    render(<Toaster />)
    const shown = await unlocked(server, <CredentialsScreen />, <VaultGate />)
    fireEvent.click(screen.getAllByRole("button", { name: "New credential" })[0])
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: "Draftword" },
    })
    return { server, ...shown }
  }

  it("warns a minute before, and any key keeps the vault open", async () => {
    const { vault } = await typing()
    await pass(13.9 * MINUTE)
    expect(page()).not.toMatch(/locks soon/)
    await pass(0.5 * MINUTE)
    expect(page()).toMatch(/Your vault locks soon/)
    fireEvent.keyDown(document.body, { key: "Shift" })
    await pass(2 * MINUTE)
    expect(vault().unlocked).toBe(true)
    expect(screen.getByLabelText("Title")).toHaveValue("Draftword")
  })

  it("locks on time all the same, and says that the text is gone", async () => {
    const { server, vault } = await typing()
    await pass(14 * MINUTE)
    // Looking at the server is no activity, nor is a reload of the data.
    server.elsewhere((now) => ({ credentials: [...now.credentials] }))
    window.dispatchEvent(new Event("online"))
    await pass(1.1 * MINUTE)
    expect(vault().unlocked).toBe(false)
    expect(page()).toMatch(/Locked after inactivity/)
    expect(page()).toMatch(/What you typed was not saved and is gone\./)
    expect(page()).not.toMatch(/Draftword|locks soon/)
  })

  it("locks in time when the clock is set back, and at once when it jumps ahead", async () => {
    const DAY = 24 * 60 * MINUTE
    const { vault, unlock } = await unlocked(fakeServer(), <p>open</p>)
    const jump = async (ms: number) => {
      vi.setSystemTime(Date.now() + ms)
      act(() => void window.dispatchEvent(new Event("focus")))
      await pass(0)
    }
    await pass(5 * MINUTE)
    await jump(-DAY)
    await pass(9 * MINUTE)
    expect(vault().unlocked).toBe(true)
    await jump(-DAY)
    await pass(1.1 * MINUTE)
    expect(vault().unlocked).toBe(false)

    await unlock()
    await jump(-DAY)
    await jump(16 * MINUTE)
    expect(vault().unlocked).toBe(false)
  })

  it("says nothing of the kind when nothing was typed", async () => {
    render(<Toaster />)
    const { vault } = await unlocked(fakeServer(), <p>open</p>, <VaultGate />)
    await pass(14.5 * MINUTE)
    expect(page()).not.toMatch(/locks soon/)
    await pass(MINUTE)
    expect(vault().unlocked).toBe(false)
    expect(page()).not.toMatch(/typed/)
  })
})
