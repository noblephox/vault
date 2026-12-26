import * as React from "react"
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  NavTrailRecorder,
  clearScrollMemory,
} from "@/components/kit/nav-trail"
import { toast } from "@/components/ui/toast"
import { ApiError } from "@/lib/api"
import * as cipher from "@/lib/crypto/cipher"
import { toBase64Url } from "@/lib/crypto/encoding"
import type { KdfParams } from "@/lib/crypto/kdf"
import * as totpLib from "@/lib/crypto/totp"
import {
  type TotpEntry,
  type VaultPayload,
  createEmptyVaultPayload,
} from "@/lib/crypto/vault-schema"
import {
  clearManagedClipboard,
  scheduleClipboardClear,
} from "@/lib/use-clipboard-clear"
import {
  clearTotpCache,
  useSingleTotpPreview,
  useTotpCodes,
} from "@/lib/use-totp-codes"
import { ashyStorageKey } from "@/lib/utils"
import { type VaultStatusResponse, vaultApi } from "@/lib/vault-api"
import {
  VaultClientError,
  type VaultContextValue,
  VaultProvider,
  useVault,
} from "@/lib/vault-store"
import { AuthenticatorScreen } from "@/app/(vault)/_components/authenticator-screen"
import { CredentialEditorDialog } from "@/app/(vault)/_components/credential-dialog"
import { OverviewScreen } from "@/app/(vault)/_components/overview-screen"
import { SettingsScreen } from "@/app/(vault)/_components/settings-screen"
import { TotpEditorDialog } from "@/app/(vault)/_components/totp-dialog"

vi.mock("next/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}))

const VALID_KDF: KdfParams = {
  algorithm: "argon2id",
  memory_kib: 65_536,
  iterations: 8,
  parallelism: 1,
}

const VALID_SALT = toBase64Url(new Uint8Array(32).fill(0x11))
const VALID_SEED = toBase64Url(new Uint8Array(32).fill(0x22))
const VALID_PROOF = toBase64Url(new Uint8Array(32).fill(0x33))

function makeInitializedStatus(version = 1): VaultStatusResponse {
  return {
    initialized: true,
    version,
    kdf_salt: VALID_SALT,
    kdf_params: VALID_KDF,
    gate_seed: VALID_SEED,
    blob_bytes: 512,
    revisions_count: 1,
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T01:00:00Z",
  }
}

function makeFakeKeys() {
  return {
    encKey: {} as CryptoKey,
    gateKey: {} as CryptoKey,
    durationMs: 42,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe("Iteration 2: scroll memory leak on lock/reset", () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    clearScrollMemory()
  })

  afterEach(() => {
    clearScrollMemory()
    vi.restoreAllMocks()
  })

  it("clears in-memory positions and cancels pending debounced writes so unmount flush never repopulates sessionStorage", () => {
    const main = document.createElement("main")
    main.id = "main"
    Object.defineProperty(main, "scrollTop", { value: 360, configurable: true })
    document.body.appendChild(main)
    const stored = () => window.sessionStorage.getItem(ashyStorageKey("scroll"))

    // Without a lock the place is written when the shell unmounts.
    const first = render(<NavTrailRecorder />)
    fireEvent.scroll(main)
    first.unmount()
    expect(stored()).toContain("360")

    // lockVault() calls clearScrollMemory() right before the shell unmounts.
    const second = render(<NavTrailRecorder />)
    fireEvent.scroll(main)
    clearScrollMemory()
    second.unmount()
    expect(stored()).toBeNull()
    main.remove()
  })
})

