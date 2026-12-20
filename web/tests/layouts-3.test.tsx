import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { ConfirmDialog } from "@/components/kit/confirm-dialog"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Facts } from "@/components/kit/facts"
import { FormCard, FormField } from "@/components/kit/form-layout"
import { useFormState } from "@/components/kit/form-state"
import { KeyValueGrid } from "@/components/kit/key-value-grid"
import { MainAside } from "@/components/kit/layout"
import { Section } from "@/components/kit/page-header"
import { SecretField } from "@/components/kit/secret-field"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Command, CommandInput } from "@/components/ui/command"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"

describe("layouts-3 layout, modal, and form invariants", () => {
  it("FIX-01A & FIX-02A: MainAside defaults sticky=false and width='md' (minmax(20rem,32%)), opting into sticky only when requested", () => {
    const { container } = render(
      <>
        <MainAside aside={<div>Static rail</div>}>
          <div>Main</div>
        </MainAside>
        <MainAside sticky aside={<div>Live inspector</div>}>
          <div>Feed</div>
        </MainAside>
      </>
    )

    const grids = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="main-aside"]')
    )
    const [defaultAside, stickyAside] = grids

    expect(defaultAside.className).toContain(
      "@min-[56rem]/page:grid-cols-[minmax(0,1fr)_minmax(20rem,32%)]"
    )
    const defaultRail = defaultAside.querySelector("aside")!
    expect(defaultRail.className).not.toContain("sticky")

    const liveRail = stickyAside.querySelector("aside")!
    expect(liveRail.className).toContain("@min-[56rem]/page:sticky")
    expect(liveRail.className).toContain("@min-[56rem]/page:top-6")
  })

  it("FIX-02A: DefinitionList uses @[22rem], @[28rem], and @[42rem] thresholds (never @[18rem])", () => {
    const { container } = render(
      <DefinitionList columns={4}>
        <Definition label="Region">EU-WEST</Definition>
        <Definition label="Owner">Soren Lindqvist</Definition>
        <Definition label="Job">job-grp-eu-payments</Definition>
        <Definition label="Created">2026-12-16</Definition>
      </DefinitionList>
    )

    const dl = container.querySelector("dl")!
    expect(dl.className).toContain("@[22rem]:grid-cols-2")
    expect(dl.className).toContain("@[28rem]:grid-cols-3")
    expect(dl.className).toContain("@[42rem]:grid-cols-4")
    expect(dl.className).not.toContain("@[18rem]:grid-cols-2")
  })

  it("FIX-04A: KeyValueGrid uses fit-content(min(14rem,42%)) label track (never definite minmax(7rem,...)) and 4-track auto 2-col", () => {
    const { container } = render(
      <>
        <KeyValueGrid
          columns={1}
          values={{ runtime: "worker-3.2", region: "eu-west-1" }}
        />
        <KeyValueGrid
          values={{
            region: "eu-west-1",
            retries: 3,
            timeout: "5000ms",
            dry_run: false,
          }}
        />
      </>
    )

    const [single, autoTwo] = Array.from(
      container.querySelectorAll<HTMLElement>("dl")
    )
    expect(single.className).toContain(
      "grid-cols-[fit-content(min(14rem,42%))_minmax(0,1fr)]"
    )
    expect(single.className).not.toContain("minmax(7rem")

    expect(autoTwo.className).toContain(
      "grid-cols-[fit-content(min(14rem,42%))_minmax(0,1fr)]"
    )
    expect(autoTwo.className).toContain(
      "@[38rem]/kv:grid-cols-[fit-content(min(12rem,24%))_minmax(0,1fr)_fit-content(min(12rem,24%))_minmax(0,1fr)]"
    )
    expect(autoTwo.className).not.toContain("minmax(7rem")
  })

  it("FIX-05A & FIX-16: Section header row uses framed-aware optical symmetry (data-has-note/data-has-actions), Facts 8-item preserves first:pl-4 last:pr-4, and AccordionTrigger uses border-0", () => {
    const { container } = render(
      <>
        <Section title="Shard breakdown" note="4 partitions">
          <div>Table</div>
        </Section>
        <Facts
          items={[
            { label: "A", value: "1" },
            { label: "B", value: "2" },
            { label: "C", value: "3" },
            { label: "D", value: "4" },
            { label: "E", value: "5" },
            { label: "F", value: "6" },
            { label: "G", value: "7" },
            { label: "H", value: "8" },
          ]}
        />
        <Accordion defaultValue={["a"]}>
          <AccordionItem value="a">
            <AccordionTrigger>Check 1</AccordionTrigger>
            <AccordionContent>Details</AccordionContent>
          </AccordionItem>
        </Accordion>
      </>
    )

    const section = container.querySelector<HTMLElement>(
      '[data-slot="section"]'
    )!
    const sectionHeader = container.querySelector<HTMLElement>(
      '[data-slot="section-header"]'
    )!
    expect(section).toHaveAttribute("data-inset", "auto")
    expect(sectionHeader).toHaveAttribute("data-has-note", "")
    expect(sectionHeader).not.toHaveAttribute("data-has-actions")
    expect(sectionHeader.className).toContain("items-baseline")

    const factsList = container.querySelector<HTMLElement>(
      '[data-slot="facts-list"]'
    )!
    expect(factsList.className).toContain("@[60rem]/facts:*:first:pl-4")
    expect(factsList.className).toContain("@[60rem]/facts:*:last:pr-4")

    const trigger = container.querySelector<HTMLElement>(
      '[data-slot="accordion-trigger"]'
    )!
    expect(trigger.className).toContain("border-0")
    expect(trigger.className).toContain("-mx-1.5")
    expect(trigger.className).toContain("px-1.5")
  })

  it("FIX-06A, FIX-07A, FIX-08A, FIX-11 & FIX-12: Dialog presets clamp viewport margins, headers have border-b py-3.5, AlertDialogHeader left-aligns, DialogBody scrollable toggles cleanly, ConfirmDialog has py-4 and no resting spinner, and CommandInput prevents iOS zoom", () => {
    render(
      <>
        <Dialog open>
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>Scrollable dialog</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <div>Body</div>
            </DialogBody>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>

        <Dialog open>
          <DialogContent size="xl">
            <DialogHeader>
              <DialogTitle>Effective policy JSON</DialogTitle>
            </DialogHeader>
            <DialogBody scrollable={false}>
              <div>Inner code scroller</div>
            </DialogBody>
            <DialogFooter showCloseButton />
          </DialogContent>
        </Dialog>

        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Alert title</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogBody>
              <AlertDialogDescription>Body text</AlertDialogDescription>
            </AlertDialogBody>
            <AlertDialogFooter />
          </AlertDialogContent>
        </AlertDialog>

        <ConfirmDialog
          open
          onOpenChange={() => {}}
          title="Delete rule?"
          description="This cannot be undone."
          action="Delete rule"
          onConfirm={() => {}}
        />

        <Command>
          <CommandInput placeholder="Search..." />
        </Command>
      </>
    )

    const lgDialog = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"][data-size="lg"]'
    )!
    const xlDialog = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"][data-size="xl"]'
    )!
    expect(lgDialog.className).toContain("sm:max-w-[min(42rem,calc(100%-2rem))]")
    expect(xlDialog.className).toContain("sm:max-w-[min(56rem,calc(100%-2rem))]")

    const dialogHeader = lgDialog.querySelector<HTMLElement>(
      '[data-slot="dialog-header"]'
    )!
    expect(dialogHeader.className).toContain(
      "group-data-[layout=3-zone]/dialog-content:border-b"
    )
    expect(dialogHeader.className).toContain(
      "group-data-[layout=3-zone]/dialog-content:py-3.5"
    )

    const scrollableBody = lgDialog.querySelector<HTMLElement>(
      '[data-slot="dialog-body"]'
    )!
    expect(scrollableBody.getAttribute("tabindex")).toBe("0")
    expect(scrollableBody.className).toContain("scroll-fade-y")

    const innerScrollBody = xlDialog.querySelector<HTMLElement>(
      '[data-slot="dialog-body"]'
    )!
    expect(innerScrollBody.getAttribute("tabindex")).toBeNull()
    expect(innerScrollBody.className).not.toContain("scroll-fade-y")
    expect(innerScrollBody.className).toContain("overflow-hidden")

    const alertHeaders = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-header"]')
    )
    for (const ah of alertHeaders) {
      expect(ah.className).toContain("place-items-start")
      expect(ah.className).toContain("text-left")
      expect(ah.className).toContain(
        "group-data-[layout=3-zone]/alert-dialog-content:border-b"
      )
      expect(ah.className).toContain(
        "group-data-[layout=3-zone]/alert-dialog-content:py-3.5"
      )
    }

    const alertDesc = document.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-description"]'
    )!
    expect(alertDesc.className).not.toContain("text-balance")

    const confirmAlert = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="alert-dialog-content"]')
    ).find((el) => el.textContent?.includes("Delete rule?"))!
    const confirmBody = confirmAlert.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-body"]'
    )!
    expect(confirmBody.className).toContain("py-4")
    expect(confirmBody.className).not.toContain("pt-2")
    const confirmSpinner = confirmAlert.querySelector('[data-slot="spinner"]')
    expect(confirmSpinner?.getAttribute("class")).toContain("animate-none")

    const cmdInput = document.querySelector<HTMLElement>(
      '[data-slot="command-input"]'
    )!
    expect(cmdInput.className).toContain("max-sm:text-base")
    expect(cmdInput.className).toContain("pointer-coarse:text-base")
  })

  it("FIX-13 & FIX-14: FormField layout='switch' stays items-start even with a hint, and SecretField addon has py-0 and mr-0", () => {
    function SwitchAndSecretForm() {
      const { form } = useFormState(
        { autoRetry: true },
        { autoRetry: { label: "Auto-retry failed batches" } }
      )
      return (
        <FormCard title="Runtime">
          <FormField
            form={form}
            name="autoRetry"
            id="f-auto-retry"
            layout="switch"
            hint="Automatically requeue failed batches with exponential backoff up to the retry cap."
          >
            {({ id, value, onChange }) => (
              <Switch id={id} checked={value} onCheckedChange={onChange} />
            )}
          </FormField>
          <SecretField
            id="f-secret"
            label="Webhook secret"
            value="whsec_live_1234567890abcdef"
            onRotate={() => {}}
          />
        </FormCard>
      )
    }

    const { container } = render(<SwitchAndSecretForm />)

    const switchField = container.querySelector<HTMLElement>(
      '[data-name="autoRetry"]'
    )!
    expect(switchField.className).toContain("items-start")
    expect(switchField.className).toContain("has-[>[role=switch]]:items-start")
    expect(switchField.className).toContain("[&>[role=switch]]:mt-0")
    expect(switchField.querySelector('[data-slot="field-note"]')).not.toBeNull()

    const addon = container.querySelector<HTMLElement>(
      '[data-slot="input-group-addon"]'
    )!
    expect(addon.className).toContain("py-0")
    expect(addon.className).toContain("has-[>button]:mr-0")
    expect(addon.className).not.toContain("mr-[-0.3rem]")
  })
})
