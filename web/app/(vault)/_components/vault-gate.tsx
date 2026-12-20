"use client"

import * as React from "react"
import {
  AlertCircleIcon,
  InfoIcon,
  KeyRoundIcon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { GateShell } from "@/components/kit/gate-shell"
import { SelectField } from "@/components/kit/select-field"
import { ErrorState, LoadingState } from "@/components/kit/states"
import { StatusBadge, defineStatuses } from "@/components/kit/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { kitConfig } from "@/kit.config"
import { ApiError } from "@/lib/api"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
} from "@/lib/crypto/kdf"
import { bytes } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  type LockedReason,
  describeVaultError,
  useVault,
} from "@/lib/vault-store"

import { PasswordInput } from "./password-input"
import {
  PassphraseMatchIndicator,
  PasswordStrength,
} from "./password-strength"

const VAULT_META_STATUS = defineStatuses({
  sealed: { tone: "neutral", label: "Sealed", icon: LockIcon },
})

export function VaultGate() {
  const {
    status,
    statusLoading,
    statusError,
    refreshStatus,
    lockedReason,
    lastAutoLockMinutes,
    clearLockedReason,
    initializeVault,
    unlockVault,
  } = useVault()

  return (
    <GateShell
      product={kitConfig.productName}
      subtitle="Zero-knowledge encrypted credentials and TOTP vault"
      logo={kitConfig.logo}
      icon={kitConfig.icon}
    >
      {statusLoading && !status ? (
        <Card>
          <CardContent>
            <LoadingState label="Connecting to vault server..." />
          </CardContent>
        </Card>
      ) : statusError && !status ? (
        <ErrorState
          title="Vault backend unreachable"
          message={statusError}
          retrying={statusLoading}
          onRetry={() => refreshStatus()}
        />
      ) : status && !status.initialized ? (
        <InitVaultForm onInit={initializeVault} />
      ) : status && status.initialized ? (
        <UnlockVaultForm
          version={status.version}
          blobBytes={status.blob_bytes}
          kdfSummary={formatKdfSummary(status.kdf_params)}
          lockedReason={lockedReason}
          lastAutoLockMinutes={lastAutoLockMinutes}
          onDismissLockedReason={clearLockedReason}
          statusLoading={statusLoading}
          statusError={statusError}
          onUnlock={unlockVault}
          onRefresh={() => void refreshStatus()}
        />
      ) : null}
    </GateShell>
  )
}

