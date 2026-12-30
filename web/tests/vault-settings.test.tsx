import * as React from "react"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SettingsScreen } from "@/app/(vault)/_components/settings-screen"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"
import { Toaster, toast } from "@/components/ui/toast"
import { askBeforeLeaving } from "@/components/kit/leave-guard"
import * as cipher from "@/lib/crypto/cipher"
import { toBase64Url } from "@/lib/crypto/encoding"
import { NewerVaultError, parseVaultPayload } from "@/lib/crypto/vault-schema"
import { MAX_BODY_BYTES, vaultApi } from "@/lib/vault-api"
import { readBackup } from "@/lib/vault-backup"
import { describeVaultError } from "@/lib/vault-store"

import { credential, fakeServer } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const AT = "2026-12-20T09:30:00Z"
const PLAIN =
  /\b(kdf|argon2id|aes|hmac|blob|gate|rotat\w*|proof|revisions?|seed|totp|2fa|zero-knowledge|mib|passes|encrypted payload)\b/i
const page = () => document.body.textContent ?? ""
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

/** Settings of a vault with this many snapshots. */
async function settings(snapshots: number) {
  const server = fakeServer({ credentials: [credential("Airline")] })
  const answer = vi.mocked(vaultApi.unlock).getMockImplementation()!
  vi.mocked(vaultApi.unlock).mockImplementation(async (...sent) => ({
    ...(await answer(...sent)),
    revisions: Array.from({ length: snapshots }, (_, i) => ({
      id: i + 1,
      version: snapshots - i,
      blob_bytes: 400,
      created_at: AT,
    })),
  }))
  const shown = await unlocked(server, <SettingsScreen />, <VaultGate />)
  return { server, ...shown }
}
const fill = (now: string, next: string) => {
  type("Current passphrase", now)
  type("New passphrase", next)
  type("Confirm new passphrase", next)
}
const change = () =>
  fireEvent.click(screen.getByRole("button", { name: "Change passphrase" }))

const file = (over: Record<string, unknown> = {}) => ({
  format: "noblephox-vault-backup-v1",
  exported_at: AT,
  version: 7,
  kdf_salt: toBase64Url(new Uint8Array(32).fill(5)),
  kdf_params: {
    algorithm: "argon2id",
    memory_kib: 65_536,
    iterations: 8,
    parallelism: 1,
  },
  encrypted_blob: toBase64Url(new Uint8Array(60).fill(7)),
  ...over,
})

beforeEach(() => {
  render(<Toaster />)
})
afterEach(async () => {
  act(() => toast.close())
  await act(() => new Promise((r) => setTimeout(r, 20)))
  vi.restoreAllMocks()
})

