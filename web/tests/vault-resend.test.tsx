import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Toaster, toast } from "@/components/ui/toast"
import { SettingsScreen } from "@/app/(vault)/_components/settings-screen"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"
import * as cipher from "@/lib/crypto/cipher"
import { vaultApi } from "@/lib/vault-api"
import { type VaultContextValue, describeVaultError } from "@/lib/vault-store"

import { type Fault, credential, fakeServer } from "./vault-fake-server"
import { unlocked } from "./vault-unlocked"

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

/*
 * A browser sends a change a second time by itself when the connection breaks
 * before the answer. The page sees only the second answer: 409 for a save, 401
 * for a passphrase change, 404 for a reset, though the first was done.
 */
type Server = ReturnType<typeof fakeServer>
const A = credential("A")
const B = credential("B")
const NEW = "quiet river stone"
const KDF = {
  algorithm: "argon2id",
  memory_kib: 65_536,
  iterations: 8,
  parallelism: 1,
} as const
const page = () => document.body.textContent ?? ""
const reads = (text: string | RegExp) =>
  waitFor(() => expect(page()).toMatch(text), { timeout: 3000 })
const ids = (server: Server) =>
  server.payload.credentials.map((c) => c.id).sort()

async function start() {
  const server = fakeServer({ credentials: [A] })
  server.revisions = []
  const shown = await unlocked(server, <p>open</p>, <VaultGate />)
  // A second version, so that there is a snapshot (id 3, with A in it).
  await act(() => shown.vault().restoreCredential(B))
  return { server, ...shown }
}
/** What the person reads: "done", or why it was not. */
async function tell(work: () => Promise<unknown>): Promise<string> {
  let said = "done"
  await act(async () => {
    await work().catch((err: unknown) => (said = describeVaultError(err)))
  })
  return said
}

const save = (vault: VaultContextValue) => vault.upsertCredential(credential("C"))
const remove = (vault: VaultContextValue) => vault.deleteCredentials(["A"])
const rekey = (vault: VaultContextValue) => vault.rekeyVault("master", NEW, KDF)
const reset = (vault: VaultContextValue) => vault.resetVault("master")
const snapshot = (vault: VaultContextValue) => vault.restoreRevision(3)
const backup = (vault: VaultContextValue) =>
  vault.importEncryptedBackup(
    JSON.stringify({
      format: "noblephox-vault-backup-v1",
      version: 1,
      kdf_salt: "A".repeat(43),
      kdf_params: KDF,
      encrypted_blob: "A".repeat(80),
    }),
    "backup passphrase"
  )
const imported = { ...credential("I") }

beforeEach(() => {
  window.history.replaceState(null, "", "/settings")
  render(<Toaster />)
})
afterEach(async () => {
  act(() => toast.close())
  await act(() => new Promise((r) => setTimeout(r, 20)))
  vi.restoreAllMocks()
})

/** The backup's blob is no blob of the fake server: it opens to `imported`. */
function openBackup() {
  const open = vi.mocked(cipher.decryptVaultPayload)
  const real = open.getMockImplementation()!
  open.mockImplementation(async (key, salt, blob, params) => {
    if (!blob.startsWith("AAAA")) return real(key, salt, blob, params)
    const { createEmptyVaultPayload } = await import("@/lib/crypto/vault-schema")
    return { ...createEmptyVaultPayload(), credentials: [imported] }
  })
}

const CONFLICT = /changed somewhere else, so this was not saved/
const UNKNOWN = /not known whether this was saved/
const ENDED = /Your session has ended/
const REPLACED = /passphrase was changed or the vault was reset somewhere else/

const SAVES = [
  ["save", save, "update", ["A", "B", "C"]],
  ["delete", remove, "update", ["B"]],
  ["restore a snapshot", snapshot, "update", ["A"]],
  ["import", backup, "update", ["I"]],
] as const

