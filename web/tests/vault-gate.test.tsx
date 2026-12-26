import * as React from "react"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { hydrateRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PasswordInput } from "@/app/(vault)/_components/password-input"
import {
  PassphraseMatchIndicator,
  PasswordStrength,
} from "@/app/(vault)/_components/password-strength"
import { VaultGate } from "@/app/(vault)/_components/vault-gate"
import { ApiError } from "@/lib/api"
import type { VaultContextValue } from "@/lib/vault-store"

const vault = vi.hoisted(() => ({ value: {} as Partial<VaultContextValue> }))
vi.mock("@/lib/vault-store", async (original) => ({
  ...(await original<typeof import("@/lib/vault-store")>()),
  useVault: () => vault.value,
}))

const STATUS = {
  initialized: true as const,
  version: 3,
  kdf_salt: "QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE",
  kdf_params: {
    algorithm: "argon2id" as const,
    memory_kib: 65_536,
    iterations: 8,
    parallelism: 1,
  },
  gate_seed: "",
  blob_bytes: 512,
  revisions_count: 0,
  created_at: "2026-12-20T00:00:00Z",
  updated_at: "2026-12-20T00:00:00Z",
}

beforeEach(() => {
  vault.value = {
    status: STATUS,
    statusLoading: false,
    statusError: null,
    refreshStatus: vi.fn(async () => {}),
    lockedReason: null,
    lastAutoLockMinutes: 15,
    clearLockedReason: vi.fn(),
    initializeVault: vi.fn(),
    unlockVault: vi.fn(),
  }
})
afterEach(() => vi.restoreAllMocks())

const field = () => screen.getByLabelText<HTMLInputElement>("Passphrase")
const type = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } })
const enter = async () => {
  await act(async () => {
    fireEvent.submit(field().form!)
  })
}

describe("unlock", () => {
  it("says why under the field and keeps saying it while the next try is typed", async () => {
    vault.value.unlockVault = vi
      .fn()
      .mockRejectedValue(new ApiError(401, "invalid vault proof"))
    vault.value.lockedReason = "idle"
    render(<VaultGate />)
    type(field(), "wrong words")
    await enter()

    const first = screen
      .getByText("Wrong passphrase")
      .closest("[role=alert]")!
    expect(field().closest("[data-slot=field]")).toContainElement(
      first as HTMLElement
    )
    expect(field()).toBeInvalid()
    // Nothing above the field came or went.
    expect(screen.getByText("Locked after inactivity")).toBeInTheDocument()

    type(field(), "other words")
    expect(screen.getByText("Wrong passphrase")).toBeInTheDocument()
    expect(field()).not.toBeInvalid()

    // The same answer twice is a new alert, so it is read out again.
    await enter()
    expect(first).not.toBeInTheDocument()
    expect(screen.getByText("Wrong passphrase")).toBeInTheDocument()
    expect(screen.getByText("Locked after inactivity")).toBeInTheDocument()
  })

  it("has its title only, and a way to ask again when the server gave no answer", () => {
    const ask = () =>
      screen.queryByRole("button", { name: "Ask the server again" })
    vault.value.refreshStatus = vi.fn(async () => {})
    const { container, rerender } = render(<VaultGate />)
    expect(container.querySelector("[data-slot=badge]")).toBeNull()
    expect(container.textContent).not.toMatch(/KB|\bv\d/)
    expect(ask()).toBeNull()
    vault.value = { ...vault.value, statusError: "No answer" }
    rerender(<VaultGate />)
    fireEvent.click(ask()!)
    expect(vault.value.refreshStatus).toHaveBeenCalledTimes(1)
  })

  it("counts a wait down in the button only", async () => {
    vault.value.unlockVault = vi
      .fn()
      .mockRejectedValue(new ApiError(429, "wait", undefined, false, 5))
    render(<VaultGate />)
    type(field(), "wrong words")
    await enter()
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Too many wrong tries. You can type while you wait."
    )
    expect(screen.getByRole("button", { name: "Retry in 5s" })).toHaveAttribute(
      "aria-disabled",
      "true"
    )
  })

  it("tries the joined letters when the separate ones are wrong", async () => {
    const unlock = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(401, "invalid vault proof"))
      .mockResolvedValue({ durationMs: 1 })
    vault.value.unlockVault = unlock
    render(<VaultGate />)
    type(field(), "Cafe\u0301 noir")
    await enter()
    expect(unlock).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("alert")).toBeNull()
  })
})

describe("create", () => {
  it("tells the second of two people that the vault is already there", async () => {
    vault.value.status = { initialized: false }
    vault.value.initializeVault = vi
      .fn()
      .mockRejectedValue(new ApiError(409, "Vault already initialized"))
    vault.value.refreshStatus = vi.fn(async () => {
      vault.value = { ...vault.value, status: STATUS }
    })
    render(<VaultGate />)
    type(field(), "Cafe\u0301 noir et noir")
    // The other way to write the same letters is the same passphrase.
    type(screen.getByLabelText("Confirm passphrase"), "Caf\u00e9 noir et noir")
    await enter()

    expect(vault.value.initializeVault).toHaveBeenCalledWith(
      "Caf\u00e9 noir et noir",
      expect.anything()
    )
    expect(screen.getByText("Unlock vault", { selector: "h2" })).toBeVisible()
    expect(screen.getByRole("alert")).toHaveTextContent(
      /already exists.*created elsewhere.*was not used/
    )
  })

  it("keeps the passphrase lines filled, once each, and not red too early", () => {
    const line = (confirm: string) => (
      <PassphraseMatchIndicator
        passphrase="four random words"
        confirm={confirm}
      />
    )
    const { rerender, container } = render(line(""))
    expect(container).toHaveTextContent("Type the same passphrase again")
    rerender(line("four ran"))
    expect(container).toHaveTextContent("Type the same passphrase again")
    rerender(line("four rax"))
    expect(container).toHaveTextContent("Does not match")
    rerender(line("four random words"))
    expect(container).toHaveTextContent("Passphrases match")

    rerender(<PasswordStrength passphrase="" />)
    expect(container.textContent!.match(/10/g)).toHaveLength(1)
  })
})

describe("what was typed before the page was ready", () => {
  it("counts once the field comes alive", async () => {
    const heard = vi.fn()
    function Form() {
      const [value, setValue] = React.useState("")
      return (
        <PasswordInput
          id="early"
          value={value}
          onChange={(next) => {
            heard(next)
            setValue(next)
          }}
        />
      )
    }
    const box = document.createElement("div")
    document.body.append(box)
    box.innerHTML = renderToString(<Form />)
    const input = box.querySelector("input")!
    input.value = "typed quite early"
    const root = await act(async () => hydrateRoot(box, <Form />))
    await waitFor(() => expect(heard).toHaveBeenCalledWith("typed quite early"))
    expect(box.querySelector("input")!.value).toBe("typed quite early")
    act(() => root.unmount())
    box.remove()
  })
})
