import * as React from "react"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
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
    credential("Bank", { username: "x", notes: "Łódź, Straße 5" }),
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
      ["lodz strasse", ["Bank"]],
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

  it("puts what is called so before what only holds the letters", async () => {
    await openPage(CredentialsScreen, {
      credentials: [credential("DigitalOcean"), credential("My GitLab")],
    })
    await search("Search credentials", "git")
    expect(titles()).toEqual(["My GitLab", "DigitalOcean"])
    expect(await inPalette("credentials", "git")).toEqual(titles())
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

  it("is sorted in the kit's words, and by nothing when it opens", async () => {
    await openPage(CredentialsScreen, { credentials })
    const sort = () =>
      document.querySelector<HTMLElement>(
        "[data-slot=table-mobile-controls] [data-slot=filter-field]"
      )!
    expect(sort().dataset.active).toBeUndefined()
    fireEvent.click(sort().querySelector("button")!)
    const options = await screen.findAllByRole("option")
    expect(options.map((o) => o.textContent)).toEqual([
      "Default",
      "Title (A\u2013Z)",
      "Title (Z\u2013A)",
      "Updated (newest)",
      "Updated (oldest)",
    ])
    fireEvent.click(options[3])
    await waitFor(() => expect(titles()[0]).toBe("Site 27"))
    expect(window.location.search).toBe("")
    // Opened afresh it is in its own order again.
    act(() => onRouterTransitionStart("/credentials", "push"))
    expect(titles()[0]).toBe("Site 00")
    expect(sort().dataset.active).toBeUndefined()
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
      expect(card.querySelector("[data-slot=entry-band]")).not.toBeNull()
      expect(card.querySelector("[data-slot=fact-line]")).not.toBeNull()
      expect(
        card.querySelector("[data-slot=entry-foot] > .grid")!.children
      ).toHaveLength(3)
    }
    expect(bare.textContent).toContain("No username")
    expect(screen.queryByLabelText("Copy Bare username")).toBeNull()
    expect(screen.getByLabelText("Copy Full username")).toBeTruthy()
  })

  it("say so when there is no password, with nothing to press", async () => {
    await openPage(CredentialsScreen, {
      credentials: [credential("Bare", { password: "" }), credential("Full")],
    })
    const [bare, full] = document.querySelectorAll("[data-slot=card]")
    expect(bare.textContent).toContain("No password")
    expect(full.textContent).not.toContain("No password")
    expect(screen.queryByLabelText(/Bare password/)).toBeNull()
    expect(screen.getAllByLabelText(/Full password/)).toHaveLength(2)
  })

  it("warn of a weak or reused password, and never of a missing one", async () => {
    const good = "kV9!x18#Lq7z@Wm4$Tp"
    await openPage(CredentialsScreen, {
      credentials: [
        credential("A", { password: good }),
        credential("B", { password: "hunter2" }),
        credential("C", { password: `${good}2` }),
        credential("D", { password: `${good}2` }),
        credential("E", { password: "" }),
        credential("F", { password: "" }),
        credential("G", { password: "hunter3" }),
        credential("H", { password: "hunter3" }),
      ],
    })
    expect(
      [...document.querySelectorAll("[data-slot=card]")].map(
        (card) => card.querySelector(".text-warn-label")?.textContent ?? null
      )
    ).toEqual([
      null,
      "Weak password",
      "Reused password",
      "Reused password",
      null,
      null,
      // Both, so what Settings counts can be found here.
      "Weak, reused",
      "Weak, reused",
    ])
  })

  it("show a password in place of the tags, and take it back", async () => {
    const password = "kV9!x18#Lq7z@Wm4$Tp"
    await openPage(CredentialsScreen, {
      credentials: [
        credential("Mail", { username: "alice-36", password, tags: ["work"] }),
      ],
    })
    const card = document.querySelector("[data-slot=card]")!
    expect(card.textContent).not.toContain(password)
    fireEvent.click(screen.getByLabelText("Show Mail password"))
    expect(card.textContent).toContain(`${password}15s`)
    expect(card.textContent).not.toContain("work")
    // Who it belongs to stays: both are read together.
    expect(card.textContent).toContain("alice-36")
    fireEvent.click(screen.getByLabelText("Hide Mail password"))
    expect(card.textContent).not.toContain(password)
    expect(card.textContent).toContain("work")
  })

  it("let a screen reader read the username and the codes, never the password", async () => {
    const { unmount } = await openPage(CredentialsScreen, {
      credentials: [credential("Mail", { username: "alice-36" })],
    })
    const copy = (name: string) => screen.getByRole("button", { name })
    expect(copy("Copy Mail username")).toHaveAccessibleDescription("alice-36")
    expect(copy("Copy Mail password")).not.toHaveAccessibleDescription()
    unmount()
    await openPage(AuthenticatorScreen, {
      totps: [totp("Mail", { account: "" })],
    })
    await waitFor(() =>
      expect(copy("Copy Mail code")).toHaveAccessibleDescription(
        /^\d{3} ?\d{3}$/
      )
    )
    expect(copy("Copy next Mail code")).toHaveAccessibleDescription(
      /^\d{3} ?\d{3}$/
    )
  })

  it("hand the focus on when one is deleted", async () => {
    await openPage(CredentialsScreen, {
      credentials: ["A", "B", "C"].map((id) => credential(id)),
    })
    const actions = (id: string) =>
      screen.getByRole("button", { name: `Actions for ${id}` })
    const drop = async (id: string) => {
      actions(id).focus()
      fireEvent.click(actions(id))
      fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }))
      await waitFor(() =>
        expect(titles().filter((title) => title === id)).toEqual([])
      )
    }
    await drop("B")
    await waitFor(() => expect(actions("C")).toHaveFocus())
    await drop("C")
    await waitFor(() => expect(actions("A")).toHaveFocus())
    await drop("A")
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "New credential" })[0]
      ).toHaveFocus()
    )
  })

  it("write eight digits so that nobody reads days", async () => {
    await openPage(AuthenticatorScreen, {
      totps: [totp("Eight", { digits: 8, period: 60 }), totp("Six")],
    })
    const [eight, six] = document.querySelectorAll("[data-slot=card]")
    const note = (card: Element) =>
      card.querySelector("[data-slot=entry-note]")?.textContent
    expect(note(eight)).toBe("8 digits \u00b7 60s")
    expect(note(six)).toBeUndefined()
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

  it("save an entry that came without a password, and a URL without https", async () => {
    await openPage(CredentialsScreen, {
      credentials: [credential("Bare", { password: "" })],
    })
    fireEvent.click(screen.getByRole("button", { name: "Actions for Bare" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Edit" }))
    fireEvent.change(await screen.findByLabelText(/^URL/), {
      target: { value: "github.com/login" },
    })
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(
      screen.getByRole("link", { name: "Open github.com in new tab" })
    ).toHaveAttribute("href", "https://github.com/login")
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
  })

  it("call a setup link by one name and say what to do about a wrong one", async () => {
    const expert = /\bURI|TOTP|HOTP|Base32|pars/i
    await openPage(AuthenticatorScreen, { totps: [totp("GitHub")] })
    fireEvent.click(screen.getByRole("button", { name: "New one-time code" }))
    const link = await screen.findByLabelText(/^Setup link/)
    const ok = "otpauth://totp/A:b?secret=JBSWY3DPEHPK3PXP"
    for (const [typed, reason] of [
      ["nonsense", /not a setup link/],
      ["https://a.example", /starts with otpauth:/],
      ["otpauth://hotp/x", /codes that change with time/],
      ["otpauth://totp/x", /secret key .* missing/],
      ["otpauth://totp/x?secret=1", /secret key .* not complete/],
      ["otpauth://totp/x?secret=JBSWY3DP", /secret key .* not complete/],
      [`${ok}#x`, /damaged/],
      [`${ok}&algorithm=MD5`, /SHA-256/],
      [`${ok}&digits=7`, /6 or 8 digits/],
      [`${ok}&period=5`, /15 to 120 seconds/],
    ] as const) {
      fireEvent.change(link, { target: { value: typed } })
      fireEvent.click(screen.getByRole("button", { name: "Fill in" }))
      const error = link
        .closest("[data-slot=field]")!
        .querySelector("[data-slot=field-error]")!.textContent!
      expect(error, typed).toMatch(reason)
      expect(error).toMatch(/Copy|Ask/)
      expect(error).not.toMatch(/\.$/)
      expect(document.body.textContent).not.toMatch(expert)
    }
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await screen.findByText("1 change is lost: Setup link.")
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }))
    fireEvent.change(link, { target: { value: ok } })
    fireEvent.click(screen.getByRole("button", { name: "Fill in" }))
    expect(screen.getByLabelText("Issuer")).toHaveValue("A")
    // A secret key put here is taken as one.
    fireEvent.change(screen.getByLabelText("Issuer"), { target: { value: "" } })
    fireEvent.change(link, { target: { value: "gezd gnbv gy3t qojq" } })
    fireEvent.keyDown(link, { key: "Enter" })
    expect(screen.getByLabelText("Secret key")).toHaveValue(
      "gezd gnbv gy3t qojq"
    )
    expect(link).toHaveValue("")
    expect(screen.getByLabelText("Issuer")).toHaveFocus()
  })
})
