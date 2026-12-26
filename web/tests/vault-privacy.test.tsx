import * as React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getPaletteSearches } from "@/lib/commands"
import { onRouterTransitionStart } from "@/lib/page-opening"
import { ashyStorageKey } from "@/lib/utils"
import { clearVaultFilters } from "@/lib/vault-filters"
import { VaultProvider } from "@/lib/vault-store"
import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { VaultPaletteEffects } from "@/app/(vault)/_components/vault-shell"

import { credential, fakeServer, totp } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

const nav = vi.hoisted(() => ({ search: "" }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search),
}))

async function openVault(Page: React.ComponentType) {
  const server = fakeServer({
    credentials: [
      credential("Airline", { tags: ["travel"] }),
      credential("Bank", { tags: ["money"] }),
    ],
    totps: [
      totp("Alpha"),
      totp("Beta", { id: "b1", account: "first of two" }),
      totp("Beta", { id: "b2", account: "second of two" }),
    ],
  })
  const { vault, rerender } = await unlocked(
    server,
    <>
      <VaultPaletteEffects />
      <Page />
    </>
  )
  return {
    vault,
    /** Opens an address of the page, as the palette does. */
    go(href: string) {
      act(() => onRouterTransitionStart(href, "push"))
      window.history.pushState(null, "", href)
      nav.search = href.split("?")[1] ?? ""
      rerender(
        <>
          <VaultPaletteEffects />
          <Page />
        </>
      )
    },
  }
}
const titles = () =>
  screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent)
const palette = (id: string) => getPaletteSearches().find((s) => s.id === id)!
const written = () =>
  window.location.href +
  JSON.stringify(window.history.state) +
  JSON.stringify({ ...window.sessionStorage }) +
  JSON.stringify({ ...window.localStorage })

describe("what is searched for stays in memory (Security Invariant 1)", () => {
  beforeEach(() => {
    nav.search = ""
    window.history.replaceState(null, "", "/credentials")
    window.sessionStorage.clear()
  })
  afterEach(() => {
    clearVaultFilters()
    vi.restoreAllMocks()
  })

  it("writes a typed search nowhere, and a lock forgets it", async () => {
    const { vault } = await openVault(CredentialsScreen)
    fireEvent.change(screen.getByLabelText("Search credentials"), {
      target: { value: "airl" },
    })
    await waitFor(() => expect(titles()).toEqual(["Airline"]))
    expect(written()).not.toMatch(/airl/i)

    act(() => vault().lockVault())
    await act(() => vault().unlockVault("master").then(() => undefined))
    expect(titles()).toEqual(["Airline", "Bank"])
  })

  it("gives the palette addresses that name neither an entry nor a search", async () => {
    const { go } = await openVault(CredentialsScreen)
    const source = palette("credentials")
    const [hit] = await source.search("airl", new AbortController().signal)
    expect(hit.href).toMatch(/^\/credentials\?show=[0-9a-f-]+$/)
    expect(hit.href).not.toContain(hit.id)
    go(hit.href)
    await waitFor(() => expect(titles()).toEqual(["Airline"]))
    expect(window.location.search).toBe("")

    const list = source.listHref!("bank")
    expect(list).not.toMatch(/bank/i)
    go(list)
    await waitFor(() => expect(titles()).toEqual(["Bank"]))

    // A plain link opens the page fresh.
    go("/credentials")
    await waitFor(() => expect(titles()).toEqual(["Airline", "Bank"]))
  })

  it("shows the picked one-time code first among its namesakes", async () => {
    const { go } = await openVault(AuthenticatorScreen)
    for (const [id, account] of [["b1", "first of two"], ["b2", "second of two"]]) {
      const hits = await palette("totps").search(
        "beta",
        new AbortController().signal
      )
      go(hits.find((h) => h.id === id)!.href)
      await waitFor(() => expect(titles()).toEqual(["Beta", "Beta"]))
      const [card] = document.querySelectorAll("[data-slot=card]")
      expect(card.textContent).toContain(account)
    }
  })

  it("cleans an old address that still holds a search", async () => {
    window.history.replaceState(null, "", "/credentials?q=airline&tags=travel")
    window.sessionStorage.setItem(
      ashyStorageKey("trail"),
      '[{"path":"/credentials","url":"/credentials?q=airline","title":""}]'
    )
    fakeServer()
    render(
      <VaultProvider initialStatus={{ initialized: false }}>
        <p>gate</p>
      </VaultProvider>
    )
    await waitFor(() => expect(window.location.search).toBe(""))
    expect(written()).not.toMatch(/airline|travel/)
  })
})