describe("snapshots (S1, S4, S6)", () => {
  it("says that only the latest stay, and what a restore takes away", async () => {
    await settings(2)
    expect(page()).toContain("Only the latest are kept")
    fireEvent.click(screen.getAllByRole("button", { name: "Restore snapshot v2" })[0])
    const ask = await screen.findByRole("alertdialog")
    expect(ask).toHaveTextContent("Restore snapshot v2?")
    expect(ask).toHaveTextContent("It is from 20 Dec 09:30 UTC.")
    expect(ask).toHaveTextContent(
      /added or changed since then leaves the vault/
    )
    expect(ask).toHaveTextContent(/preferences too/)
    expect(ask).toHaveTextContent(
      "The vault as it is now is kept as a snapshot"
    )
  })

  it("asks before a new passphrase deletes them", async () => {
    const { server } = await settings(2)
    fill("master", "quiet river stone")
    change()
    const ask = await screen.findByRole("alertdialog")
    expect(ask).toHaveTextContent("Change the passphrase?")
    expect(ask).toHaveTextContent("This also deletes 2 snapshots for good.")
    expect(server.calls).not.toContain("rekey")
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(server.calls).not.toContain("rekey")
    expect(screen.getByLabelText("New passphrase")).toHaveValue(
      "quiet river stone"
    )
  })

  it("asks nothing when there are none", async () => {
    const { server } = await settings(0)
    fill("master", "quiet river stone")
    change()
    await waitFor(() => expect(server.calls).toContain("rekey"))
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("speaks of the protection when the passphrase stays, and refuses a change of nothing", async () => {
    const { server } = await settings(1)
    fill("master passphrase", "master passphrase")
    change()
    expect(page()).toContain("Same as the current passphrase")
    expect(screen.queryByRole("alertdialog")).toBeNull()

    fireEvent.click(
      screen.getByRole("combobox", { name: /Protection against guessing/ })
    )
    const option = await screen.findByRole("option", { name: "Paranoid" })
    fireEvent.pointerDown(option, { pointerType: "mouse" })
    fireEvent.mouseMove(option)
    fireEvent.click(option)
    change()
    const ask = await screen.findByRole("alertdialog")
    expect(ask).toHaveTextContent("Change the protection?")
    expect(ask).toHaveTextContent("This also deletes 1 snapshot for good.")
    expect(ask.textContent).not.toMatch(/passphrase/i)
    expect(server.calls).not.toContain("rekey")
  })
})

describe("backups (S5, S7, S11)", () => {
  const says = (text: string) => {
    try {
      readBackup(text)
    } catch (caught) {
      return describeVaultError(caught)
    }
    return "fine"
  }

  it("is refused for what it is when it is chosen", () => {
    const whole = JSON.stringify(file())
    expect(says(whole)).toBe("fine")
    expect(says("")).toBe("This is not a Vault backup.")
    expect(says('{"a":1}')).toBe("This is not a Vault backup.")
    for (const damaged of [
      whole.slice(0, whole.length / 2),
      JSON.stringify(file({ encrypted_blob: "" })),
      JSON.stringify(file({ encrypted_blob: "AAAA" })),
      JSON.stringify(file({ kdf_salt: undefined })),
      JSON.stringify(file({ kdf_params: { algorithm: "argon2id" } })),
    ])
      expect(says(damaged)).toMatch(/damaged or cut off/)
    expect(
      says(JSON.stringify(file({ format: "noblephox-vault-backup-v2" })))
    ).toMatch(/newer version of Vault/)
  })

  it("blames the passphrase only when it may be wrong", async () => {
    const { vault } = await settings(0)
    const tried = async (failure: Error) => {
      vi.mocked(cipher.decryptVaultPayload).mockRejectedValueOnce(failure)
      return vault()
        .importEncryptedBackup(JSON.stringify(file()), "some passphrase")
        .then(() => "fine", describeVaultError)
    }
    expect(await tried(new Error("Vault decryption failed: wrong key"))).toBe(
      "Wrong passphrase, or the backup is damaged."
    )
    expect(await tried(new NewerVaultError())).toMatch(/newer version of Vault/)
    expect(await tried(new SyntaxError("Unexpected token"))).toBe(
      "This backup is damaged. Try another one."
    )
    vi.mocked(cipher.deriveVaultKeys).mockRejectedValueOnce(
      new Error("KDF worker error")
    )
    expect(
      await vault()
        .importEncryptedBackup(JSON.stringify(file()), "some passphrase")
        .then(() => "fine", describeVaultError)
    ).toMatch(/^This device could not/)
    expect(() => parseVaultPayload({ schema_version: 2 })).toThrow(
      NewerVaultError
    )
  })

  it("names the chosen file once and calls nothing valid", async () => {
    await settings(0)
    expect(page()).toContain(
      "A backup opens only with the passphrase you had when you made it."
    )
    fireEvent.click(screen.getByRole("button", { name: "Import backup" }))
    const dialog = await screen.findByRole("dialog")
    const pick = (name: string, text: string) =>
      fireEvent.change(dialog.querySelector("input[type=file]")!, {
        target: { files: [new File([text], name)] },
      })
    pick("mine.json", JSON.stringify(file()))
    await within(dialog).findByText("mine.json")
    expect(dialog.textContent!.match(/mine\.json/g)).toHaveLength(1)
    expect(dialog).not.toHaveTextContent(/No file chosen|valid|ready/i)
    expect(dialog).toHaveTextContent("The one you had when you made it")
    expect(dialog).toHaveTextContent("v7")
    expect(dialog).toHaveTextContent("20 Dec 09:30 UTC")

    // A vault as large as the way to the server lets through.
    const large = file({ encrypted_blob: "A".repeat(12 * 1024 * 1024) })
    pick("large.json", JSON.stringify(large, null, 2))
    await within(dialog).findByText("large.json", {}, { timeout: 5000 })
    expect(dialog).not.toHaveTextContent(/larger than|damaged/)
    pick("huge.json", "x".repeat(MAX_BODY_BYTES + 1))
    await within(dialog).findByText(
      "This file is larger than 12.1 MB, so it was not read."
    )

    pick("vault.db", "SQLite format 3\0" + "x".repeat(11 * 1024 * 1024))
    await within(dialog).findByText("vault.db")
    expect(dialog).toHaveTextContent(
      /backup of the whole server.*restored on the server.*README/
    )

    pick("cut.json", JSON.stringify(file({ encrypted_blob: "" })))
    await within(dialog).findByText("cut.json")
    expect(dialog).toHaveTextContent(/damaged or cut off/)
    expect(dialog).not.toHaveTextContent("v7")
    // What was refused is not kept.
    expect(within(dialog).getByLabelText("Paste the backup here")).toHaveValue(
      ""
    )
  })
})

describe("plain words (L4, L5, L15)", () => {
  it("are what Settings and the lock screen speak", async () => {
    const { vault } = await settings(2)
    // One small technical value is left for those who look for it.
    expect(page().replace(/Argon2id [^p]*passes \/ p=1/, "")).not.toMatch(PLAIN)
    act(() => vault().lockVault())
    await screen.findByRole("heading", { name: "Unlock vault" })
    expect(page()).not.toMatch(PLAIN)
  })

  it("keeps the lines under the fields in one place", async () => {
    await settings(2)
    change()
    const says = "Enter your current passphrase"
    expect(
      (await screen.findByText(says)).closest("[data-slot=field-error]")
    ).not.toBeNull()
    type("Current passphrase", "m")
    expect(
      screen.getByText(says).closest("[data-slot=field-description]")
    ).not.toBeNull()
    type("Current passphrase", "master")
    type("New passphrase", "short")
    change()
    expect(page().match(/at least 10 characters/g)).toHaveLength(1)
  })
})

describe("a passphrase the browser filled in by itself", () => {
  it("is no change to leave Settings with", async () => {
    await settings(0)
    type("Current passphrase", "master")
    expect(askBeforeLeaving(() => {})).toBe(false)
    type("New passphrase", "some new words")
    let asks = false
    act(() => void (asks = askBeforeLeaving(() => {})))
    expect(asks).toBe(true)
  })

  it.each([
    ["Import backup", "Passphrase of this backup"],
    ["Reset vault", "Current passphrase"],
  ])("is none in %s", async (name, label) => {
    await settings(0)
    fireEvent.click(screen.getAllByRole("button", { name })[0])
    const dialog = await screen.findByRole("dialog")
    fireEvent.change(within(dialog).getByLabelText(label), {
      target: { value: "master" },
    })
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(screen.queryByText("Leave without saving?")).toBeNull()
  })
})