describe.each(SAVES)("%s", (_name, work, sent, after) => {
  /** `fault` meets the write itself, not a snapshot that is read before it. */
  const meet = (server: Server, fault: Fault) => {
    const update = vi.mocked(vaultApi[sent])
    const real = update.getMockImplementation()!
    update.mockImplementationOnce((body) => {
      if (fault === "sign-in") server.signedOut = true
      else server.faults.push(fault)
      return real(body)
    })
  }
  beforeEach(() => vi.clearAllMocks())

  it("sent twice: done, and stored once", async () => {
    const { server, vault } = await start()
    openBackup()
    meet(server, "resent")
    expect(await tell(() => work(vault()))).toBe("done")
    expect(ids(server)).toEqual(after)
    expect(server.version).toBe(5)
    expect(vault().meta!.version).toBe(5)
    expect(vault().payload!.credentials.map((c) => c.id).sort()).toEqual(after)
  })

  it("sent twice, and somebody saved on top of it: done, and theirs is shown", async () => {
    const { server, vault } = await start()
    openBackup()
    const update = vi.mocked(vaultApi.update)
    const real = update.getMockImplementation()!
    update.mockImplementationOnce(async (body) => {
      await real(body)
      server.elsewhere((now) => ({
        credentials: [...now.credentials, credential("Theirs")],
      }))
      return real(body)
    })
    expect(await tell(() => work(vault()))).toBe("done")
    expect(ids(server)).toEqual([...after, "Theirs"].sort())
    expect(vault().payload!.credentials.map((c) => c.id)).toContain("Theirs")
  })

  it("a true conflict: told as one, and theirs stays", async () => {
    const { server, vault } = await start()
    openBackup()
    server.elsewhere(() => ({ credentials: [credential("Theirs")] }))
    expect(await tell(() => work(vault()))).toMatch(CONFLICT)
    expect(ids(server)).toEqual(["Theirs"])
    expect(vault().unlocked).toBe(true)
    // Known by now: the lock has no doubt to tell of.
    act(() => vault().lockVault())
    expect(vault().lostWork).toBeNull()
  })

  it("sent twice, then nobody to ask: not known, and found later", async () => {
    const { server, vault } = await start()
    openBackup()
    meet(server, "resent-down")
    expect(await tell(() => work(vault()))).toMatch(UNKNOWN)
    server.down = false
    window.dispatchEvent(new Event("online"))
    await reads("Your last change was saved")
    await waitFor(() =>
      expect(vault().payload!.credentials.map((c) => c.id).sort()).toEqual(
        after
      )
    )
  })

  it("the sign-in ended: said so, the vault stays, and a second try is safe", async () => {
    const { server, vault } = await start()
    openBackup()
    for (const fault of ["sign-in", "resent-signed-out"] as const) {
      const version = server.version
      meet(server, fault)
      expect(await tell(() => work(vault()))).toMatch(ENDED)
      expect(vault().unlocked).toBe(true)
      expect(server.version).toBe(fault === "sign-in" ? version : version + 1)
      server.signedOut = false
    }
    if (work === snapshot) return
    expect(await tell(() => work(vault()))).toBe("done")
    expect(ids(server)).toEqual(after)
  })

  it.each([
    ["another passphrase", (s: Server) => s.rekeyElsewhere()],
    ["no vault", (s: Server) => void (s.initialized = false)],
  ])("%s in force: locks", async (_what, change) => {
    const { server, vault } = await start()
    openBackup()
    change(server)
    expect(await tell(() => work(vault()))).toMatch(REPLACED)
    expect(vault().unlocked).toBe(false)
    expect(vault().lockedReason).toBe("replaced")
  })

  it.each([
    ["sent twice", true, null],
    ["a true conflict", false, "refused"],
  ] as const)("locked meanwhile, %s", async (_what, twice, lost) => {
    const { server, vault } = await start()
    openBackup()
    const decrypted = vi.mocked(cipher.decryptVaultPayload)
    let before = 0
    const update = vi.mocked(vaultApi.update)
    const real = update.getMockImplementation()!
    update.mockImplementationOnce(async (body) => {
      vault().lockVault()
      before = decrypted.mock.calls.length
      if (twice) await real(body)
      else server.elsewhere((now) => now)
      return real(body)
    })
    await tell(() => work(vault()))
    expect(vault().unlocked).toBe(false)
    expect(vault().lostWork).toBe(lost)
    expect(decrypted.mock.calls.length).toBe(before)
  })
})

