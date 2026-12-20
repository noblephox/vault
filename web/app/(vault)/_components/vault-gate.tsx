"use client"

import * as React from "react"
import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  LockIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { Meter } from "@/components/kit/meter"
import { SelectField } from "@/components/kit/select-field"
import { ErrorState, LoadingState } from "@/components/kit/states"
import { StatusBadge } from "@/components/kit/status-badge"
import { ThemeSwitcher } from "@/components/kit/theme-switcher"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { kitConfig } from "@/kit.config"
import { ApiError, describeError } from "@/lib/api"
import {
  DEFAULT_KDF_PRESET,
  KDF_PRESETS,
  type KdfPresetId,
  formatKdfSummary,
  getKdfPreset,
} from "@/lib/crypto/kdf"
import { assessPassphraseStrength } from "@/lib/crypto/password"
import { TOUCH_FIELD } from "@/lib/touch-field"
import { useVault } from "@/lib/vault-store"

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kib = bytes / 1024
  if (kib < 1024) return `${kib.toFixed(1)} KiB`
  return `${(kib / 1024).toFixed(2)} MiB`
}

export function VaultGate() {
  const {
    status,
    statusLoading,
    statusError,
    refreshStatus,
    initializeVault,
    unlockVault,
  } = useVault()

  const ProductIcon = kitConfig.icon

  return (
    <div className="relative flex min-h-svh flex-col items-center justify-center bg-background px-4 py-12">
      <div className="absolute top-4 right-4">
        <ThemeSwitcher />
      </div>

      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          {kitConfig.logo ? (
            /* eslint-disable-next-line @next/next/no-img-element -- static local SVG brand mark */
            <img
              src={kitConfig.logo}
              alt=""
              aria-hidden
              className="size-15 object-contain"
            />
          ) : (
            <div className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <ProductIcon className="size-6" aria-hidden />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="font-heading text-xl font-medium tracking-tight text-foreground">
              {kitConfig.productName}
            </span>
            <p className="text-sm text-pretty text-muted-foreground">
              Zero-knowledge encrypted credentials and TOTP vault
            </p>
          </div>
        </div>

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
            onRetry={() => void refreshStatus()}
          />
        ) : status && !status.initialized ? (
          <InitVaultForm onInit={initializeVault} />
        ) : status && status.initialized ? (
          <UnlockVaultForm
            version={status.version}
            blobBytes={status.blob_bytes}
            kdfSummary={formatKdfSummary(status.kdf_params)}
            onUnlock={unlockVault}
            onRefresh={() => void refreshStatus()}
          />
        ) : null}
      </div>
    </div>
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
  const [fieldError, setFieldError] = React.useState<string | null>(null)

  const strength = assessPassphraseStrength(passphrase)
  const preset = getKdfPreset(presetId)

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setFieldError(null)

    if (passphrase.length < 10) {
      setFieldError("Use at least 10 characters for your master passphrase.")
      return
    }
    if (passphrase !== confirm) {
      setFieldError("Passphrase confirmation does not match.")
      return
    }

    setBusy(true)
    try {
      await onInit(passphrase, preset.params)
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Initialize new vault</CardTitle>
        <CardDescription>
          Choose a master passphrase. Keys are derived locally with Argon2id;
          the server stores only the encrypted blob and a gate proof hash.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>Initialization failed</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
              <InputGroup className={TOUCH_FIELD}>
                <InputGroupInput
                  id={`${id}-pass`}
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  autoFocus
                  disabled={busy}
                  value={passphrase}
                  onChange={(e) => {
                    setPassphrase(e.target.value)
                    setFieldError(null)
                  }}
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    size="icon-xs"
                    aria-label={showPass ? "Hide passphrase" : "Show passphrase"}
                    aria-pressed={showPass}
                    onClick={() => setShowPass((v) => !v)}
                  >
                    {showPass ? (
                      <EyeOffIcon aria-hidden />
                    ) : (
                      <EyeIcon aria-hidden />
                    )}
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
              <div className="flex flex-col gap-1.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge
                    look={{ tone: strength.tone, label: strength.label }}
                  />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    ~{strength.entropyBits} bits entropy
                  </span>
                </div>
                <Meter
                  label="Passphrase strength"
                  value={strength.score}
                  max={4}
                  variant="inline"
                  hideLabel
                  format={() => `${strength.score}/4`}
                />
                <FieldDescription>{strength.hint}</FieldDescription>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor={`${id}-confirm`}>Confirm passphrase</FieldLabel>
              <InputGroup className={TOUCH_FIELD}>
                <InputGroupInput
                  id={`${id}-confirm`}
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  disabled={busy}
                  value={confirm}
                  onChange={(e) => {
                    setConfirm(e.target.value)
                    setFieldError(null)
                  }}
                />
              </InputGroup>
              {fieldError ? <FieldError>{fieldError}</FieldError> : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${id}-kdf`}>Key derivation hardness</FieldLabel>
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
                <ShieldCheckIcon aria-hidden />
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
  onUnlock,
  onRefresh,
}: {
  version: number
  blobBytes: number
  kdfSummary: string
  onUnlock: (passphrase: string) => Promise<{ durationMs: number }>
  onRefresh: () => void
}) {
  const id = React.useId()
  const [passphrase, setPassphrase] = React.useState("")
  const [showPass, setShowPass] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [cooldownSec, setCooldownSec] = React.useState(0)

  React.useEffect(() => {
    if (cooldownSec <= 0) return
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldownSec])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!passphrase) {
      setError("Enter your master passphrase to unlock the vault.")
      return
    }

    setBusy(true)
    try {
      await onUnlock(passphrase)
      setPassphrase("")
    } catch (caught) {
      if (
        caught instanceof ApiError &&
        caught.status === 429 &&
        caught.detail &&
        typeof caught.detail === "object" &&
        "retry_after_seconds" in caught.detail
      ) {
        const retry = Number(
          (caught.detail as { retry_after_seconds?: unknown })
            .retry_after_seconds ?? 0
        )
        if (Number.isFinite(retry) && retry > 0) {
          setCooldownSec(Math.ceil(retry))
        }
      }
      setError(describeError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Unlock vault</CardTitle>
          <StatusBadge
            look={{
              tone: "neutral",
              label: `v${version} · ${formatBytes(blobBytes)}`,
            }}
          />
        </div>
        <CardDescription>
          Enter your passphrase to derive the encryption key and verify the
          server gate proof.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircleIcon aria-hidden />
              <AlertTitle>
                {cooldownSec > 0
                  ? `Rate limited (${cooldownSec}s)`
                  : "Unlock failed"}
              </AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <Field>
            <FieldLabel htmlFor={`${id}-pass`}>Master passphrase</FieldLabel>
            <InputGroup className={TOUCH_FIELD}>
              <InputGroupInput
                id={`${id}-pass`}
                type={showPass ? "text" : "password"}
                autoComplete="current-password"
                autoFocus
                disabled={busy || cooldownSec > 0}
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label={showPass ? "Hide passphrase" : "Show passphrase"}
                  aria-pressed={showPass}
                  onClick={() => setShowPass((v) => !v)}
                >
                  {showPass ? (
                    <EyeOffIcon aria-hidden />
                  ) : (
                    <EyeIcon aria-hidden />
                  )}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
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
                  <LockIcon aria-hidden />
                  Retry in {cooldownSec}s
                </>
              ) : (
                <>
                  <KeyRoundIcon aria-hidden />
                  Unlock vault
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Refresh vault status"
              disabled={busy}
              onClick={onRefresh}
            >
              <RefreshCwIcon aria-hidden />
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
