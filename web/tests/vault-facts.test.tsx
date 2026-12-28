import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { VaultFacts } from "@/app/(vault)/_components/vault-facts"
import {
  type CredentialEntry,
  createEmptyVaultPayload,
} from "@/lib/crypto/vault-schema"
import type { VaultContextValue } from "@/lib/vault-store"

const vault = vi.hoisted(() => ({ value: {} as Partial<VaultContextValue> }))
vi.mock("@/lib/vault-store", async (original) => ({
  ...(await original<typeof import("@/lib/vault-store")>()),
  useVault: () => vault.value,
}))

const NOW = "2026-12-20T00:00:00Z"
const entry = (password: string, i: number): CredentialEntry => ({
  id: String(i),
  title: `Entry ${i}`,
  username: "",
  password,
  url: "",
  notes: "",
  tags: i ? ["work"] : [],
  favorite: false,
  created_at: NOW,
  updated_at: NOW,
})

function show(passwords: string[]) {
  vault.value = {
    payload: {
      ...createEmptyVaultPayload(NOW),
      vault_id: "the-vault-id",
      credentials: passwords.map(entry),
    },
    meta: {
      version: 7,
      kdf_salt: "",
      kdf_params: {
        algorithm: "argon2id",
        memory_kib: 65_536,
        iterations: 8,
        parallelism: 1,
      },
      gate_seed: "",
      blob_bytes: 512,
      created_at: NOW,
      updated_at: NOW,
      revisions: [],
      lastKdfDurationMs: 900,
    },
  }
  render(<VaultFacts />)
}

/** The figure under a label; a screen reader hears "warning" after an orange one. */
const figure = (label: string) =>
  screen.getByText(label).nextElementSibling!.textContent

describe("Vault figures in Settings", () => {
  it("counts weak and reused passwords, and none for an entry without one", () => {
    show(["Summer2024", "Summer2024", "kV9!xQ#Lq7z@Wm4$Tp", "", ""])
    expect(figure("Credentials")).toBe("5")
    expect(figure("One-time codes")).toBe("0")
    expect(figure("Weak passwords")).toMatch(/^2\D*warning/)
    expect(figure("Reused passwords")).toMatch(/^2\D*warning/)
  })

  it("warns of nothing when nothing is wrong", () => {
    show(["kV9!xQ#Lq7z@Wm4$Tp", ""])
    expect(figure("Weak passwords")).toBe("0")
    expect(figure("Reused passwords")).toBe("0")
  })

  it("leaves key settings out", () => {
    show(["hunter2"])
    expect(document.body.textContent).not.toMatch(
      /argon2id|hmac|schema|the-vault-id|2fa/i
    )
  })
})