describe("change the passphrase", () => {
  it("sent twice: done, the new one opens it, and no wrong try is left", async () => {
    const { server, vault, unlock } = await start()
    server.faults.push("resent")
    expect(await tell(() => rekey(vault()))).toBe("done")
    expect(vault().unlocked).toBe(true)
    expect(server.wrong).toBe(0)
    act(() => vault().lockVault())
    await unlock(NEW)
    expect(vault().payload!.credentials).toHaveLength(2)
  })

  it("a wrong current passphrase is told without asking the server", async () => {
    const { server, vault } = await start()
    server.calls = []
    let status = 0
    await act(async () => {
      await vault()
        .rekeyVault("wrong", NEW, KDF)
        .catch((err: { status: number }) => (status = err.status))
    })
    expect(status).toBe(401)
    expect(server.calls).toEqual([])
    expect(server.wrong).toBe(0)
    expect(vault().unlocked).toBe(true)
  })

  it("a true conflict is told as one", async () => {
    const { server, vault } = await start()
    server.elsewhere((now) => now)
    expect(await tell(() => rekey(vault()))).toMatch(CONFLICT)
    expect(vault().unlocked).toBe(true)
  })

  it.each([
    ["another passphrase", (s: Server) => s.rekeyElsewhere()],
    ["no vault", (s: Server) => void (s.initialized = false)],
  ])("%s in force: locks", async (_what, change) => {
    const { server, vault } = await start()
    change(server)
    expect(await tell(() => rekey(vault()))).toMatch(REPLACED)
    expect(vault().lockedReason).toBe("replaced")
  })

  it("sent twice, then nobody to ask: keep both, and found later", async () => {
    const { server, vault } = await start()
    server.faults.push("resent-down")
    expect(await tell(() => rekey(vault()))).toMatch(/keep both/)
    expect(vault().unlocked).toBe(true)
    server.down = false
    window.dispatchEvent(new Event("online"))
    await reads("Changed the passphrase")
  })

  it("the sign-in ended: said so, and the next try finds what was done", async () => {
    const { server, vault } = await start()
    server.faults.push("resent-signed-out")
    expect(await tell(() => rekey(vault()))).toMatch(ENDED)
    expect(await tell(() => save(vault()))).toMatch(ENDED)
    server.signedOut = false
    expect(await tell(() => rekey(vault()))).toBe("done")
    expect(server.version).toBe(5)
  })

  it.each([
    ["sent twice", "resent", "done", null],
    ["not done", "request-lost", /old passphrase still works/, null],
    ["another one", null, REPLACED, "replaced"],
  ] as const)("locked meanwhile, %s", async (_what, fault, said, reason) => {
    const { server, vault } = await start()
    const real = vi.mocked(vaultApi.rekey).getMockImplementation()!
    vi.mocked(vaultApi.rekey).mockImplementationOnce((body) => {
      vault().lockVault("idle")
      if (fault) server.faults.push(fault)
      else server.rekeyElsewhere()
      return real(body)
    })
    expect(await tell(() => rekey(vault()))).toMatch(said)
    expect(vault().unlocked).toBe(false)
    expect(vault().lockedReason).toBe(reason ?? "idle")
  })
})