function InitVaultForm({
  onInit,
}: {
  onInit: (
    passphrase: string,
    params: ReturnType<typeof getKdfPreset>["params"]
  ) => Promise<{ durationMs: number }>
}) {
  const id = React.useId()
  const [passphrase, setPassphrase] = React.useState("")
  const [confirm, setConfirm] = React.useState("")
  const [showPass, setShowPass] = React.useState(false)
  const [presetId, setPresetId] = React.useState<KdfPresetId>(DEFAULT_KDF_PRESET)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [passError, setPassError] = React.useState<string | null>(null)
  const [confirmError, setConfirmError] = React.useState<string | null>(null)

  const passInputRef = React.useRef<HTMLInputElement>(null)
  const confirmInputRef = React.useRef<HTMLInputElement>(null)
  const preset = getKdfPreset(presetId)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    setPassError(null)
    setConfirmError(null)

    if (passphrase.length < 10) {
      setPassError("Use at least 10 characters for your master passphrase.")
      passInputRef.current?.focus()
      return
    }
    if (passphrase !== confirm) {
      setConfirmError("Passphrase confirmation does not match.")
      confirmInputRef.current?.focus()
      return
    }

    setShowPass(false)
    setBusy(true)
    try {
      await onInit(passphrase, preset.params)
    } catch (caught) {
      setError(describeVaultError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Initialize vault</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="grid gap-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Initialization failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup>
            <Field data-invalid={passError ? "true" : undefined}>
              <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
              <PasswordInput
                id={`${id}-pass`}
                inputRef={passInputRef}
                autoComplete="new-password"
                autoFocus
                busy={busy}
                invalid={Boolean(passError)}
                revealed={showPass}
                onRevealedChange={setShowPass}
                value={passphrase}
                onChange={(next) => {
                  setPassphrase(next)
                  setPassError(null)
                  setError(null)
                }}
              />
              {passError ? <FieldError>{passError}</FieldError> : null}
              <PasswordStrength passphrase={passphrase} />
            </Field>

            <Field data-invalid={confirmError ? "true" : undefined}>
              <FieldLabel htmlFor={`${id}-confirm`}>
                Confirm passphrase
              </FieldLabel>
              <PasswordInput
                id={`${id}-confirm`}
                inputRef={confirmInputRef}
                autoComplete="new-password"
                busy={busy}
                invalid={Boolean(confirmError)}
                revealed={showPass}
                onRevealedChange={setShowPass}
                showLabel="Show confirmation passphrase"
                hideLabel="Hide confirmation passphrase"
                value={confirm}
                onChange={(next) => {
                  setConfirm(next)
                  setConfirmError(null)
                  setError(null)
                }}
              />
              {confirmError ? <FieldError>{confirmError}</FieldError> : null}
              <PassphraseMatchIndicator
                passphrase={passphrase}
                confirm={confirm}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${id}-kdf`}>
                Key derivation hardness
              </FieldLabel>
              <SelectField
                id={`${id}-kdf`}
                value={presetId}
                disabled={busy}
                options={KDF_PRESETS.map((item) => ({
                  value: item.id,
                  label: item.label,
                }))}
                onValueChange={(next) => {
                  if (next) setPresetId(next as KdfPresetId)
                }}
              />
              <FieldDescription>{preset.summary}</FieldDescription>
            </Field>
          </FieldGroup>

          <Button type="submit" disabled={busy} className="w-full">
            {busy ? (
              <>
                <Spinner data-slot="spinner" aria-hidden />
                Deriving key with Argon2id...
              </>
            ) : (
              <>
                <ShieldCheckIcon data-icon="inline-start" aria-hidden />
                Create encrypted vault
              </>
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

function UnlockVaultForm({
  version,
  blobBytes,
  kdfSummary,
  lockedReason,
  lastAutoLockMinutes,
  onDismissLockedReason,
  statusLoading,
  statusError,
  onUnlock,
  onRefresh,
}: {
  version: number
  blobBytes: number
  kdfSummary: string
  lockedReason: LockedReason
  lastAutoLockMinutes: number
  onDismissLockedReason: () => void
  statusLoading: boolean
  statusError: string | null
  onUnlock: (passphrase: string) => Promise<{ durationMs: number }>
  onRefresh: () => void
}) {
  const id = React.useId()
  const [passphrase, setPassphrase] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [fieldError, setFieldError] = React.useState<string | null>(null)
  const [cooldownUntil, setCooldownUntil] = React.useState<number | null>(null)
  const [cooldownSec, setCooldownSec] = React.useState(0)

  const passInputRef = React.useRef<HTMLInputElement>(null)
  const mountedRef = React.useRef(true)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Single interval anchored to a wall-clock deadline so ticks stay accurate
  // and auto-clear the rate-limit banner cleanly when the cooldown reaches 0.
  React.useEffect(() => {
    if (cooldownUntil === null) return
    const sync = () => {
      const remaining = Math.max(
        0,
        Math.ceil((cooldownUntil - Date.now()) / 1000)
      )
      setCooldownSec(remaining)
      if (remaining === 0) {
        setCooldownUntil(null)
        setError(null)
      }
    }
    sync()
    const timer = window.setInterval(sync, 250)
    return () => window.clearInterval(timer)
  }, [cooldownUntil])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || cooldownSec > 0) return
    setError(null)
    setFieldError(null)

    if (!passphrase) {
      setFieldError("Enter your master passphrase to unlock the vault.")
      passInputRef.current?.focus()
      return
    }

    setBusy(true)
    try {
      await onUnlock(passphrase)
      if (mountedRef.current) {
        setPassphrase("")
      }
    } catch (caught) {
      if (!mountedRef.current) return
      if (caught instanceof ApiError && caught.status === 429) {
        const retry = caught.retryAfterSeconds ?? 0
        if (retry > 0) {
          setCooldownUntil(Date.now() + retry * 1000)
          setCooldownSec(retry)
        }
      }
      setError(describeVaultError(caught))
      requestAnimationFrame(() => passInputRef.current?.focus())
    } finally {
      if (mountedRef.current) {
        setBusy(false)
      }
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">Unlock vault</CardTitle>
        <CardAction>
          <StatusBadge look={VAULT_META_STATUS.sealed} className="tabular-nums">
            v{version} · {bytes(blobBytes)}
          </StatusBadge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="grid gap-4">
          {lockedReason === "idle" && !error && cooldownSec === 0 ? (
            <Alert variant="info">
              <InfoIcon aria-hidden />
              <AlertTitle>Locked after inactivity</AlertTitle>
              <AlertDescription>
                Your vault locked automatically after {lastAutoLockMinutes}{" "}
                {lastAutoLockMinutes === 1 ? "minute" : "minutes"} idle.
              </AlertDescription>
            </Alert>
          ) : null}

          {cooldownSec > 0 ? (
            <Alert variant="warn">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Too many attempts</AlertTitle>
              <AlertDescription>
                Try again in {cooldownSec}s. You can re-type your passphrase
                while waiting.
              </AlertDescription>
            </Alert>
          ) : error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Unlock failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : statusError ? (
            <Alert variant="warn">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Status refresh failed</AlertTitle>
              <AlertDescription>{statusError}</AlertDescription>
            </Alert>
          ) : null}

          <Field data-invalid={fieldError ? "true" : undefined}>
            <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
            <PasswordInput
              id={`${id}-pass`}
              inputRef={passInputRef}
              autoComplete="current-password"
              autoFocus
              busy={busy}
              invalid={Boolean(fieldError || (error && cooldownSec === 0))}
              value={passphrase}
              onChange={(next) => {
                setPassphrase(next)
                setFieldError(null)
                if (cooldownSec === 0) setError(null)
                if (lockedReason) onDismissLockedReason()
              }}
            />
            {fieldError ? <FieldError>{fieldError}</FieldError> : null}
            <FieldDescription>
              <span className="font-mono text-xs" translate="no">
                {kdfSummary}
              </span>
            </FieldDescription>
          </Field>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              disabled={busy || cooldownSec > 0}
              className="flex-1"
            >
              {busy ? (
                <>
                  <Spinner data-slot="spinner" aria-hidden />
                  Deriving key and verifying...
                </>
              ) : cooldownSec > 0 ? (
                <>
                  <LockIcon data-icon="inline-start" aria-hidden />
                  Retry in {cooldownSec}s
                </>
              ) : (
                <>
                  <KeyRoundIcon data-icon="inline-start" aria-hidden />
                  Unlock vault
                </>
              )}
            </Button>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Refresh vault status"
                    disabled={busy || statusLoading}
                    onClick={onRefresh}
                  >
                    <RefreshCwIcon
                      className={cn(statusLoading && "animate-spin")}
                      aria-hidden
                    />
                  </Button>
                }
              />
              <TooltipContent>Refresh vault status</TooltipContent>
            </Tooltip>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
