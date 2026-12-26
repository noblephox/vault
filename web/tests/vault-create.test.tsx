import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { VaultGate } from "@/app/(vault)/_components/vault-gate"
import { VaultProvider, useVault } from "@/lib/vault-store"

import { fakeServer } from "./vault-fake-server"

const page = () => document.body.textContent ?? ""
const reads = (text: string | RegExp) =>
  waitFor(() => expect(page()).toMatch(text), { timeout: 3000 })
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

function App() {
  return useVault().unlocked ? <p>the vault is open</p> : <VaultGate />
}
function start() {
  const server = fakeServer()
  server.initialized = false
  render(
    <VaultProvider initialStatus={{ initialized: false }}>
      <App />
    </VaultProvider>
  )
  return server
}
async function create(passphrase = "quiet river stone") {
  type("Passphrase", passphrase)
  type("Confirm passphrase", passphrase)
  await act(async () => {
    fireEvent.submit(screen.getByLabelText("Passphrase").closest("form")!)
  })
}
/** The server does it, then nobody can reach it. */
async function createThenSilence(server: ReturnType<typeof fakeServer>) {
  const { vaultApi } = await import("@/lib/vault-api")
  const init = vi.mocked(vaultApi.initVault)
  const store = init.getMockImplementation()!
  init.mockImplementationOnce(async (sent) => {
    server.faults.push("answer-lost")
    try {
      return await store(sent)
    } finally {
      server.down = true
    }
  })
  await create()
  await reads("Not known whether the vault was created")
}

afterEach(() => vi.restoreAllMocks())

describe("Create without an answer (R1)", () => {
  it("opens the vault when the server has it", async () => {
    const server = start()
    server.faults.push("answer-lost")
    await create()
    await reads("the vault is open")
    expect(server.calls.filter((c) => c === "init")).toHaveLength(1)
  })

  it("says so when nothing was created, and a second try works", async () => {
    const server = start()
    server.faults.push("request-lost")
    await create()
    await reads("The connection broke before the vault was created.")
    await create()
    await reads("the vault is open")
  })

  it("says that it is not known, and the next try opens it", async () => {
    const server = start()
    await createThenSilence(server)
    expect(page()).not.toMatch(/elsewhere|backend/)
    await create()
    await reads("Not known whether the vault was created")
    server.down = false
    await create()
    await reads("the vault is open")
    expect(server.calls.filter((c) => c === "init")).toHaveLength(1)
  })

  it("names the earlier passphrase when another one is typed now", async () => {
    const server = start()
    await createThenSilence(server)
    server.down = false
    await create("another phrase altogether")
    await reads(/Your earlier try did create it\./)
    expect(page()).not.toMatch(/elsewhere|not used/)
  })

  it("still tells the second of two people", async () => {
    const server = start()
    server.initialized = true
    await create()
    await reads(/created elsewhere a moment ago.*was not used/)
  })

  it("tells it too when the own try got no answer", async () => {
    const server = start()
    server.faults.push("request-lost")
    await create()
    await reads("The connection broke before")
    server.initialized = true
    await create()
    await reads(/created elsewhere a moment ago/)
  })
})
