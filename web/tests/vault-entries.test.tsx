import * as React from "react"
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { VaultPaletteEffects } from "@/app/(vault)/_components/vault-shell"
import { getPaletteSearches } from "@/lib/commands"
import type { CredentialEntry, TotpEntry } from "@/lib/crypto/vault-schema"
import { onRouterTransitionStart } from "@/lib/page-opening"
import { clearVaultFilters } from "@/lib/vault-filters"

import { credential, fakeServer, totp } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

function openPage(
  Page: React.ComponentType,
  held: { credentials?: CredentialEntry[]; totps?: TotpEntry[] }
) {
  return unlocked(
    fakeServer({ credentials: [], totps: [], ...held }),
    <>
      <VaultPaletteEffects />
      <Page />
    </>
  )
}
const titles = () =>
  screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent)
const search = async (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
  await act(() => new Promise((done) => setTimeout(done, 400)))
}
const inPalette = async (id: string, q: string) =>
  (
    await getPaletteSearches()
      .find((s) => s.id === id)!
      .search(q, new AbortController().signal)
  ).map((hit) => hit.label)

beforeEach(() => window.history.replaceState(null, "", "/credentials"))
afterEach(() => clearVaultFilters())

describe("search", () => {
  const credentials = [
    credential("GitHub", { username: "alice-0", tags: ["work"] }),
    credential("Router", { username: "élise", notes: "In the  cellar" }),
    credential("GitLab", { username: "bob", password: "alice" }),
  ]

  it("finds words from different fields, without accents, case or spaces", async () => {
    await openPage(CredentialsScreen, { credentials })
    for (const [q, found] of [
      ["github alice", ["GitHub"]],
      ["  ALICE   git ", ["GitHub"]],
      ["work github", ["GitHub"]],
      ["elise", ["Router"]],
      ["e\u0301lise", ["Router"]],
      ["in the  cellar", ["Router"]],
      ["git", ["GitHub", "GitLab"]],
      ["github bob", []],
      // A password is never searched.
      ["gitlab alice", []],
    ] as const) {
      await search("Search credentials", q)
      expect(titles(), q).toEqual(found)
      expect((await inPalette("credentials", q)).sort(), q).toEqual(found)
    }
  })

  it("does so for one-time codes too", async () => {
    await openPage(AuthenticatorScreen, {
      totps: [
        totp("GitHub", { account: "zoë@example.com" }),
        totp("AWS", { secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" }),
      ],
    })
    for (const [q, found] of [
      ["zoe github", ["GitHub"]],
      ["GEZDGNBV", []],
    ] as const) {
      await search("Search one-time codes", q)
      await waitFor(() => expect(titles()).toEqual(found))
      expect(await inPalette("totps", q)).toEqual(found)
    }
  })
})

describe("a long list", () => {
  const credentials = Array.from({ length: 30 }, (_, i) =>
    credential(`Site ${String(i).padStart(2, "0")}`, {
      tags: i === 29 ? ["last"] : [],
      updated_at: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}T00:00:00Z`,
    })
  )
  const next = () =>
    fireEvent.click(screen.getAllByRole("button", { name: /^next/i })[0])

  it("draws one page, searches all of it and starts over at page 1", async () => {
    const { vault } = await openPage(CredentialsScreen, { credentials })
    expect(titles()).toHaveLength(12)
    next()
    next()
    expect(titles()[0]).toBe("Site 24")
    // Neither the page nor a search is told to the address.
    expect(window.location.search).toBe("")

    // A save and a delete leave the page where it is.
    await act(() =>
      vault().upsertCredential({ ...credentials[25], notes: "x" })
    )
    expect(titles()[0]).toBe("Site 24")
    await act(async () => {
      await vault().deleteCredentials(["Site 25"])
    })
    expect(titles()).toEqual([24, 26, 27, 28, 29].map((n) => `Site ${n}`))

    await search("Search credentials", "site")
    expect(titles()[0]).toBe("Site 00")
    await search("Search credentials", "last")
    expect(titles()).toEqual(["Site 29"])
    expect(window.location.search).toBe("")
  })

  it("starts at page 1 when the page is opened again by a link", async () => {
    await openPage(CredentialsScreen, { credentials })
    next()
    expect(titles()[0]).toBe("Site 12")
    act(() => onRouterTransitionStart("/credentials", "push"))
    expect(titles()[0]).toBe("Site 00")
  })

  it("does not take the opening order for a choice", async () => {
    await openPage(CredentialsScreen, { credentials })
    const pill = () =>
      document
        .getElementById("cred-sort")!
        .closest("[data-slot=filter-field]") as HTMLElement
    expect(pill().dataset.active).toBeUndefined()
    expect(pill().textContent).toMatch(/^(Sort)+$/)
    act(() =>
      window.history.replaceState(null, "", "/credentials?sort=updated")
    )
    cleanup()
    await openPage(CredentialsScreen, { credentials })
    expect(pill().dataset.active).toBe("true")
    expect(pill().textContent).toContain("Recently updated")
    fireEvent.click(screen.getByRole("button", { name: /clear sort/i }))
    expect(window.location.search).toBe("")
  })
})

describe("cards", () => {
  it("have the same rows, whatever an entry holds", async () => {
    await openPage(CredentialsScreen, {
      credentials: [
        credential("Bare", { username: "" }),
        credential("Full", { tags: ["work"], notes: "note" }),
      ],
    })
    const [bare, full] = document.querySelectorAll("[data-slot=card]")
    for (const card of [bare, full]) {
      expect(card.textContent).toContain("Username")
      expect(card.querySelector("[data-slot=entry-foot]")).not.toBeNull()
    }
    expect(bare.textContent).toContain("Username\u2014")
    expect(screen.queryByLabelText("Copy Bare username")).toBeNull()
    expect(screen.getByLabelText("Copy Full username")).toBeTruthy()
  })

  it("write eight digits so that nobody reads days", async () => {
    await openPage(AuthenticatorScreen, {
      totps: [totp("Eight", { digits: 8, period: 60 }), totp("Six")],
    })
    const [eight, six] = document.querySelectorAll("[data-slot=entry-foot]")
    expect(eight.textContent).toBe("8 digits \u00b7 60s")
    expect(six.textContent).toBe("")
    const [hit] = await getPaletteSearches()
      .find((s) => s.id === "totps")!
      .search("eight", new AbortController().signal)
    expect(hit.detail).toBe("8 digits \u00b7 60s")
  })
})

describe("dialogs", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  it("say what is wrong once, without a full stop", async () => {
    await openPage(CredentialsScreen, {
      credentials: [credential("GitHub")],
    })
    fireEvent.click(screen.getByRole("button", { name: "New credential" }))
    const hint = "Use Generate or enter a password"
    expect(screen.getByText(hint)).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Save credential" }))
    await screen.findByText("Enter a title")
    screen.getByText("Enter a password")
    // The error stands in place of the hint.
    expect(screen.queryByText(hint)).toBeNull()
    const url = screen.getByLabelText(/^URL/)
    for (const wrong of [
      "nonsense",
      "ftp://a.example",
      "https://a:b@c.example",
    ]) {
      fireEvent.change(url, { target: { value: wrong } })
      fireEvent.click(screen.getByRole("button", { name: "Save credential" }))
      await waitFor(() => expect(url).toHaveAttribute("aria-invalid", "true"))
      for (const error of document.querySelectorAll("[data-slot=field-error]"))
        expect(error.textContent).not.toMatch(/\.$/)
    }
  })

  it("word a wrong secret key plainly", async () => {
    await openPage(AuthenticatorScreen, { totps: [totp("GitHub")] })
    fireEvent.click(screen.getByRole("button", { name: "New one-time code" }))
    const secret = await screen.findByLabelText(/^Secret key/)
    for (const [typed, reason] of [
      ["", "Enter the secret key"],
      [
        "JBSWY3DPEHPK3PX1",
        "Only the letters A to Z and the digits 2 to 7 are allowed",
      ],
      [
        "JBSWY3DP",
        "The secret key is too short: it needs at least 16 characters",
      ],
      [
        "JBSWY3DPEHPK3PXPA",
        "The secret key is not complete: a character is missing or too many",
      ],
    ]) {
      fireEvent.change(secret, { target: { value: typed } })
      fireEvent.click(
        screen.getByRole("button", { name: "Save one-time code" })
      )
      expect(await screen.findByText(reason)).toBeTruthy()
    }
    fireEvent.change(screen.getByLabelText(/^Import otpauth/), {
      target: { value: "https://a.example" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Parse" }))
    const error = document.querySelector(
      "[data-slot=field]:has([id$=-uri]) [data-slot=field-error]"
    )
    expect(error?.textContent).toMatch(/[^.]$/)
  })
})