describe("Iteration 2: vault-store reliability & session guards", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderVaultHarness(initialStatus: VaultStatusResponse | null) {
    let ctx!: VaultContextValue
    function Probe() {
      ctx = useVault()
      return (
        <div>
          <span data-testid="loading">{String(ctx.statusLoading)}</span>
          <span data-testid="error">{ctx.statusError ?? ""}</span>
          <span data-testid="unlocked">{String(ctx.unlocked)}</span>
        </div>
      )
    }
    const utils = render(
      <VaultProvider initialStatus={initialStatus}>
        <Probe />
      </VaultProvider>
    )
    return { ...utils, getCtx: () => ctx }
  }

  it("preserves statusError while refreshStatus() is in flight and clears it only on success", async () => {
    const statusSpy = vi
      .spyOn(vaultApi, "status")
      .mockRejectedValueOnce(new ApiError(503, "Backend unavailable"))

    const { getCtx } = renderVaultHarness({ initialized: false })

    await act(async () => {
      await getCtx().refreshStatus()
    })
    expect(screen.getByTestId("error").textContent).toBe(
      "The server does not answer as it should. Try again in a moment."
    )

    const nextReq = deferred<VaultStatusResponse>()
    statusSpy.mockReturnValueOnce(nextReq.promise)

    let refreshPromise!: Promise<void>
    act(() => {
      refreshPromise = getCtx().refreshStatus()
    })

    // While retry is in flight, statusLoading is true AND statusError stays mounted!
    expect(screen.getByTestId("loading").textContent).toBe("true")
    expect(screen.getByTestId("error").textContent).toBe(
      "The server does not answer as it should. Try again in a moment."
    )

    await act(async () => {
      nextReq.resolve({ initialized: false })
      await refreshPromise
    })

    expect(screen.getByTestId("loading").textContent).toBe("false")
    expect(screen.getByTestId("error").textContent).toBe("")
  })

  it("aborts resetVault if vault locks during Argon2id KDF instead of destroying the vault", async () => {
    const empty = createEmptyVaultPayload("2026-12-20T00:00:00Z")
    const initStatus = makeInitializedStatus(1)

    vi.spyOn(vaultApi, "status").mockResolvedValue(initStatus)
    vi.spyOn(vaultApi, "unlock").mockResolvedValue({
      version: 1,
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      gate_seed: VALID_SEED,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
      blob_bytes: 512,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T01:00:00Z",
      revisions: [],
    })
    vi.spyOn(cipher, "computeGateProof").mockResolvedValue(VALID_PROOF)
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValue(empty)
    const resetSpy = vi
      .spyOn(vaultApi, "reset")
      .mockResolvedValue({ reset: true })

    const deriveSpy = vi
      .spyOn(cipher, "deriveVaultKeys")
      .mockResolvedValueOnce(makeFakeKeys())

    const { getCtx } = renderVaultHarness(initStatus)

    await act(async () => {
      await getCtx().unlockVault("master-pass-123")
    })
    expect(getCtx().unlocked).toBe(true)

    const slowKdf = deferred<cipher.DerivedVaultKeys>()
    deriveSpy.mockReturnValueOnce(slowKdf.promise)

    let resetPromise!: Promise<void>
    act(() => {
      resetPromise = getCtx().resetVault("master-pass-123")
    })

    await waitFor(() => {
      expect(deriveSpy).toHaveBeenCalledTimes(2)
    })

    // Lock vault while KDF is still running.
    act(() => {
      getCtx().lockVault("idle")
    })
    expect(getCtx().unlocked).toBe(false)

    // Complete KDF -> resetVault must abort without calling DELETE /v1/vault.
    slowKdf.resolve(makeFakeKeys())
    await expect(resetPromise).rejects.toThrow(VaultClientError)
    await expect(resetPromise).rejects.toThrow(/Vault is locked/i)
    expect(resetSpy).not.toHaveBeenCalled()
  })

  it("does not force-lock vault on pruned revision 404, but locks on missing vault 404", async () => {
    const empty = createEmptyVaultPayload("2026-12-20T00:00:00Z")
    const initStatus = makeInitializedStatus(2)

    vi.spyOn(vaultApi, "status").mockResolvedValue(initStatus)
    vi.spyOn(vaultApi, "unlock").mockResolvedValue({
      version: 2,
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      gate_seed: VALID_SEED,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
      blob_bytes: 512,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T01:00:00Z",
      revisions: [],
    })
    vi.spyOn(cipher, "deriveVaultKeys").mockResolvedValue(makeFakeKeys())
    vi.spyOn(cipher, "computeGateProof").mockResolvedValue(VALID_PROOF)
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValue(empty)

    const fetchRevSpy = vi
      .spyOn(vaultApi, "fetchRevision")
      .mockRejectedValueOnce(new ApiError(404, "Revision not found."))
      .mockRejectedValueOnce(new ApiError(404, "Vault not initialized."))

    const { getCtx } = renderVaultHarness(initStatus)

    await act(async () => {
      await getCtx().unlockVault("master-pass-123")
    })
    expect(getCtx().unlocked).toBe(true)

    // Pruned revision 404 should surface error without locking the vault.
    await expect(getCtx().restoreRevision(99)).rejects.toThrow(
      /no longer on the server/i
    )
    expect(getCtx().unlocked).toBe(true)

    // Non-revision 404 (vault reset elsewhere) should lock the vault.
    await act(async () => {
      await expect(getCtx().restoreRevision(99)).rejects.toThrow(
        /changed or the vault was reset/i
      )
    })
    expect(getCtx().unlocked).toBe(false)
    expect(fetchRevSpy).toHaveBeenCalledTimes(2)
  })

  it("aborts importEncryptedBackup if vault locks mid-KDF", async () => {
    const empty = createEmptyVaultPayload("2026-12-20T00:00:00Z")
    const initStatus = makeInitializedStatus(1)

    vi.spyOn(vaultApi, "status").mockResolvedValue(initStatus)
    vi.spyOn(vaultApi, "unlock").mockResolvedValue({
      version: 1,
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      gate_seed: VALID_SEED,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
      blob_bytes: 512,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T01:00:00Z",
      revisions: [],
    })
    vi.spyOn(cipher, "computeGateProof").mockResolvedValue(VALID_PROOF)
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValue(empty)
    const updateSpy = vi.spyOn(vaultApi, "update")

    const deriveSpy = vi
      .spyOn(cipher, "deriveVaultKeys")
      .mockResolvedValueOnce(makeFakeKeys())

    const { getCtx } = renderVaultHarness(initStatus)

    await act(async () => {
      await getCtx().unlockVault("master-pass-123")
    })

    const slowKdf = deferred<cipher.DerivedVaultKeys>()
    deriveSpy.mockReturnValueOnce(slowKdf.promise)

    const backupJson = JSON.stringify({
      format: "noblephox-vault-backup-v1",
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
    })

    let importPromise!: Promise<{ credentials: number; totps: number }>
    act(() => {
      importPromise = getCtx().importEncryptedBackup(
        backupJson,
        "backup-pass-123"
      )
    })

    await waitFor(() => {
      expect(deriveSpy).toHaveBeenCalledTimes(2)
    })

    act(() => {
      getCtx().lockVault("manual")
    })

    slowKdf.resolve(makeFakeKeys())
    await expect(importPromise).rejects.toThrow(/Vault is locked/i)
    expect(updateSpy).not.toHaveBeenCalled()
  })
})

