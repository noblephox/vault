import * as React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Toaster, toast } from "@/components/ui/toast"
import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialsScreen } from "@/app/(vault)/_components/credentials-screen"
import { SettingsScreen } from "@/app/(vault)/_components/settings-screen"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"

import { ApiError } from "@/lib/api"
import { describeVaultError } from "@/lib/vault-store"

import { credential, fakeServer, lost, totp } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/credentials",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

const AIRLINE = credential("Airline", { password: "old-password-1" })
/** A button is out of reach for a moment after its last work. */
async function press(name: string | RegExp) {
  const button = () => screen.getAllByRole("button", { name })[0]
  await waitFor(() => {
    expect(button()).toBeEnabled()
    expect(button()).not.toHaveAttribute("aria-disabled", "true")
  })
  fireEvent.click(button())
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const page = () => document.body.textContent ?? ""
const reads = (text: string | RegExp) =>
  waitFor(() => expect(page()).toMatch(text), { timeout: 3000 })
async function menu(entry: string, item: string) {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${entry}` }))
  fireEvent.click(await screen.findByRole("menuitem", { name: item }))
}
const show = (server: ReturnType<typeof fakeServer>, node: React.ReactNode) =>
  unlocked(server, node, <VaultGate />)

beforeEach(() => {
  window.history.replaceState(null, "", "/credentials")
  render(<Toaster />)
})
afterEach(async () => {
  act(() => toast.close())
  await act(() => new Promise((r) => setTimeout(r, 20)))
  vi.restoreAllMocks()
})

describe("a save without an answer (T5)", () => {
  it("is found on the server and shown as saved, once", async () => {
    const server = fakeServer()
    await show(server, <CredentialsScreen />)
    await press("New credential")
    type("Title", "Lost1")
    type("Password", "pw-1234567")
    server.faults.push("answer-lost")
    await press("Save credential")
    await reads("Saved credential")
    expect(server.payload.credentials).toHaveLength(1)
    expect(page()).not.toMatch(/elsewhere|not known/)
  })

  it("makes one entry over all tries, with what was typed since", async () => {
    const server = fakeServer()
    await show(server, <CredentialsScreen />)
    await press("New credential")
    type("Title", "Lost1")
    type("Password", "pw-1234567")
    // Stored, and then the server is out of reach.
    const update = vi.mocked((await import("@/lib/vault-api")).vaultApi.update)
    const store = update.getMockImplementation()!
    update.mockImplementationOnce(async (sent) => {
      server.faults.push("answer-lost")
      try {
        return await store(sent)
      } finally {
        server.down = true
      }
    })
    await press("Save credential")
    await reads(/not known whether this was saved/)
    expect(server.version).toBe(4)

    type(/^Notes/, "typed later")
    server.down = false
    await press("Save credential")
    await reads("Saved credential")
    expect(server.payload.credentials).toMatchObject([
      { title: "Lost1", notes: "typed later" },
    ])
    expect(page()).not.toMatch(/vault changed/i)
  })

  it("says so when the server never got it, and keeps the text", async () => {
    const server = fakeServer()
    await show(server, <CredentialsScreen />)
    await press("New credential")
    type("Title", "Lost1")
    type("Password", "pw-1234567")
    server.faults.push("request-lost")
    await press("Save credential")
    await reads("The connection broke before this was saved. Try again.")
    expect(screen.getByLabelText("Title")).toHaveValue("Lost1")
  })

  it("shows the server's own words when its disk is full, and keeps the text", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "long typed text")
    const full =
      "The server's disk is full. The change was not saved. Free some space on the server, then try again."
    server.faults.push("disk-full")
    await press("Save")
    await reads(full)
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("long typed text")
    // The server has said it all: nothing is asked.
    expect(server.calls.at(-1)).toBe("update")
    await press("Save")
    await reads("Saved credential")
    expect(server.payload.credentials[0].notes).toBe("long typed text")
  })

  it("still calls a real change from elsewhere a conflict", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    const { vault } = await show(server, <CredentialsScreen />)
    server.elsewhere(() => ({ credentials: [] }))
    server.faults.push("request-lost")
    await act(async () => {
      await expect(
        vault().updatePreferences({
          auto_lock_minutes: 5,
          clipboard_clear_seconds: 5,
        })
      ).rejects.toMatchObject({ status: 409 })
    })
    expect(server.version).toBe(4)
  })
})

describe("a 401 while saving (T3, S8)", () => {
  it("keeps the vault and the text when only the sign-in has ended", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "long typed text")
    server.signedOut = true
    await press("Save")
    await reads(/Not saved\. What you typed is still here\./)
    await reads(/Your session has ended\. Sign in again, then save\./)
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("long typed text")
    server.signedOut = false
    await press("Save")
    await reads("Saved credential")
    expect(server.payload.credentials[0].notes).toBe("long typed text")
  })

  it("keeps the vault when only the save was refused and nothing changed", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "long typed text")
    server.faults = ["refused"]
    await press("Save")
    await reads(/Not saved\. What you typed is still here\./)
    expect(page()).not.toMatch(/The passphrase was changed/)
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("long typed text")
    await press("Save")
    await reads("Saved credential")
  })

  it("locks with the reason when the passphrase was changed elsewhere", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    const { unlock } = await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "long typed text")
    server.rekeyElsewhere("newpass")
    await press("Save")
    await reads(/The passphrase was changed or the vault was reset/)
    await reads(/Your last change was not saved\./)
    expect(page()).not.toMatch(/Airline|long typed text/)

    // A failed try does not take the reason away; opening does.
    type("Passphrase", "master")
    await press("Unlock vault")
    await reads(/Wrong passphrase/)
    await reads(/The passphrase was changed or the vault was reset/)
    await unlock("newpass")
    expect(page()).not.toMatch(/The passphrase was changed/)
  })
})

describe("a passphrase change without an answer (T4, S2)", () => {
  const rotate = async (server: ReturnType<typeof fakeServer>) => {
    const shown = await show(server, <SettingsScreen />)
    type("Current passphrase", "master")
    type("New passphrase", "quiet river stone")
    type("Confirm new passphrase", "quiet river stone")
    return shown
  }

  it("is told as done when the server has the new one", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    const { vault, unlock } = await rotate(server)
    server.faults.push("answer-lost")
    await press("Change passphrase")
    await reads("Changed the passphrase")
    expect(page()).not.toMatch(/failed/)
    act(() => vault().lockVault())
    await unlock("quiet river stone")
    expect(vault().payload!.credentials).toHaveLength(1)
  })

  it("says that the old one still works when nothing was changed", async () => {
    const server = fakeServer()
    await rotate(server)
    server.faults.push("request-lost")
    await press("Change passphrase")
    await reads("Passphrase not changed")
    await reads(/Your old passphrase still works/)
  })

  it("says to keep both when nobody can tell, and looks before it sends again", async () => {
    const server = fakeServer()
    await rotate(server)
    const { vaultApi } = await import("@/lib/vault-api")
    const rekey = vi.mocked(vaultApi.rekey)
    const store = rekey.getMockImplementation()!
    rekey.mockImplementationOnce(async (sent) => {
      server.faults.push("answer-lost")
      try {
        return await store(sent)
      } finally {
        server.down = true
      }
    })
    await press("Change passphrase")
    await reads("Not known whether the passphrase changed")
    await reads(/keep both\. Try the new one first/)
    server.down = false
    await press("Change passphrase")
    await reads("Changed the passphrase")
    expect(server.calls.filter((c) => c === "rekey")).toHaveLength(1)
  })
})

describe("a lock while a passphrase change is still open (R3)", () => {
  /** Locked with the change open; `stored`: the server did it. */
  const lockedOpen = async (stored: boolean) => {
    const server = fakeServer()
    const shown = await show(server, <SettingsScreen />)
    type("Current passphrase", "master")
    type("New passphrase", "quiet river stone")
    type("Confirm new passphrase", "quiet river stone")
    const { vaultApi } = await import("@/lib/vault-api")
    const rekey = vi.mocked(vaultApi.rekey)
    const store = rekey.getMockImplementation()!
    rekey.mockImplementationOnce(async (sent) => {
      if (stored) await store(sent)
      server.down = true
      throw lost()
    })
    await press("Change passphrase")
    await reads("Not known whether the passphrase changed")
    return { server, ...shown }
  }

  it("says that either may be right, then which one is", async () => {
    const { server, vault, unlock } = await lockedOpen(true)
    act(() => vault().lockVault())
    await reads(/Either passphrase may be the right one now\. Try the new one/)
    server.down = false
    await act(() =>
      vault()
        .unlockVault("master")
        .then(
          () => expect.fail("opened"),
          () => undefined
        )
    )
    await reads("Your passphrase was changed. Unlock with the new one.")
    expect(page()).not.toMatch(/Either passphrase/)
    await unlock("quiet river stone")
    act(() => vault().lockVault())
    expect(page()).not.toMatch(/passphrase was changed/)
  })

  it.each([
    [true, "Your passphrase was changed. Unlock with the new one."],
    [false, "Your passphrase was not changed. Unlock with the old one."],
  ])("asks at the lock (stored: %s)", async (stored, words) => {
    const { server, vault } = await lockedOpen(stored)
    server.down = false
    act(() => vault().lockVault())
    await reads(words)
  })

  it("does not say so when a third passphrase is in force", async () => {
    const { server, vault } = await lockedOpen(false)
    server.down = false
    server.rekeyElsewhere()
    act(() => vault().lockVault())
    await reads("Vault changed somewhere else")
    expect(page()).not.toMatch(/Either passphrase|the old one/)
  })
})

describe("the server is away (N8)", () => {
  it("speaks of the server, and clears the passphrase of blame", async () => {
    const server = fakeServer()
    const { vault } = await show(server, <p>open</p>)
    act(() => vault().lockVault())
    const { vaultApi } = await import("@/lib/vault-api")
    const { ApiError } = await import("@/lib/api")
    vi.mocked(vaultApi.status).mockRejectedValue(
      new ApiError(502, "The backend is unreachable.")
    )
    type("Passphrase", "master")
    fireEvent.submit(screen.getByLabelText("Passphrase").closest("form")!)
    await reads(
      "The server does not answer, so your passphrase was not checked."
    )
    vi.mocked(vaultApi.status).mockRejectedValueOnce(new ApiError(408, "slow"))
    await act(() => vault().refreshStatus())
    expect(vault().statusError).toBe(
      "The server took too long to answer. Try again, or check the server."
    )
    await act(() => vault().refreshStatus())
    expect(vault().statusError).toBe(
      "The server is down or failing. Try again, or check the server."
    )
    expect(page()).not.toMatch(/backend/i)
  })

  it("does the same where a question shows the reason itself", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    const { vaultApi } = await import("@/lib/vault-api")
    const { ApiError } = await import("@/lib/api")
    vi.mocked(vaultApi.update).mockRejectedValue(
      new ApiError(502, "The backend is unreachable.")
    )
    await menu("Airline", "Delete")
    const ask = screen.queryByRole("alertdialog")
    if (ask) await press("Delete")
    await reads(/The server had a problem, so this was not saved\./)
    expect(page()).not.toMatch(/backend/i)
  })
})

describe("a change nobody could tell about", () => {
  it("is asked about until the server tells", async () => {
    const server = fakeServer()
    const { vault } = await show(server, <SettingsScreen />)
    type("Current passphrase", "master")
    type("New passphrase", "quiet river stone")
    type("Confirm new passphrase", "quiet river stone")
    const { vaultApi } = await import("@/lib/vault-api")
    vi.mocked(vaultApi.rekey).mockImplementationOnce(async () => {
      server.down = true
      throw lost()
    })
    await press("Change passphrase")
    await reads("Not known whether the passphrase changed")
    server.down = false
    window.dispatchEvent(new Event("online"))
    await reads("Your passphrase was not changed")
    await reads("Passphrase not changed")
    expect(page()).not.toMatch(/Not known whether/)
    // Known by now: the lock speaks of the typed text only.
    act(() => vault().lockVault())
    await reads("What you typed was not saved and is gone.")
  })
})

describe("two browsers (T2)", () => {
  it("keeps the other side's password when only the notes were typed here", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "from B")
    server.elsewhere((now) => ({
      credentials: [{ ...now.credentials[0], password: "changed-by-A" }],
    }))
    await press("Save")
    await reads("so this was not saved. Reload the latest version")
    // Told once, in the form.
    expect(page()).not.toMatch(/Vault changed somewhere else/)
    await press("Reload latest")
    await waitFor(() =>
      expect(screen.getByLabelText("Password")).toHaveValue("changed-by-A")
    )
    expect(screen.queryByText(/changed somewhere else/)).toBeNull()
    await press("Save")
    await reads("Saved credential")
    expect(server.payload.credentials[0]).toMatchObject({
      password: "changed-by-A",
      notes: "from B",
    })
  })

  it("says before saving that a field was changed on both sides", async () => {
    const server = fakeServer({ totps: [totp("Beta", { notes: "old" })] })
    await show(server, <AuthenticatorScreen />)
    await menu("Beta (me@example.com)", "Edit")
    type(/^Notes/, "mine")
    server.elsewhere((now) => ({
      totps: [{ ...now.totps[0], notes: "theirs", period: 60 }],
    }))
    await press("Save")
    await reads("so this was not saved. Reload the latest version")
    // Told once, in the form.
    expect(page()).not.toMatch(/Vault changed somewhere else/)
    await press("Reload latest")
    await reads("Also changed somewhere else: Notes")
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("mine")
    await press("Save")
    await reads("Saved one-time code")
    expect(server.payload.totps[0]).toMatchObject({ notes: "mine", period: 60 })
  })

  it("says that an entry was deleted elsewhere, and saving adds it again", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "mine")
    server.elsewhere(() => ({ credentials: [] }))
    await press("Save")
    await reads("so this was not saved. Reload the latest version")
    // Told once, in the form.
    expect(page()).not.toMatch(/Vault changed somewhere else/)
    await press("Reload latest")
    await reads("Deleted somewhere else")
    await press("Save")
    await reads("Saved credential")
    expect(server.payload.credentials).toMatchObject([
      { id: "Airline", notes: "mine", password: "old-password-1" },
    ])
  })

  it("tells of a delete that was refused in the form, with the way out in it", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    server.elsewhere((now) => ({
      credentials: [{ ...now.credentials[0], notes: "theirs" }],
    }))
    await press("Delete")
    await press("Delete credential")
    await reads("so this was not deleted. Reload the latest version")
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(page()).not.toMatch(/Vault changed somewhere else|Deleted/)
    // Reloading that fails says why, and can be tried again.
    server.down = true
    await press("Reload latest")
    await reads("Could not reload the vault.")
    server.down = false
    await press("Reload latest")
    await waitFor(() =>
      expect(screen.getByLabelText(/^Notes/)).toHaveValue("theirs")
    )
    expect(page()).not.toMatch(/Could not reload|was not deleted/)
    await press("Delete")
    await press("Delete credential")
    await reads('Deleted "Airline"')
    expect(server.payload.credentials).toEqual([])
  })

  it("never takes the dialog's own delete or save for somebody else's change", async () => {
    const server = fakeServer({
      credentials: [AIRLINE],
      totps: [totp("Beta")],
    })
    const seen = new Set<string>()
    const look = () => {
      const dialog = document.querySelector("[data-slot=dialog-content]")
      if (!dialog) return
      const foot = dialog.querySelector("[data-slot=dialog-footer]")!
      seen.add(
        [
          /somewhere else/.test(dialog.textContent!) && "elsewhere",
          /Was /.test(dialog.textContent!) && "was",
          ...[...foot.querySelectorAll("button")].map((b) => b.textContent),
        ]
          .filter(Boolean)
          .join()
      )
    }
    const watch = new MutationObserver(look)
    watch.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    })
    const closed = () =>
      waitFor(() =>
        expect(document.querySelector("[data-slot=dialog-content]")).toBeNull()
      )
    const { rerender } = await show(server, <CredentialsScreen />)
    await menu("Airline", "Edit")
    type(/^Notes/, "mine")
    seen.clear()
    await press("Save")
    await reads("Saved credential")
    await closed()
    expect([...seen]).toEqual(["was,Delete,Cancel,Save"])

    rerender(<AuthenticatorScreen />)
    await menu("Beta (me@example.com)", "Edit")
    seen.clear()
    await press("Delete")
    await press("Delete one-time code")
    await reads('Deleted "Beta')
    await closed()
    expect([...seen]).toEqual(["Delete,Cancel,Save"])
    watch.disconnect()
  })

  it("keeps a typed preference and takes the other one from elsewhere", async () => {
    const server = fakeServer()
    const { vault } = await show(server, <SettingsScreen />)
    const lock = screen.getByLabelText("Lock after")
    fireEvent.change(lock, { target: { value: "20" } })
    fireEvent.blur(lock)
    server.elsewhere(() => ({
      settings: { auto_lock_minutes: 15, clipboard_clear_seconds: 90 },
    }))
    await act(() => vault().reloadVault())
    await press("Save preferences")
    await reads("Saved preferences")
    expect(server.payload.settings).toEqual({
      auto_lock_minutes: 20,
      clipboard_clear_seconds: 90,
    })
  })
})

describe("Undo and late answers (E2, G5)", () => {
  it("never says Restored for an undo that failed, and tries again on the latest version", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    await show(server, <CredentialsScreen />)
    await menu("Airline", "Delete")
    await reads('Deleted "Airline"')
    server.elsewhere(() => ({ credentials: [credential("Bank")] }))
    await press("Undo")
    await reads('Could not restore "Airline"')
    await reads(/Try again to restore it in the latest version/)
    expect(page()).not.toMatch(/Restored|Vault changed/)
    await press("Try again")
    await reads('Restored "Airline"')
    expect(server.payload.credentials.map((c) => c.id).sort()).toEqual([
      "Airline",
      "Bank",
    ])
    expect(server.payload.credentials.find((c) => c.id === "Airline")).toEqual(
      AIRLINE
    )
  })

  it("offers no second try when the outcome is unknown", async () => {
    const server = fakeServer({ totps: [totp("Beta")] })
    await show(server, <AuthenticatorScreen />)
    await menu("Beta (me@example.com)", "Delete")
    await reads('Deleted "Beta')
    server.down = true
    await press("Undo")
    await reads('Could not restore "Beta')
    await reads(/Vault keeps asking/)
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(page()).not.toMatch(/Restored "/)
  })

  it("names nothing on the lock screen, whatever was still running", async () => {
    const { vaultApi } = await import("@/lib/vault-api")
    const server = fakeServer({ credentials: [AIRLINE] })
    const { vault, unlock } = await show(server, <CredentialsScreen />)
    const update = vi.mocked(vaultApi.update)
    const store = update.getMockImplementation()!
    let go = () => {}
    const held = () =>
      update.mockImplementationOnce(async (sent) => {
        await new Promise<void>((resolve) => (go = resolve))
        return store(sent)
      })

    held()
    await menu("Airline", "Delete")
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    act(() => vault().lockVault())
    await act(async () => {
      go()
      await new Promise((r) => setTimeout(r, 450))
    })
    expect(page()).not.toMatch(/Airline|Undo|not saved/)
    // It still counts.
    expect(server.payload.credentials).toEqual([])
    await unlock()
    expect(vault().payload!.credentials).toEqual([])

    // One that fails after the lock is told, without a name.
    await act(() => vault().restoreCredential(AIRLINE))
    held()
    server.elsewhere((now) => now)
    await menu("Airline", "Delete")
    await waitFor(() => expect(update).toHaveBeenCalledTimes(3))
    act(() => vault().lockVault())
    await act(async () => {
      go()
      await new Promise((r) => setTimeout(r, 450))
    })
    await reads("Your last change was not saved.")
    expect(page()).not.toMatch(/Airline|Reload latest/)
  })
})

describe("another browser saved meanwhile (T7)", () => {
  it("exports the server's latest version, and says when it cannot", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    const { vault } = await show(server, <CredentialsScreen />)
    server.elsewhere(() => ({ credentials: [AIRLINE, credential("New")] }))
    let backup = null as Awaited<
      ReturnType<ReturnType<typeof vault>["exportBackup"]>
    >
    await act(async () => {
      backup = await vault().exportBackup()
    })
    expect(backup).toMatchObject({ version: 4, latest: true })
    expect(backup!.json).toContain("New")
    server.down = true
    await act(async () => {
      backup = await vault().exportBackup()
    })
    expect(backup).toMatchObject({ version: 4, latest: false })
  })

  it("loads it when the page is looked at again, but not under typed text", async () => {
    const server = fakeServer({ credentials: [AIRLINE] })
    const { vault } = await show(server, <CredentialsScreen />)
    server.elsewhere(() => ({ credentials: [AIRLINE, credential("New")] }))
    fireEvent.focus(window)
    await waitFor(() => expect(vault().payload!.credentials).toHaveLength(2))

    await menu("Airline", "Edit")
    type(/^Notes/, "typing")
    server.elsewhere(() => ({ credentials: [AIRLINE] }))
    fireEvent.focus(window)
    await reads("Vault changed somewhere else")
    expect(vault().payload!.credentials).toHaveLength(2)
    expect(screen.getByLabelText(/^Notes/)).toHaveValue("typing")
    expect(server.calls.filter((c) => c === "unlock")).toHaveLength(2)
  })

  // The other way round: "Your old passphrase still works" would send away
  // the only one that opens the vault.
  it("never says of a change that was made that it was not", async () => {
    const server = fakeServer()
    await show(server, <SettingsScreen />)
    type("Current passphrase", "master")
    type("New passphrase", "quiet river stone")
    type("Confirm new passphrase", "quiet river stone")
    const { vaultApi } = await import("@/lib/vault-api")
    const rekey = vi.mocked(vaultApi.rekey)
    const store = rekey.getMockImplementation()!
    rekey.mockImplementationOnce(async (sent) => {
      await store(sent)
      server.down = true
      throw lost()
    })
    await press("Change passphrase")
    await reads("Not known whether the passphrase changed")
    server.down = false
    window.dispatchEvent(new Event("online"))
    await reads("Changed the passphrase")
    expect(page()).not.toMatch(/not changed|old passphrase still works/)
    expect(screen.getByLabelText("New passphrase")).toHaveValue("")
  })
})

it("says in plain words that the vault is full", () => {
  const words = describeVaultError(
    new ApiError(
      413,
      "encrypted_blob exceeds maximum allowed size (8388608 bytes)."
    )
  )
  expect(words).toBe(
    "The vault is full, so this was not saved. Shorten long notes or delete entries, then try again."
  )
})
