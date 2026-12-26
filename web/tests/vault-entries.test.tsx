import * as React from "react"
import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { VaultPaletteEffects } from "@/app/(vault)/_components/vault-shell"
import { getPaletteSearches } from "@/lib/commands"
import type { CredentialEntry, TotpEntry } from "@/lib/crypto/vault-schema"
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
