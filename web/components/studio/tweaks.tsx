"use client"

import { useMemo, useState } from "react"

import { CopyButton } from "@/components/kit/copy-button"
import { NumberField } from "@/components/kit/number-field"
import { Segmented } from "@/components/kit/segmented"
import { Field, FieldLabel } from "@/components/ui/field"
import { Switch } from "@/components/ui/switch"

/** One knob: a set of choices, an on/off, or a number. */
export type Tweak =
  | { label: string; options: readonly string[]; value: string }
  | { label: string; value: boolean }
  | {
      label: string
      value: number
      min?: number
      max?: number
      step?: number
      unit?: string
    }

type Values<T extends Record<string, Tweak>> = {
  [K in keyof T]: T[K] extends { options: readonly (infer O)[] }
    ? O
    : T[K]["value"] extends boolean
      ? boolean
      : T[K]["value"] extends number
        ? number
        : string
}

/**
 * Knobs for a studio page. Declare them once; get the current values and a
 * panel that edits them and copies them as JSON (the answer to "which
 * settings did you like?").
 *
 *   const { values, panel } = useTweaks({
 *     fold: { label: "Fold over labels", options: ["text", "tag"], value: "text" },
 *     tagText: { label: "Tag text", value: 12, min: 10, max: 14, unit: "px" },
 *   })
 */
export function useTweaks<const T extends Record<string, Tweak>>(schema: T) {
  const [state, setState] = useState<Record<string, string | boolean | number>>(
    () =>
      Object.fromEntries(
        Object.entries(schema).map(([key, tweak]) => [key, tweak.value])
      )
  )
  const set = (key: string, value: string | boolean | number) =>
    setState((prev) => ({ ...prev, [key]: value }))
  const json = useMemo(() => JSON.stringify(state, null, 2), [state])

  const panel = (
    <aside
      data-slot="studio-tweaks"
      className="grid gap-4 surface p-(--surface-pad)"
      aria-label="Tweaks"
    >
      <div className="grid gap-3">
        {Object.entries(schema).map(([key, tweak]) => {
          const id = `tweak-${key}`
          const value = state[key]
          if (typeof value === "boolean")
            return (
              <Field key={key} orientation="horizontal" className="min-h-8 py-1.5">
                <Switch
                  id={id}
                  checked={value}
                  onCheckedChange={(next) => set(key, next)}
                />
                <FieldLabel htmlFor={id} className="font-normal">
                  {tweak.label}
                </FieldLabel>
              </Field>
            )
          return (
            <div
              key={key}
              className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1.5"
            >
              <span id={id} className="text-sm">
                {tweak.label}
              </span>
              {"options" in tweak ? (
                <Segmented
                  label={tweak.label}
                  labelledBy={id}
                  value={String(value)}
                  onChange={(next) => set(key, next)}
                  options={tweak.options.map((option) => ({
                    value: option,
                    label: option,
                  }))}
                />
              ) : typeof tweak.value === "boolean" ? null : (
                <NumberField
                  aria-labelledby={id}
                  className="w-32"
                  value={Number(value)}
                  min={tweak.min}
                  max={tweak.max}
                  step={tweak.step}
                  unit={tweak.unit}
                  onValueChange={(next) => set(key, next ?? tweak.value)}
                />
              )}
            </div>
          )
        })}
      </div>
      <div className="grid gap-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Current values</span>
          <CopyButton
            value={json}
            label="tweaks as JSON"
            text="Copy JSON"
            variant="outline"
          />
        </div>
        <pre
          data-slot="studio-json"
          className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs"
        >
          {json}
        </pre>
      </div>
    </aside>
  )

  return { values: state as Values<T>, panel }
}
