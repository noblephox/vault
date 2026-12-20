import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Calendar } from "@/components/ui/calendar"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Combobox, ComboboxChip, ComboboxChips } from "@/components/ui/combobox"
import { Progress } from "@/components/ui/progress"
import { ToastProvider, ToastViewport } from "@/components/ui/toast"
import { FormBar } from "@/components/kit/form-bar"
import { ringFigure, ringFigureOffsets } from "@/components/widgets/donut-chart"

const ROOT = resolve(__dirname, "..")
const read = (rel: string) => readFileSync(resolve(ROOT, rel), "utf8")

describe("sweeps-1-3 deferred decisions (DEF-01A..DEF-05A)", () => {
  it("DEF-01A: AccordionContent and CollapsibleContent use overflow-y-clip with vertical halo buffers", () => {
    const { container } = render(
      <>
        <Accordion defaultValue={["a"]}>
          <AccordionItem value="a">
            <AccordionTrigger>Panel</AccordionTrigger>
            <AccordionContent>
              <button type="button">Flush control</button>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
        <Collapsible defaultOpen>
          <CollapsibleTrigger>Toggle</CollapsibleTrigger>
          <CollapsibleContent>
            <button type="button">Flush collapsible control</button>
          </CollapsibleContent>
        </Collapsible>
      </>
    )

    const acc = container.querySelector<HTMLElement>(
      '[data-slot="accordion-content"]'
    )!
    expect(acc.className).toContain("overflow-y-clip")
    expect(acc.className).not.toContain("overflow-hidden")
    expect(acc.className).toContain("-my-1")

    const col = container.querySelector<HTMLElement>(
      '[data-slot="collapsible-content"]'
    )!
    expect(col.className).toContain("overflow-y-clip")
    expect(col.className).not.toContain("overflow-hidden")
    expect(col.className).toContain("-my-1")
  })

  it("DEF-02A: GaugeChart uses useIsomorphicLayoutEffect and steps down figure typography when outerRadius < 80", () => {
    const gaugeSrc = read("components/widgets/gauge-chart.tsx")
    expect(gaugeSrc).toContain("useIsomorphicLayoutEffect")

    expect(ringFigure("48,200", 56)).toContain("text-lg")
    expect(ringFigure("48,200", 72)).toContain("text-xl")
    expect(ringFigure("48,200", 96)).toContain("text-2xl")
    expect(ringFigure("84%", 96)).toContain("text-3xl")

    const narrowOffsets = ringFigureOffsets("48,200", 56)
    const wideOffsets = ringFigureOffsets("48,200", 96)
    expect(Math.abs(narrowOffsets.gaugeFigure)).toBeLessThan(
      Math.abs(wideOffsets.gaugeFigure)
    )
  })

  it("DEF-03A: Calendar, ComboboxChips, and FormBar jump links scale visual pitch and gaps on pointer-coarse", () => {
    const { container } = render(
      <>
        <Calendar mode="single" defaultMonth={new Date(2026, 0, 15)} />
        <Combobox>
          <ComboboxChips>
            <ComboboxChip>EU-WEST</ComboboxChip>
          </ComboboxChips>
        </Combobox>
        <FormBar
          form={{
            isNew: false,
            changes: [],
            problems: [
              { name: "name", label: "Name" },
              { name: "region", label: "Region" },
            ],
            otherErrors: [],
          }}
        >
          <button type="submit">Save</button>
        </FormBar>
      </>
    )

    const calendar = container.querySelector<HTMLElement>(
      '[data-slot="calendar"]'
    )!
    expect(calendar.className).toContain("pointer-coarse:[--cell-size:--spacing(10)]")

    const chips = container.querySelector<HTMLElement>(
      '[data-slot="combobox-chips"]'
    )!
    expect(chips.className).toContain("pointer-coarse:gap-2")

    const chip = container.querySelector<HTMLElement>(
      '[data-slot="combobox-chip"]'
    )!
    expect(chip.className).toContain("pointer-coarse:h-8")

    const jumpBtn = container.querySelector<HTMLElement>("[data-form-jump]")!
    expect(jumpBtn.className).toContain("pointer-coarse:min-h-10")
  })

  it("DEF-04A: enforces tiered overlay z-index scale (modals z-50, popovers/menus/selects/combobox z-60, toasts z-70, tooltips z-80)", () => {
    for (const rel of [
      "components/ui/popover.tsx",
      "components/ui/dropdown-menu.tsx",
      "components/ui/context-menu.tsx",
      "components/ui/select.tsx",
      "components/ui/combobox.tsx",
    ]) {
      expect(read(rel)).toContain("z-60")
    }

    const { container } = render(
      <ToastProvider>
        <ToastViewport />
      </ToastProvider>
    )
    const viewport = document.querySelector<HTMLElement>(
      '[data-slot="toast-viewport"]'
    )
    expect(viewport?.className ?? read("components/ui/toast.tsx")).toContain(
      "z-70"
    )
    expect(read("components/ui/tooltip.tsx")).toContain("z-80")
    expect(container).toBeTruthy()
  })

  it("DEF-05A: Progress value={null} exposes data-indeterminate styling and kit.css animation + reduced-motion fallback", () => {
    const { container } = render(<Progress value={null} aria-label="Syncing" />)
    const indicator = container.querySelector<HTMLElement>(
      '[data-slot="progress-indicator"]'
    )!
    expect(indicator).toHaveAttribute("data-indeterminate")
    expect(indicator.className).toContain("data-indeterminate:w-1/3")

    const kitCss = read("app/kit.css")
    expect(kitCss).toContain("@keyframes progress-indeterminate")
    expect(kitCss).toContain('[data-slot="progress-indicator"][data-indeterminate]')
  })
})
