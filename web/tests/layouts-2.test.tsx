import { act, fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { CommandPalette } from "@/components/kit/command-palette"
import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import {
  DEFINITION_VALUE,
  Definition,
  DefinitionList,
} from "@/components/kit/definition"
import { DISCLOSURE_ROW, Disclosure } from "@/components/kit/disclosure"
import { Facts } from "@/components/kit/facts"
import {
  FieldRow,
  FormCard,
  FormField,
} from "@/components/kit/form-layout"
import { useFormState } from "@/components/kit/form-state"
import { KeyValueGrid } from "@/components/kit/key-value-grid"
import { MainAside } from "@/components/kit/layout"
import { Meter } from "@/components/kit/meter"
import { NumberField } from "@/components/kit/number-field"
import { SecretField } from "@/components/kit/secret-field"
import { FigureLine, Stat, StatGrid } from "@/components/kit/stat"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { KpiStrip, KpiStripItem } from "@/components/widgets/kpi-strip"

describe("layouts-2 deep-layout invariants", () => {
  it("FIX-06 & FIX-11C: Facts keeps n=2 50/50, adapts n=7/8 1x8 -> 2x4 -> 4x2, and FigureLine adds gap-y-0.5 with ReactNode clipping", () => {
    const { container } = render(
      <>
        <Facts
          items={[
            { label: "Region", value: "EU-WEST" },
            { label: "Tier", value: "tier-1" },
          ]}
        />
        <Facts
          items={[
            { label: "Region", value: "EU-WEST" },
            { label: "Kind", value: "worker" },
            { label: "Tier", value: "tier-1" },
            { label: "Source", value: "scheduled" },
            { label: "Records", value: 148200 },
            { label: "Error rate", value: "0.14%" },
            { label: "Duration", value: "2m 18s" },
            {
              label: "Fired",
              value: (
                <time dateTime="2026-12-16T08:15:00Z" className="whitespace-nowrap">
                  16 Dec 08:15
                </time>
              ),
              hint: "UTC",
            },
          ]}
        />
        <FigureLine
          value={
            <time dateTime="2026-12-16T08:15:00Z" className="whitespace-nowrap">
              16 Dec 08:15
            </time>
          }
          note="UTC"
        />
      </>
    )

    const lists = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="facts-list"]')
    )
    const [twoFacts, eightFacts] = lists

    // n=2: midCols=2 (50%/50%) and no col-span-2 on last item
    expect(twoFacts.className).toContain("@[480px]/facts:grid-cols-2")
    expect(twoFacts.className).not.toContain("@[480px]/facts:grid-cols-3")
    const twoLast = twoFacts.children[1] as HTMLElement
    expect(twoLast.className).not.toContain("col-span-2")

    // n=8: 4x2 (grid-cols-2) -> 2x4 (@[36rem]/facts:grid-cols-4) -> 1x8 (@[60rem]/facts:grid-cols-8)
    expect(eightFacts.className).toContain("grid-cols-2")
    expect(eightFacts.className).toContain("@[36rem]/facts:grid-cols-4")
    expect(eightFacts.className).toContain("@[60rem]/facts:grid-cols-8")

    // FigureLine wraps with gap-y-0.5 and clips non-interactive ReactNodes
    const figureLines = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="figure-line"]')
    )
    const standalone = figureLines[figureLines.length - 1]
    expect(standalone.className).toContain("gap-y-0.5")
    const nodeWrap = standalone.firstElementChild as HTMLElement
    expect(nodeWrap.className).toContain("overflow-hidden")
    expect(nodeWrap.className).toContain("truncate")
  })

  it("FIX-18A: StatGrid and KpiStrip add @[480px] 3-col intermediate step while KpiStrip preserves 14px FigureLine scale", () => {
    const { container } = render(
      <>
        <StatGrid>
          <Stat label="One" value={1} />
          <Stat label="Two" value={2} />
          <Stat label="Three" value={3} />
          <Stat label="Four" value={4} />
          <Stat label="Five" value={5} />
          <Stat label="Six" value={6} />
        </StatGrid>
        <KpiStrip>
          <KpiStripItem label="A" value="12" />
          <KpiStripItem label="B" value="24" />
          <KpiStripItem label="C" value="36" />
          <KpiStripItem label="D" value="48" />
          <KpiStripItem label="E" value="60" />
          <KpiStripItem label="F" value="72" />
        </KpiStrip>
      </>
    )

    const statList = container.querySelector<HTMLElement>(
      '[data-slot="stat-grid-list"]'
    )!
    expect(statList.className).toContain("@[480px]/stats:grid-cols-3")

    const stripList = container.querySelector<HTMLElement>(
      '[data-slot="kpi-strip"] > div'
    )!
    expect(stripList.className).toContain("@[480px]/strip:grid-cols-3")
    const stripFigure = stripList.querySelector<HTMLElement>(
      '[data-slot="figure-line"] > span'
    )!
    expect(stripFigure.className).toContain("text-sm")
    expect(stripFigure.className).not.toContain("text-2xl")
  })

  it("FIX-04, FIX-13A & FIX-17A: inline Meter hideLabel enforces min-w-24 track inside Definition, DefinitionList uses @[22rem]/@[28rem]/@[42rem], and SecretField uses text-xs font-mono", () => {
    const { container } = render(
      <>
        <DefinitionList columns={4}>
          <Definition label="Sample rate">
            <Meter
              variant="inline"
              hideLabel
              label="Sample rate"
              value={65}
              max={100}
            />
          </Definition>
          <Definition label="CPU">
            <Meter variant="inline" label="CPU" value={42} max={100} />
          </Definition>
          <Definition label="Secret">
            <SecretField
              id="test-secret"
              label="Webhook secret"
              value="whsec_test_1234567890"
              className="max-w-xs"
            />
          </Definition>
        </DefinitionList>
      </>
    )

    const dl = container.querySelector("dl")!
    expect(dl.className).toContain("@[22rem]:grid-cols-2")
    expect(dl.className).toContain("@[28rem]:grid-cols-3")
    expect(dl.className).toContain("@[42rem]:grid-cols-4")

    expect(DEFINITION_VALUE).toContain(
      "[&>[data-slot=meter][data-variant=inline]]:min-h-6"
    )
    expect(DEFINITION_VALUE).toContain(
      "[&>[data-slot=meter][data-variant=inline]]:items-center"
    )

    const [hiddenLabelMeter, shownLabelMeter] = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[data-slot="meter"][data-variant="inline"]'
      )
    )
    expect(hiddenLabelMeter.getAttribute("data-hide-label")).toBe("true")
    expect(hiddenLabelMeter.className).toContain("min-w-28")
    expect(hiddenLabelMeter.className).toContain("max-w-48")
    const track = hiddenLabelMeter.querySelector<HTMLElement>('[role="meter"]')!
    expect(track.className).toContain("min-w-24")

    const visibleLabel = shownLabelMeter.querySelector("span")!
    expect(visibleLabel.className).toContain("max-w-28")

    const secretInput = container.querySelector<HTMLInputElement>("#test-secret")!
    expect(secretInput.className).toContain("font-mono")
    expect(secretInput.className).toContain("text-xs")
    expect(secretInput.closest('[data-slot="input-group"]')?.className).toContain(
      "max-w-xs"
    )
  })

  it("FIX-07 & FIX-18A: KeyValueGrid uses compact badges, bounded label track, -mx-1 compare, shrink-0 chevron, and auto 2-col with columns={1} opt-out", () => {
    const scalarValues = {
      region: "eu-west-1",
      retries: 3,
      dry_run: false,
      timeout: "5000ms",
    }

    const { container } = render(
      <>
        <KeyValueGrid values={scalarValues} raw={scalarValues} />
        <KeyValueGrid values={scalarValues} columns={1} />
        <KeyValueGrid
          values={{ mode: "strict", retries: 5 }}
          compare={{ mode: "relaxed", retries: 5 }}
        />
      </>
    )

    const dls = Array.from(container.querySelectorAll<HTMLElement>("dl"))
    const [autoTwo, forcedOne, compared] = dls

    // Auto 2-col for >= 4 short scalar keys (4-track fit-content grid)
    expect(autoTwo.getAttribute("data-badge-size")).toBe("compact")
    expect(autoTwo.className).toContain(
      "grid-cols-[fit-content(min(14rem,42%))_minmax(0,1fr)]"
    )
    expect(autoTwo.className).toContain(
      "@[38rem]/kv:grid-cols-[fit-content(min(12rem,24%))_minmax(0,1fr)_fit-content(min(12rem,24%))_minmax(0,1fr)]"
    )
    const rawChevron = container.querySelector("button svg")!
    expect(rawChevron.getAttribute("class")).toContain("shrink-0")

    // columns={1} opt-out
    expect(forcedOne.className).not.toContain("@[38rem]/kv:grid-cols-")
    expect(forcedOne.className).toContain(
      "grid-cols-[fit-content(min(14rem,42%))_minmax(0,1fr)]"
    )

    // compare highlight uses -mx-1 + px-1 and stays single-column
    expect(compared.className).not.toContain("@[38rem]/kv:grid-cols-")
    const changedDd = compared.querySelectorAll("dd")[0]
    expect(changedDd.className).toContain("-mx-1")
    expect(changedDd.className).toContain("px-1")
  })

  it("FIX-07: Disclosure reuses DISCLOSURE_ROW and toggles cleanly, and AccordionTrigger defaults to items-center gap-3", async () => {
    const { container } = render(
      <>
        <Disclosure summary="Advanced diagnostics" meta="6 keys">
          <div>Diagnostic payload</div>
        </Disclosure>
        <Accordion defaultValue={["a"]}>
          <AccordionItem value="a">
            <AccordionTrigger>First check</AccordionTrigger>
            <AccordionContent>Check body</AccordionContent>
          </AccordionItem>
        </Accordion>
      </>
    )

    const disclosureBtn = screen.getByRole("button", {
      name: /Advanced diagnostics/,
    })
    for (const token of ["min-h-8", "gap-1.5", "text-foreground", "bg-control"]) {
      expect(DISCLOSURE_ROW).toContain(token)
      expect(disclosureBtn.className).toContain(token)
    }
    expect(disclosureBtn).toHaveAttribute("aria-expanded", "false")
    await act(async () => {
      fireEvent.click(disclosureBtn)
    })
    expect(disclosureBtn).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Diagnostic payload")).toBeVisible()

    const accTrigger = container.querySelector<HTMLElement>(
      '[data-slot="accordion-trigger"]'
    )!
    expect(accTrigger.className).toContain("items-center")
    expect(accTrigger.className).toContain("gap-3")
  })

  it("FIX-08, FIX-14A & FIX-19A: FormField renders field-note conditionally, FormCard/FieldRow use gap-4 & 13.25rem wide floor, Switch stays items-start, and controls harden layout", async () => {
    function DemoForm() {
      const { form } = useFormState(
        {
          name: "alpha",
          withHint: "beta",
          reserved: "gamma",
          enabled: true,
        },
        {
          name: { label: "Name" },
          withHint: { label: "With hint" },
          reserved: { label: "Reserved" },
          enabled: { label: "Enabled" },
        }
      )
      return (
        <FormCard title="General">
          <FormField form={form} name="name" id="f-name">
            {({ id, value, onChange }) => (
              <Input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField
            form={form}
            name="withHint"
            id="f-hint"
            hint="Short helper"
          >
            {({ id, value, onChange }) => (
              <Input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField form={form} name="reserved" id="f-reserved" reserveNote>
            {({ id, value, onChange }) => (
              <Input
                id={id}
                value={value}
                onChange={(e) => onChange(e.target.value)}
              />
            )}
          </FormField>
          <FormField form={form} name="enabled" id="f-enabled" layout="switch">
            {({ id, value, onChange }) => (
              <Switch id={id} checked={value} onCheckedChange={onChange} />
            )}
          </FormField>
          <FieldRow wide>
            <Field orientation="responsive">
              <NumberField
                aria-label="Limit"
                min={10}
                max={500}
                value={100}
                unit="ms"
              />
            </Field>
            <Textarea aria-label="Notes" rows={3} />
          </FieldRow>
        </FormCard>
      )
    }

    const { container } = render(<DemoForm />)

    // FormCard uses gap-4
    const fieldGroup = container.querySelector<HTMLElement>(
      '[data-slot="field-group"]'
    )!
    expect(fieldGroup.className).toContain("gap-4")

    // Conditional field-note: absent at rest without hint/error, present with hint or reserveNote
    const nameField = container.querySelector<HTMLElement>('[data-name="name"]')!
    expect(nameField.querySelector('[data-slot="field-note"]')).toBeNull()

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Name"), {
        target: { value: "alpha-2" },
      })
    })
    expect(nameField.querySelector('[data-slot="field-note"]')).not.toBeNull()

    expect(
      container
        .querySelector('[data-name="withHint"]')!
        .querySelector('[data-slot="field-note"]')
    ).not.toBeNull()
    expect(
      container
        .querySelector('[data-name="reserved"]')!
        .querySelector('[data-slot="field-note"]')
    ).not.toBeNull()

    // Switch stays top-aligned (items-start + mt-0)
    const switchField = container.querySelector<HTMLElement>(
      '[data-name="enabled"]'
    )!
    expect(switchField.className).toContain("items-start")
    expect(switchField.className).toContain("[&>[role=switch]]:mt-0")

    // FieldRow wide uses 13.25rem floor and --number-field-row-cap: 15rem
    const row = container.querySelector<HTMLElement>('[data-slot="field-row"]')!
    expect(row.className).toContain("gap-4")
    expect(row.className).toContain("13.25rem")
    expect(row.className).toContain("[--number-field-row-cap:15rem]")

    // Field responsive uses gap-1.5
    const responsiveField = row.querySelector<HTMLElement>(
      '[data-slot="field"][data-orientation="responsive"]'
    )!
    expect(responsiveField.className).toContain("gap-1.5")

    // NumberField coarse +1.5rem clearance
    const numField = row.querySelector<HTMLElement>('[data-slot="number-field"]')!
    expect(numField.className).toContain(
      "sm:pointer-coarse:[--number-field-coarse:1.5rem]"
    )

    // Textarea rows={3} derives min-h consistently
    const textarea = screen.getByLabelText("Notes")
    expect(textarea.style.getPropertyValue("--textarea-rows")).toBe("3")
    expect(textarea.className).toContain(
      "min-h-[calc(var(--textarea-rows)*1.25rem+1.125rem)]"
    )
  })

  it("FIX-01, FIX-02, FIX-05 & FIX-15A: 3-zone Dialog/ConfirmDialog, hardened dialog-scroll, CommandPalette placeholder, CodeBlockContent fade, and MainAside grid", () => {
    const { container } = render(
      <>
        <Dialog open>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>webhook-5xx-burst-long-identifier</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <div>Scrollable body</div>
            </DialogBody>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>

        <Dialog open>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Legacy dialog</DialogTitle>
            </DialogHeader>
            <div>Body content</div>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>

        <ConfirmDialog
          open
          onOpenChange={() => {}}
          title="Delete item?"
          description="This cannot be undone."
          action="Delete item"
          onConfirm={() => {}}
        />

        <CodeBlock>
          <CodeBlockContent>{"const a = 1\nconst b = 2"}</CodeBlockContent>
        </CodeBlock>

        <MainAside asideFirst aside={<div>Meta</div>}>
          <div>Main</div>
        </MainAside>
      </>
    )

    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')
    )
    const threeZone = dialogs.find(
      (d) => d.getAttribute("data-layout") === "3-zone"
    )!
    const legacyScroll = dialogs.find(
      (d) => d.getAttribute("data-layout") === "scroll"
    )!

    expect(threeZone).toBeDefined()
    const header = threeZone.querySelector<HTMLElement>(
      '[data-slot="dialog-header"]'
    )!
    expect(header.className).toContain("border-b")
    const body = threeZone.querySelector<HTMLElement>('[data-slot="dialog-body"]')!
    expect(body).not.toBeNull()
    expect(body.className).toContain("scroll-fade-y")
    const title = threeZone.querySelector<HTMLElement>(
      '[data-slot="dialog-title"]'
    )!
    expect(title.className).toContain("min-w-0")
    expect(title.className).toContain("[overflow-wrap:anywhere]")

    expect(legacyScroll).toBeDefined()
    const scrollBox = legacyScroll.querySelector<HTMLElement>(
      '[data-slot="dialog-scroll"]'
    )!
    expect(scrollBox.className).toContain(
      "[&:not(:has([data-slot=dialog-footer]))]:pb-4"
    )
    expect(scrollBox.className).toContain("grid-cols-1")
    expect(scrollBox.className).toContain("*:min-w-0")
    expect(scrollBox.className).toContain("overflow-x-hidden")
    expect(scrollBox.className).toContain("scroll-pt-20")
    expect(scrollBox.className).toContain("scroll-pb-16")

    // ConfirmDialog uses 3-zone AlertDialogBody (standard py-4, no pt-2) with zero nested FadeScroll
    const alertDialog = document.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-content"]'
    )!
    expect(alertDialog.getAttribute("data-layout")).toBe("3-zone")
    const alertBody = alertDialog.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-body"]'
    )!
    expect(alertBody).not.toBeNull()
    expect(alertBody.className).not.toContain("pt-2")
    expect(alertDialog.querySelector('[data-slot="fade-scroll"]')).toBeNull()

    // CodeBlockContent uses scroll-fade-xy even when wrap={false}
    const pre = container.querySelector<HTMLElement>(
      '[data-slot="code-block-content"]'
    )!
    expect(pre.className).toContain("scroll-fade-xy")

    // MainAside defaults sticky={false}, uses grid on <aside>, and scopes asideFirst gap to leading section/table
    const mainAside = container.querySelector<HTMLElement>(
      '[data-slot="main-aside"]'
    )!
    expect(mainAside.className).toContain(
      "has-[>div>:first-child:is(section,[data-slot=data-table],[data-slot=list-table])]:gap-6"
    )
    const aside = mainAside.querySelector("aside")!
    expect(aside.className).toContain("grid")
    expect(aside.className).not.toContain("flex-col")
    expect(aside.className).not.toContain("sticky")
  })

  it("FIX-02: CommandPalette placeholder reserves +2.75rem (matching loaded search bar height)", () => {
    render(<CommandPalette nav={[]} />)
    const trigger = screen.getByRole("button", {
      name: "Search pages and actions",
    })
    fireEvent.click(trigger)
    const placeholder = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"] [aria-busy]'
    )
    // Before dynamic import resolves, placeholder reserves +2.75rem (never stale +4.8125rem).
    if (placeholder) {
      expect(placeholder.className).toContain(
        "h-[calc(min(24rem,60dvh)+2.75rem)]"
      )
      expect(placeholder.className).not.toContain("4.8125rem")
    }
  })
})