describe("Iteration 2: TOTP cache generation & preview secret cleanup", () => {
  afterEach(() => {
    clearTotpCache()
    vi.restoreAllMocks()
  })

  it("does not repopulate TOTP hmacCache when clearTotpCache() runs while WebCrypto is in flight", async () => {
    const entry: TotpEntry = {
      id: "t-1",
      issuer: "GitHub",
      account: "alice",
      secret: "JBSWY3DPEHPK3PXP",
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      notes: "",
      tags: [],
      favorite: false,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z",
    }

    const firstCode = deferred<totpLib.TotpCodeResult>()
    const genSpy = vi
      .spyOn(totpLib, "generateTotpCode")
      .mockReturnValueOnce(firstCode.promise)

    function Consumer({ entries }: { entries: readonly TotpEntry[] }) {
      const codes = useTotpCodes(entries)
      return <span data-testid="code">{codes["t-1"]?.code ?? "none"}</span>
    }

    const { unmount } = render(<Consumer entries={[entry]} />)

    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledTimes(1)
    })

    // Vault locks while generateTotpCode is in flight.
    clearTotpCache()

    // In-flight calculation resolves after clearTotpCache().
    firstCode.resolve({
      code: "123456",
      formatted: "123 456",
      remainingSec: 20,
      periodSec: 30,
      progress: 66,
    })
    await Promise.resolve()
    unmount()

    // Unlocking again must NOT hit the stale cache ("123456"): generateTotpCode must run fresh.
    genSpy.mockReset()
    genSpy.mockResolvedValue({
      code: "999999",
      formatted: "999 999",
      remainingSec: 20,
      periodSec: 30,
      progress: 66,
    })
    const { unmount: unmount2 } = render(<Consumer entries={[entry]} />)
    await waitFor(() => {
      expect(screen.getByTestId("code").textContent).toBe("999999")
    })
    expect(genSpy).toHaveBeenCalled()
    unmount2()
  })

  it("clears useSingleTotpPreview immediately when inactive and ignores stale async resolutions", async () => {
    const req1 = deferred<totpLib.TotpCodeResult>()
    const req2 = deferred<totpLib.TotpCodeResult>()
    const genSpy = vi
      .spyOn(totpLib, "generateTotpCode")
      .mockReturnValueOnce(req1.promise)
      .mockReturnValueOnce(req2.promise)

    function PreviewHarness({
      params,
    }: {
      params: totpLib.TotpParams | null
    }) {
      const live = useSingleTotpPreview(params)
      return <span data-testid="preview">{live?.code ?? "empty"}</span>
    }

    const { rerender } = render(
      <PreviewHarness
        params={{
          secret: "JBSWY3DPEHPK3PXP",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
        }}
      />
    )

    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledTimes(1)
    })

    // Switch to a different secret before req1 resolves.
    rerender(
      <PreviewHarness
        params={{
          secret: "GEZDGNBVGY3TQOJQ",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
        }}
      />
    )
    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledTimes(2)
    })

    // Stale req1 resolves late -> must be ignored.
    await act(async () => {
      req1.resolve({
        code: "111111",
        formatted: "111 111",
        remainingSec: 15,
        periodSec: 30,
        progress: 50,
      })
      await Promise.resolve()
    })
    expect(screen.getByTestId("preview").textContent).toBe("empty")

    // Fresh req2 resolves -> displayed.
    await act(async () => {
      req2.resolve({
        code: "222222",
        formatted: "222 222",
        remainingSec: 15,
        periodSec: 30,
        progress: 50,
      })
      await Promise.resolve()
    })
    expect(screen.getByTestId("preview").textContent).toBe("222222")

    // Deactivate -> immediately clears to empty.
    rerender(<PreviewHarness params={null} />)
    expect(screen.getByTestId("preview").textContent).toBe("empty")
  })
})

