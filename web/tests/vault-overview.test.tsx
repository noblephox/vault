import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { OverviewScreen } from "@/app/(vault)/_components/overview-screen"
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
  return render(<OverviewScreen />).container.textContent!
}

describe("Overview", () => {
  it("counts no strength for an entry without a password", () => {
    const text = show([
      "Summer2024",
      "Summer2024",
      "kV9!xQ#Lq7z@Wm4$Tp",
      "",
      "",
    ])
    expect(text).toContain("1 very strong, 0 strong, 0 fair, 2 weak")
    expect(text).toContain("2 without a password")
  })

  it("shows the empty state when no entry has a password", () => {
    show(["", ""])
    expect(
      screen.getByText("No passwords yet", { selector: "h3" })
    ).toBeVisible()
    expect(screen.queryByText(/%/)).toBeNull()
  })

  it("says each thing once, says why a figure is orange, and leaves key settings out", () => {
    const text = show(["Summer2024", "Summer2024", "hunter2", "hunter22"])
    expect(text.match(/reused/gi)).toHaveLength(1)
    expect(text).toContain("In several entries")
    expect(text.match(/untagged/g)).toHaveLength(1)
    expect(text).not.toMatch(/argon2id|hmac|schema|the-vault-id|2fa/i)
  })
})