describe("reset", () => {
  it("sent twice: done, and the page is empty", async () => {
    const { server, vault } = await start()
    server.faults.push("resent")
    expect(await tell(() => reset(vault()))).toBe("done")
    expect(vault().unlocked).toBe(false)
    expect(vault().status).toEqual({ initialized: false })
    expect(vault().lostWork).toBeNull()
  })

  it("sent twice, then nobody to ask: not known", async () => {
    const { server, vault } = await start()
    server.faults.push("resent-down")
    expect(await tell(() => reset(vault()))).toMatch(
      /not known whether the vault was reset/
    )
    server.down = false
    expect(await tell(() => reset(vault()))).toBe("done")
  })

  it("a wrong passphrase is wrong, and costs one try", async () => {
    const { server, vault } = await start()
    let status = 0
    await act(async () => {
      await vault()
        .resetVault("wrong")
        .catch((err: { status: number }) => (status = err.status))
    })
    expect(status).toBe(401)
    expect(server.wrong).toBe(1)
    expect(vault().unlocked).toBe(true)
  })

  it("sent twice, and there is a new vault already: not called wrong", async () => {
    const { server, vault } = await start()
    const real = vi.mocked(vaultApi.reset).getMockImplementation()!
    vi.mocked(vaultApi.reset).mockImplementationOnce(async (proof) => {
      server.rekeyElsewhere()
      return real(proof)
    })
    expect(await tell(() => reset(vault()))).toMatch(
      /changed somewhere else just now/
    )
  })
})

describe("the server has an older vault (S4)", () => {
  async function restored() {
    const { server, ...shown } = await start()
    const old = server.blob
    await act(() => shown.vault().upsertCredential(credential("Newest")))
    server.restore(old)
    return { server, ...shown }
  }
  const has = (vault: () => VaultContextValue) =>
    vault().payload!.credentials.map((c) => c.id).sort()

  it("keeps the newer one, says so once, and loads the older in one press", async () => {
    const { server, vault } = await restored()
    fireEvent.focus(window)
    await reads("The server has an older vault")
    expect(has(vault)).toEqual(["A", "B", "Newest"])
    server.calls = []
    fireEvent(window, new Event("online"))
    await waitFor(() => expect(server.calls).toEqual(["status"]))
    fireEvent.click(screen.getByRole("button", { name: "Load older" }))
    await waitFor(() => expect(has(vault)).toEqual(["A", "B"]))
    // From here on it is the vault like any other.
    expect(await tell(() => save(vault()))).toBe("done")
    expect(ids(server)).toEqual(["A", "B", "C"])
  })

  it("does not save over it, nor load it by Reload latest", async () => {
    const { server, vault } = await restored()
    expect(await tell(() => save(vault()))).toBe(
      "The server has an older vault than this page, so this was not saved."
    )
    expect(await tell(() => vault().reloadVault())).toBe(
      "The server has an older vault than this page, so it was not loaded."
    )
    expect(has(vault)).toEqual(["A", "B", "Newest"])
    expect(ids(server)).toEqual(["A", "B"])
  })

  it("exports the newer one", async () => {
    const { vault } = await restored()
    let made = null as Awaited<ReturnType<VaultContextValue["exportBackup"]>>
    await act(async () => {
      made = await vault().exportBackup()
    })
    expect(made).toMatchObject({ older: true, version: 5 })
    expect(made!.json).toContain("Newest")
    expect(has(vault)).toContain("Newest")
  })

  it("is not taken for older when a device with a slow clock saved", async () => {
    const { server, vault } = await start()
    const held = vault().payload!.updated_at
    vi.spyOn(Date.prototype, "toISOString").mockReturnValueOnce(
      "2020-01-01T00:00:00.000Z"
    )
    expect(await tell(() => save(vault()))).toBe("done")
    expect(Date.parse(server.payload.updated_at)).toBeGreaterThan(
      Date.parse(held)
    )
  })
})

it("tells a passphrase change that was sent twice as done in Settings", async () => {
  const server = fakeServer()
  await unlocked(server, <SettingsScreen />, <VaultGate />)
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type("Current passphrase", "master")
  type("New passphrase", NEW)
  type("Confirm new passphrase", NEW)
  server.faults.push("resent")
  fireEvent.click(screen.getByRole("button", { name: "Change passphrase" }))
  await reads("Changed the passphrase")
  expect(page()).not.toMatch(/somewhere else/)
})