describe("Iteration 2: clipboard clear race, unfocused success & keydown retry", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    clearManagedClipboard()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("clears deferred retry state when unfocused writeText('') succeeds", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    vi.spyOn(document, "hasFocus").mockReturnValue(false)

    scheduleClipboardClear(1)
    await vi.advanceTimersByTimeAsync(1000)
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenLastCalledWith("")

    // Because the unfocused write succeeded, subsequent focus/keydown must NOT retry.
    window.dispatchEvent(new Event("focus"))
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }))
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(1)
  })

  it("retries deferred clipboard blank on keydown after a failed blank", async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error("NotAllowedError"))
      .mockResolvedValueOnce(undefined)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    vi.spyOn(document, "hasFocus").mockReturnValue(true)

    scheduleClipboardClear(1)
    await vi.advanceTimersByTimeAsync(1000)
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(1)

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(2)
  })

  it("ignores stale writeText('') rejection after user copies unrelated text", async () => {
    const pendingBlank = deferred<void>()
    const writeText = vi.fn().mockReturnValueOnce(pendingBlank.promise)
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    })
    vi.spyOn(document, "hasFocus").mockReturnValue(true)

    scheduleClipboardClear(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(writeText).toHaveBeenCalledTimes(1)

    // User copies unrelated text while blank is still in flight.
    const elsewhere = document.body.appendChild(document.createElement("p"))
    elsewhere.textContent = "unrelated"
    document.getSelection()!.selectAllChildren(elsewhere)
    document.dispatchEvent(new Event("copy"))
    elsewhere.remove()

    // Stale blank rejects late -> must NOT attach deferred listeners or retry on focus!
    pendingBlank.reject(new Error("Stale failure"))
    await Promise.resolve()
    await Promise.resolve()

    window.dispatchEvent(new Event("focus"))
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(1)
  })
})

