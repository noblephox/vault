import * as React from "react"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Account } from "@/app/(vault)/_components/account"
import { VaultShell } from "@/app/(vault)/_components/vault-shell"
import * as auth from "@/lib/auth"

import { fakeServer } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  submitLogout: vi.fn(),
}))

const reload = vi.fn()
const real = window.location
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal("location", {
    href: real.href,
    origin: real.origin,
    pathname: real.pathname,
    search: "",
    reload,
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const SSO: Account = {
  name: "alice",
  method: "SSO",
  signOut: {
    logoutEndpoint: "/_auth/logout",
    afterLogout: "reload",
    confirmLogout: false,
    allowCrossOrigin: false,
  },
}
const EVERYWHERE: Account = {
  ...SSO,
  signOut: { ...SSO.signOut!, scope: "*.example.com", confirmLogout: true },
}
const open = (account: Account | null) => {
  const shell = (
    <VaultShell defaultOpen account={account}>
      <p>page</p>
    </VaultShell>
  )
  return unlocked(fakeServer(), shell, shell)
}
const click = (role: string, name: string) =>
  act(async () => void fireEvent.click(await screen.findByRole(role, { name })))

describe("who the proxy let in", () => {
  it("signs out from the side menu, and the vault locks", async () => {
    const { vault } = await open(SSO)
    await click("button", "Account menu (alice)")
    await click("menuitem", "Sign out")
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(auth.submitLogout).toHaveBeenCalledWith("/_auth/logout", {
      allowCrossOrigin: false,
    })
    expect(vault().unlocked).toBe(false)
  })

  it("stays unlocked when the proxy does not answer", async () => {
    vi.mocked(auth.submitLogout).mockRejectedValueOnce(new Error("no answer"))
    const { vault } = await open(SSO)
    await click("button", "Account menu (alice)")
    await click("menuitem", "Sign out")
    expect(vault().unlocked).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })

  it("has nothing to sign out of with a certificate", async () => {
    const { vault } = await open({
      name: "alice",
      method: "Certificate",
      signOut: null,
    })
    expect(screen.getByText("alice")).toBeVisible()
    expect(screen.queryByRole("button", { name: /Account menu/ })).toBeNull()
    act(() => vault().lockVault())
    expect(screen.queryByText(/Sign out/)).toBeNull()
  })

  it("signs out under the lock screen, and says where else it ends", async () => {
    const { vault } = await open(EVERYWHERE)
    act(() => vault().lockVault())
    expect(screen.getByText("Signed in as alice")).toBeVisible()
    await click("button", "Sign out everywhere")
    const ask = await screen.findByRole("alertdialog")
    expect(ask).toHaveTextContent("across every panel under *.example.com")
    expect(auth.submitLogout).not.toHaveBeenCalled()
    await act(async () => {
      const all = screen.getAllByRole("button", { name: "Sign out everywhere" })
      fireEvent.click(all.at(-1)!)
    })
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })

  it("names nobody when nobody signs in", async () => {
    await open(null)
    expect(screen.queryByText("Anonymous")).toBeNull()
  })
})