describe("Iteration 2: dialogs, SettingsScreen, AuthenticatorScreen & OverviewScreen", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/settings")
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await new Promise((r) => setTimeout(r, 20))
    window.history.replaceState(null, "", "/settings")
  })

  it("blocks Escape dismissal without opening LeaveGuardDialog while CredentialEditorDialog is saving", async () => {
    const saveGate = deferred<void>()
    const onSave = vi.fn().mockReturnValue(saveGate.promise)
    const onOpenChange = vi.fn()

    render(
      <VaultProvider initialStatus={{ initialized: false }}>
        <CredentialEditorDialog
          open
          session={1}
          entry={null}
          onOpenChange={onOpenChange}
          onSave={onSave}
        />
      </VaultProvider>
    )

    fireEvent.change(screen.getByLabelText(/^Title/i), {
      target: { value: "GitHub" },
    })
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: "Str0ng!Pass#99" },
    })
    fireEvent.click(screen.getByRole("button", { name: /Save credential/i }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1)
    })

    // Press Escape while busy -> must NOT close and must NOT open LeaveGuardDialog.
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    })
    expect(screen.queryByText(/Leave without saving/i)).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    await act(async () => {
      saveGate.resolve()
      await Promise.resolve()
    })
  })

  it("blocks Escape dismissal without opening LeaveGuardDialog while TotpEditorDialog is saving", async () => {
    const saveGate = deferred<void>()
    const onSave = vi.fn().mockReturnValue(saveGate.promise)
    const onOpenChange = vi.fn()

    render(
      <VaultProvider initialStatus={{ initialized: false }}>
        <TotpEditorDialog
          open
          session={1}
          entry={null}
          onOpenChange={onOpenChange}
          onSave={onSave}
        />
      </VaultProvider>
    )

    fireEvent.change(screen.getByLabelText(/^Issuer/i), {
      target: { value: "GitHub" },
    })
    fireEvent.change(screen.getByLabelText(/^Secret key/i), {
      target: { value: "JBSWY3DPEHPK3PXP" },
    })
    fireEvent.click(screen.getByRole("button", { name: /Save one-time code/i }))

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1)
    })

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    })
    expect(screen.queryByText(/Leave without saving/i)).not.toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    await act(async () => {
      saveGate.resolve()
      await Promise.resolve()
    })
  })

  it("handles 409 conflict toasts, 401 deferred focus on rekey/reset, and singular backup counts in SettingsScreen", async () => {
    const payload: VaultPayload = {
      ...createEmptyVaultPayload("2026-12-20T00:00:00Z"),
      credentials: [
        {
          id: "c-1",
          title: "GitHub",
          username: "alice",
          password: "Str0ng!Password#2026",
          url: "https://github.com",
          notes: "",
          tags: ["work"],
          favorite: false,
          created_at: "2026-12-20T00:00:00Z",
          updated_at: "2026-12-20T00:00:00Z",
        },
      ],
    }

    const initStatus = makeInitializedStatus(3)
    vi.spyOn(vaultApi, "status").mockResolvedValue(initStatus)
    vi.spyOn(vaultApi, "unlock").mockResolvedValue({
      version: 3,
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      gate_seed: VALID_SEED,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
      blob_bytes: 512,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T01:00:00Z",
      revisions: [
        {
          id: 7,
          version: 2,
          blob_bytes: 400,
          created_at: "2026-12-20T00:30:00Z",
        },
      ],
    })
    vi.spyOn(cipher, "deriveVaultKeys").mockResolvedValue(makeFakeKeys())
    vi.spyOn(cipher, "computeGateProof").mockResolvedValue(VALID_PROOF)
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValue(payload)
    vi.spyOn(cipher, "encryptVaultPayload").mockResolvedValue(
      toBase64Url(new Uint8Array(40))
    )
    vi.spyOn(vaultApi, "challenge").mockResolvedValue({
      gate_seed: VALID_SEED,
      expires_at: "2026-12-20T02:00:00Z",
    })

    const toastAddSpy = vi.spyOn(toast, "add")
    const rafQueue: FrameRequestCallback[] = []
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })

    let vaultCtx!: VaultContextValue
    function UnlockAndRender() {
      vaultCtx = useVault()
      return vaultCtx.unlocked ? <SettingsScreen /> : <span>locked</span>
    }

    render(
      <VaultProvider initialStatus={initStatus}>
        <UnlockAndRender />
      </VaultProvider>
    )

    await act(async () => {
      await vaultCtx.unlockVault("master-pass-123")
    })

    // 1. Preferences 409 -> "Vault changed somewhere else" toast with "Reload latest"
    vi.spyOn(vaultApi, "update").mockRejectedValueOnce(
      new ApiError(409, "Version conflict")
    )
    const autoLockInput = screen.getByLabelText("Lock after")
    fireEvent.change(autoLockInput, { target: { value: "20" } })
    fireEvent.blur(autoLockInput)
    fireEvent.click(screen.getByRole("button", { name: /Save preferences/i }))
    await waitFor(() => {
      expect(toastAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Vault changed somewhere else",
          actionProps: expect.objectContaining({ children: "Reload latest" }),
        })
      )
    })

    // 2. Rekey 401 -> field error + deferred rAF focus on current passphrase input
    vi.spyOn(cipher, "computeGateProof").mockResolvedValueOnce(
      toBase64Url(new Uint8Array(32).fill(0x99))
    )
    const curPassInput = screen.getByLabelText(/^Current passphrase/i)
    fireEvent.change(curPassInput, { target: { value: "wrong-passphrase" } })
    fireEvent.change(screen.getByLabelText(/^New passphrase/i), {
      target: { value: "new-strong-pass-2026!" },
    })
    fireEvent.change(screen.getByLabelText(/^Confirm new passphrase/i), {
      target: { value: "new-strong-pass-2026!" },
    })
    // The snapshot goes with the change, so it is asked about first.
    const change = async () => {
      fireEvent.click(screen.getByRole("button", { name: "Change passphrase" }))
      const ask = await screen.findByRole("alertdialog")
      expect(ask).toHaveTextContent("This also deletes 1 snapshot for good.")
      fireEvent.click(
        within(ask).getByRole("button", { name: "Change passphrase" })
      )
    }
    await change()
    await waitFor(() => {
      expect(screen.getByText("Incorrect passphrase")).toBeInTheDocument()
    })
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    // Run deferred rAF after input is re-enabled and verify focus lands on it.
    act(() => {
      for (const cb of rafQueue.splice(0)) cb(performance.now())
    })
    await waitFor(() => expect(document.activeElement).toBe(curPassInput))

    // 3. Rekey 409 -> "Vault changed somewhere else" toast
    const rotateBtn = screen.getByRole("button", { name: "Change passphrase" })
    await waitFor(() => {
      expect(rotateBtn).not.toHaveAttribute("aria-busy")
    })
    toastAddSpy.mockClear()
    vi.spyOn(vaultApi, "rekey").mockRejectedValueOnce(
      new ApiError(409, "Version conflict")
    )
    await change()
    await waitFor(() => {
      expect(toastAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Vault changed somewhere else" })
      )
    })

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())

    // 4. Revision restore 409 -> "Vault changed somewhere else" toast
    toastAddSpy.mockClear()
    vi.spyOn(vaultApi, "fetchRevision").mockResolvedValueOnce({
      id: 7,
      version: 2,
      blob_bytes: 400,
      created_at: "2026-12-20T00:30:00Z",
      encrypted_blob: toBase64Url(new Uint8Array(40)),
    })
    vi.spyOn(vaultApi, "update").mockRejectedValueOnce(
      new ApiError(409, "Version conflict")
    )
    fireEvent.click(screen.getByRole("button", { name: /^Restore$/i }))
    fireEvent.click(screen.getByRole("button", { name: /Restore snapshot/i }))
    await waitFor(() => {
      expect(toastAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Vault changed somewhere else" })
      )
    })
    const cancelRestoreBtn = screen.getByRole("button", { name: /^Cancel$/i })
    await waitFor(() => {
      expect(cancelRestoreBtn).not.toBeDisabled()
    })
    fireEvent.click(cancelRestoreBtn)
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: /Restore snapshot v/ })
      ).not.toBeInTheDocument()
    })

    // 5. Reset 401 -> attributed to resetPassError (field error) + deferred focus
    fireEvent.click(screen.getByRole("button", { name: /^Reset vault$/i }))
    vi.spyOn(vaultApi, "reset").mockRejectedValueOnce(
      new ApiError(401, "Unauthorized")
    )
    const resetPassInput = within(screen.getByRole("dialog")).getByLabelText("Current passphrase")
    fireEvent.change(resetPassInput, { target: { value: "wrong-pass" } })
    fireEvent.change(screen.getByLabelText(/Type RESET to confirm/i), {
      target: { value: "RESET" },
    })
    fireEvent.click(screen.getByRole("button", { name: /^Reset vault$/i }))
    await waitFor(() => {
      expect(resetPassInput).toHaveAttribute("aria-invalid", "true")
    })
    act(() => {
      for (const cb of rafQueue.splice(0)) cb(performance.now())
    })
    expect(document.activeElement).toBe(resetPassInput)

    // Close Reset dialog via Cancel -> Discard changes
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }))
    fireEvent.click(screen.getByRole("button", { name: /Discard changes/i }))
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: /Reset the vault\?/ })
      ).not.toBeInTheDocument()
    })

    // 6. Reset dialog busy Escape gating -> does not open LeaveGuardDialog while busy
    fireEvent.click(screen.getByRole("button", { name: /^Reset vault$/i }))
    const slowReset = deferred<{ reset: boolean }>()
    vi.spyOn(vaultApi, "reset").mockReturnValueOnce(slowReset.promise)
    fireEvent.change(within(screen.getByRole("dialog")).getByLabelText("Current passphrase"), {
      target: { value: "master-pass-123" },
    })
    fireEvent.change(screen.getByLabelText(/Type RESET to confirm/i), {
      target: { value: "RESET" },
    })
    fireEvent.click(screen.getByRole("button", { name: /^Reset vault$/i }))
    await waitFor(() => {
      expect(vaultApi.reset).toHaveBeenCalledTimes(2)
    })
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    })
    expect(screen.queryByText(/Leave without saving/i)).not.toBeInTheDocument()
    await act(async () => {
      slowReset.reject(new ApiError(500, "Abort test reset"))
      await Promise.resolve()
    })
    const cancelResetBtn = screen.getByRole("button", { name: /^Cancel$/i })
    await waitFor(() => {
      expect(cancelResetBtn).not.toBeDisabled()
    })
    fireEvent.click(cancelResetBtn)
    fireEvent.click(screen.getByRole("button", { name: /Discard changes/i }))
    await waitFor(() => {
      expect(
        screen.queryByRole("heading", { name: /Reset the vault\?/ })
      ).not.toBeInTheDocument()
    })

    // 7. Backup import 409 toast + busy Escape gating + singular pluralization on success
    toastAddSpy.mockClear()
    fireEvent.click(screen.getByRole("button", { name: /Import backup/i }))
    const backupJson = JSON.stringify({
      format: "noblephox-vault-backup-v1",
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
    })
    fireEvent.change(screen.getByLabelText("Paste the backup here"), {
      target: { value: backupJson },
    })
    fireEvent.change(screen.getByLabelText("Passphrase of this backup"), {
      target: { value: "backup-pass" },
    })
    const slowImport = deferred<{
      version: number
      updated_at: string
      blob_bytes: number
      revisions: []
    }>()
    vi.spyOn(vaultApi, "update").mockReturnValueOnce(slowImport.promise)
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Import backup",
      })
    )
    await waitFor(() => {
      expect(vaultApi.update).toHaveBeenCalledTimes(3)
    })
    // Escape while importBusy must not open LeaveGuardDialog
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    })
    expect(screen.queryByText(/Leave without saving/i)).not.toBeInTheDocument()

    // Reject with 409 Conflict -> toast appears
    await act(async () => {
      slowImport.reject(new ApiError(409, "Version conflict"))
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(toastAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Vault changed somewhere else" })
      )
    })

    // Now succeed with 1 credential and 1 one-time code -> singular copy!
    const decryptBtn = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Import backup",
    })
    await waitFor(() => {
      expect(decryptBtn).not.toHaveAttribute("aria-busy")
    })
    toastAddSpy.mockClear()
    const singleBackupPayload: VaultPayload = {
      ...payload,
      totps: [
        {
          id: "t-1",
          issuer: "GitHub",
          account: "alice",
          secret: "JBSWY3DPEHPK3PXP",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          notes: "",
          tags: [],
          favorite: false,
          created_at: "2026-12-20T00:00:00Z",
          updated_at: "2026-12-20T00:00:00Z",
        },
      ],
    }
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValueOnce(
      singleBackupPayload
    )
    vi.spyOn(vaultApi, "update").mockResolvedValueOnce({
      version: 4,
      updated_at: "2026-12-20T02:00:00Z",
      blob_bytes: 520,
      revisions: [],
    })
    fireEvent.click(decryptBtn)
    await waitFor(() => {
      expect(toastAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Imported backup",
          description: "1 credential and 1 one-time code",
        })
      )
    })
  })

  it("uses singular 'credential' in OverviewScreen and disables invalid-secret TotpCard in AuthenticatorScreen", async () => {
    const payload: VaultPayload = {
      ...createEmptyVaultPayload("2026-12-20T00:00:00Z"),
      credentials: [
        {
          id: "c-1",
          title: "GitHub",
          username: "alice",
          password: "Str0ng!Password#2026",
          url: "https://github.com",
          notes: "",
          tags: [],
          favorite: false,
          created_at: "2026-12-20T00:00:00Z",
          updated_at: "2026-12-20T00:00:00Z",
        },
      ],
      totps: [
        {
          id: "t-bad",
          issuer: "BrokenApp",
          account: "ops",
          secret: "NOT-VALID-0189",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          notes: "",
          tags: [],
          favorite: false,
          created_at: "2026-12-20T00:00:00Z",
          updated_at: "2026-12-20T00:00:00Z",
        },
      ],
    }

    const initStatus = makeInitializedStatus(1)
    vi.spyOn(vaultApi, "status").mockResolvedValue(initStatus)
    vi.spyOn(vaultApi, "unlock").mockResolvedValue({
      version: 1,
      kdf_salt: VALID_SALT,
      kdf_params: VALID_KDF,
      gate_seed: VALID_SEED,
      encrypted_blob: toBase64Url(new Uint8Array(40)),
      blob_bytes: 512,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T01:00:00Z",
      revisions: [],
    })
    vi.spyOn(cipher, "deriveVaultKeys").mockResolvedValue(makeFakeKeys())
    vi.spyOn(cipher, "computeGateProof").mockResolvedValue(VALID_PROOF)
    vi.spyOn(cipher, "decryptVaultPayload").mockResolvedValue(payload)

    let vaultCtx!: VaultContextValue
    function Harness() {
      vaultCtx = useVault()
      if (!vaultCtx.unlocked) return null
      return (
        <>
          <OverviewScreen />
          <AuthenticatorScreen />
        </>
      )
    }

    render(
      <VaultProvider initialStatus={initStatus}>
        <Harness />
      </VaultProvider>
    )

    await act(async () => {
      await vaultCtx.unlockVault("master-pass-123")
    })

    // OverviewScreen says what the figure leaves open
    expect(screen.getByText("Each has a password")).toBeInTheDocument()

    // AuthenticatorScreen invalid secret card: copy buttons disabled & meter at 0
    expect(screen.getByText("Invalid secret key")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /Copy BrokenApp \(ops\) code/i })
    ).toBeDisabled()
    expect(
      screen.getByRole("button", { name: /Copy next BrokenApp \(ops\) code/i })
    ).toBeDisabled()
    expect(
      screen.getByRole("meter", { name: /BrokenApp \(ops\) code expiry/i })
    ).toHaveAttribute("aria-valuenow", "0")
  })
})
