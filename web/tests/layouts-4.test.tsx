import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, render, screen } from "@testing-library/react"
import { InboxIcon, PencilIcon, SparklesIcon } from "lucide-react"
import { afterEach, describe, expect, it } from "vitest"

import { CappedList } from "@/components/kit/capped-list"
import { DateField } from "@/components/kit/date-field"
import { FilterField } from "@/components/kit/filter-bar"
import { DialogError } from "@/components/kit/form-errors"
import { KeyValueGrid } from "@/components/kit/key-value-grid"
import { Section } from "@/components/kit/page-header"
import { RowMenu } from "@/components/kit/row-menu"
import { EmptyState, LoadingState, NoMatches } from "@/components/kit/states"
import { StatusBadge } from "@/components/kit/status-badge"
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
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import {
  CARD_BLEED,
  CARD_INSET,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { Item, ItemContent, ItemTitle } from "@/components/ui/item"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Delta } from "@/components/widgets/delta"

const ROOT = join(__dirname, "..")

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
}

if (
  typeof Element !== "undefined" &&
  typeof Element.prototype.scrollIntoView !== "function"
) {
  Element.prototype.scrollIntoView = () => {}
}

afterEach(cleanup)

describe("layouts-4 padding architecture and invariants", () => {
  it("FIX-01 & FIX-20: defines the 5 semantic padding tokens and contextual pill/tag tokens in app/kit.css", () => {
    const kitCss = readFileSync(join(ROOT, "app/kit.css"), "utf8")
    for (const token of [
      "--page-px:",
      "--card-spacing:",
      "--strip-px:",
      "--strip-py:",
      "--overlay-px:",
      "--popover-pad:",
      "--pill-px:",
      "--tag-h:",
      "--row-pad-top:",
      "--row-pad-bottom:",
    ]) {
      expect(kitCss).toContain(token)
    }
  })

  it("FIX-17: Delta look='badge' uses px-(--pill-px) (no hardcoded px-1.5/px-2) and look='text' omits pill padding", () => {
    const { container } = render(
      <>
        <Delta value={12.5} text="+12.5%" />
        <Delta value={-3.1} text="-3.1%" look="text" />
      </>
    )
    const [badgeDelta, textDelta] = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="delta"]')
    )
    expect(badgeDelta.className).toContain("px-(--pill-px)")
    expect(badgeDelta.className).not.toMatch(/(?:^|\s)px-1\.5(?:\s|$)/)
    expect(badgeDelta.className).not.toContain("in-data-[badge-size=regular]:px-2")
    expect(textDelta.className).not.toContain("px-(--pill-px)")
  })

  it("FIX-09 & FIX-20: Badge supports size='compact'|'regular' with proportional icon trim, and StatusBadge trims its leading icon side", () => {
    const { container } = render(
      <>
        <Badge size="compact">
          <SparklesIcon aria-hidden />
          Beta
        </Badge>
        <Badge size="regular">Featured</Badge>
        <StatusBadge
          size="regular"
          look={{ tone: "ok", label: "Healthy" }}
        />
      </>
    )

    const [compactBadge, regularBadge, statusBadge] = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="badge"]')
    )
    expect(compactBadge).toHaveAttribute("data-badge-size", "compact")
    expect(regularBadge).toHaveAttribute("data-badge-size", "regular")
    expect(compactBadge.className).toContain("px-(--pill-px)")
    expect(compactBadge.className).toContain(
      "has-[>svg:first-child:not(:last-child)]:ps-[calc(var(--pill-px)-0.125rem)]"
    )
    expect(compactBadge.className).toContain(
      "has-[>svg:last-child:not(:first-child)]:pe-[calc(var(--pill-px)-0.125rem)]"
    )

    expect(statusBadge).toHaveAttribute("data-badge-size", "regular")
    expect(statusBadge.className).toContain("px-(--pill-px)")
    expect(statusBadge.className).toContain("ps-[calc(var(--pill-px)-0.125rem)]")
  })

  it("FIX-02: EmptyState, NoMatches, LoadingState, and Accordion apply in-data-[slot=card-content] padding negotiation", () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>States in CardContent</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            icon={InboxIcon}
            title="Nothing yet"
            description="No events recorded."
          />
          <NoMatches what="events" />
          <LoadingState delay={0} />
          <Accordion defaultValue={["a"]}>
            <AccordionItem value="a">
              <AccordionTrigger>Check 1</AccordionTrigger>
              <AccordionContent>Details</AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>
    )

    const empty = container.querySelector<HTMLElement>('[data-slot="empty"]')!
    expect(empty.className).toContain("in-data-[slot=card-content]:p-0")

    const noMatches = container.querySelector<HTMLElement>(
      '[data-slot="no-matches"]'
    )!
    expect(noMatches.className).toContain("in-data-[slot=card-content]:p-0")

    const loading = container.querySelector<HTMLElement>('[role="status"]')!
    expect(loading.className).toContain("in-data-[slot=card-content]:py-2")

    const accordion = container.querySelector<HTMLElement>(
      '[data-slot="accordion"]'
    )!
    expect(accordion.className).toContain(
      "in-data-[slot=card-content]:-mx-(--card-spacing)"
    )
    expect(accordion.className).toContain(
      "in-data-[slot=card-content]:first:-mt-(--card-spacing)"
    )
    expect(accordion.className).toContain(
      "in-data-[slot=card-content]:last:-mb-(--card-spacing)"
    )

    const trigger = container.querySelector<HTMLElement>(
      '[data-slot="accordion-trigger"]'
    )!
    expect(trigger.className).toContain(
      "not-disabled:not-aria-disabled:hover:**:data-[slot=accordion-trigger-indicator]:bg-hover"
    )
    expect(trigger.className).not.toContain("hover:bg-table-hover")
    expect(
      trigger.querySelector('[data-slot="accordion-trigger-indicator"]')
    ).not.toBeNull()
  })

  it("FIX-15: CodeBlock floating CodeBlockActions reserves pe-10/pe-9 clearance and size='sm' footer adds pb-1.5", () => {
    const { container } = render(
      <TooltipProvider>
        <CodeBlock size="sm">
          <CodeBlockActions>
            <CodeBlockCopyButton value="hello" label="snippet" />
          </CodeBlockActions>
          <CodeBlockContent>
            <CodeBlockLine>const x = 1</CodeBlockLine>
          </CodeBlockContent>
          <CodeBlockFooter>JSON</CodeBlockFooter>
        </CodeBlock>
        <CodeBlock size="sm">
          <CodeBlockHeader>
            <CodeBlockTitle>payload.json</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent>
            <CodeBlockLine>{"{}"}</CodeBlockLine>
          </CodeBlockContent>
        </CodeBlock>
      </TooltipProvider>
    )

    const content = container.querySelector<HTMLElement>(
      '[data-slot="code-block-content"]'
    )!
    expect(content.className).toContain(
      "group-has-[>[data-slot=code-block-actions]]/code-block:pe-10"
    )
    expect(content.className).toContain(
      "group-data-[size=sm]/code-block:group-has-[>[data-slot=code-block-actions]]/code-block:pe-9"
    )
    expect(content.className).toContain(
      "group-data-[size=sm]/code-block:group-has-data-[slot=code-block-footer]/code-block:pb-1.5"
    )

    const line = container.querySelector<HTMLElement>(
      '[data-slot="code-block-line"]'
    )!
    expect(line.className).toContain(
      "group-has-[>[data-slot=code-block-actions]]/code-block:pe-10"
    )
    expect(line.className).toContain(
      "group-data-[size=sm]/code-block:group-has-[>[data-slot=code-block-actions]]/code-block:pe-9"
    )

    const header = container.querySelector<HTMLElement>(
      '[data-slot="code-block-header"]'
    )!
    expect(header.className).toContain("border-b")
    expect(header.className).toContain("border-border")
    expect(header.className).toContain(
      "group-data-[variant=destructive]/code-block:border-danger-edge"
    )
  })

  it("FIX-01 & FIX-15: Card includes has-[>img:last-child]:pb-0 and exports canonical CARD_BLEED and CARD_INSET", () => {
    expect(CARD_BLEED).toContain("--card-spacing")
    expect(CARD_INSET).toContain("--card-spacing")
    const { container } = render(
      <Card>
        <CardContent>Body</CardContent>
      </Card>
    )
    const card = container.querySelector<HTMLElement>('[data-slot="card"]')!
    expect(card.className).toContain("has-[>img:last-child]:pb-0")
  })

  it("FIX-15: KeyValueGrid columns={2} with compare uses mr-* instead of pr-4 on even dd cells", () => {
    const { container } = render(
      <KeyValueGrid
        columns={2}
        order={["a", "b", "c", "d"]}
        values={{ a: "new", b: "same", c: "same", d: "same" }}
        compare={{ a: "old", b: "same", c: "same", d: "same" }}
      />
    )
    const dds = Array.from(container.querySelectorAll<HTMLElement>("dd"))
    expect(dds[0].className).toContain("-mx-1")
    expect(dds[0].className).toContain("px-1")
    expect(dds[0].className).toContain("@[38rem]/kv:mr-3")
    expect(dds[0].className).not.toContain("@[38rem]/kv:pr-4")

    expect(dds[2].className).toContain("@[38rem]/kv:mr-4")
    expect(dds[2].className).not.toContain("@[38rem]/kv:pr-4")
  })

  it("FIX-17: SelectGroup and CommandGroup do not double-pad inside their p-1 popup/list shells", () => {
    render(
      <>
        <Select open value="a" onValueChange={() => {}}>
          <SelectTrigger aria-label="Region">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="a">EU-WEST</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Command>
          <CommandList>
            <CommandGroup heading="Actions">
              <CommandItem>Create item</CommandItem>
            </CommandGroup>
            <CommandSeparator />
          </CommandList>
        </Command>
      </>
    )

    const selectContent = document.querySelector<HTMLElement>(
      '[data-slot="select-content"]'
    )!
    const selectGroup = document.querySelector<HTMLElement>(
      '[data-slot="select-group"]'
    )!
    const selectList = selectContent.querySelector<HTMLElement>(
      '[role="listbox"]'
    )!
    expect(selectList.className.split(/\s+/)).toContain("p-1")
    expect(selectGroup.className.split(/\s+/)).not.toContain("p-1")

    const cmdList = document.querySelector<HTMLElement>(
      '[data-slot="command-list"]'
    )!
    const cmdGroup = document.querySelector<HTMLElement>(
      '[data-slot="command-group"]'
    )!
    const cmdSep = document.querySelector<HTMLElement>(
      '[data-slot="command-separator"]'
    )!
    expect(cmdList.className.split(/\s+/)).toContain("p-1")
    expect(cmdGroup.className.split(/\s+/)).toContain("p-0")
    expect(cmdGroup.className.split(/\s+/)).not.toContain("p-1")
    expect(cmdSep.className).toContain("-mx-1")
    expect(cmdSep.className).toContain("my-1")
  })

  it("FIX-17: ContextMenu inset aligns to pl-8 across Label, Item, and SubTrigger", () => {
    render(
      <ContextMenu open onOpenChange={() => {}}>
        <ContextMenuTrigger>
          <span>Area</span>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuLabel inset>Group</ContextMenuLabel>
            <ContextMenuItem inset>Rename</ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSub>
            <ContextMenuSubTrigger inset>Move to</ContextMenuSubTrigger>
          </ContextMenuSub>
        </ContextMenuContent>
      </ContextMenu>
    )

    for (const slot of [
      "context-menu-label",
      "context-menu-item",
      "context-menu-sub-trigger",
    ]) {
      const el = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!
      expect(el.className).toContain("data-inset:pl-8")
      expect(el.className).not.toContain("data-inset:pl-7")
    }
  })

  it("FIX-05 & FIX-19: DialogHeader and SheetHeader gate pr-12 on direct close button and all 4 overlay headers unify on py-3.5", () => {
    render(
      <>
        <Dialog open>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>No close button</DialogTitle>
            </DialogHeader>
            <DialogBody>Body</DialogBody>
          </DialogContent>
        </Dialog>
        <Sheet open>
          <SheetContent showCloseButton={false}>
            <SheetHeader>
              <SheetTitle>No close sheet</SheetTitle>
            </SheetHeader>
            <SheetBody>Body</SheetBody>
          </SheetContent>
        </Sheet>
        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Alert</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogBody>Body</AlertDialogBody>
          </AlertDialogContent>
        </AlertDialog>
        <Drawer open>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Drawer</DrawerTitle>
            </DrawerHeader>
            <DrawerBody>Body</DrawerBody>
          </DrawerContent>
        </Drawer>
      </>
    )

    const dialogContent = document.querySelector<HTMLElement>(
      '[data-slot="dialog-content"]'
    )!
    expect(
      dialogContent.querySelector(':scope > [data-slot="dialog-close"]')
    ).toBeNull()
    const dialogHeader = dialogContent.querySelector<HTMLElement>(
      '[data-slot="dialog-header"]'
    )!
    expect(dialogHeader.className).toContain(
      "group-data-[layout=3-zone]/dialog-content:py-3.5"
    )
    expect(dialogHeader.className).toContain(
      "group-has-[>[data-slot=dialog-close]]/dialog-content:pr-12"
    )
    expect(dialogHeader.className).not.toMatch(/(?:^|\s)pr-12(?:\s|$)/)

    const sheetContent = document.querySelector<HTMLElement>(
      '[data-slot="sheet-content"]'
    )!
    expect(
      sheetContent.querySelector(':scope > [data-slot="sheet-close"]')
    ).toBeNull()
    const sheetHeader = sheetContent.querySelector<HTMLElement>(
      '[data-slot="sheet-header"]'
    )!
    expect(sheetHeader.className).toContain("py-3.5")
    expect(sheetHeader.className).toContain(
      "group-has-[>[data-slot=sheet-close]]/sheet-content:pr-12"
    )
    expect(sheetHeader.className).not.toMatch(/(?:^|\s)pr-12(?:\s|$)/)

    const alertHeader = document.querySelector<HTMLElement>(
      '[data-slot="alert-dialog-header"]'
    )!
    expect(alertHeader.className).toContain(
      "group-data-[layout=3-zone]/alert-dialog-content:py-3.5"
    )
    expect(alertHeader.className).toContain(
      "group-data-[layout=scroll]/alert-dialog-content:py-3.5"
    )

    const drawerHeader = document.querySelector<HTMLElement>(
      '[data-slot="drawer-header"]'
    )!
    expect(drawerHeader.className).toContain("py-3.5")
  })

  it("FIX-07 & FIX-16: DateField aligns to pl-2.5/pr-8 standalone and omits hidden chevron when active+clearable in FilterField", () => {
    const { container } = render(
      <>
        <DateField
          aria-label="Run date"
          value="2026-12-17"
          onChange={() => {}}
          clearable
        />
        <FilterField id="created" label="Created" active onClear={() => {}}>
          <DateField value="2026-12-17" onChange={() => {}} />
        </FilterField>
      </>
    )

    const standaloneBtn = screen.getByRole("button", { name: /^Run date:/ })
    expect(standaloneBtn.className).toContain("pl-2.5")
    expect(standaloneBtn.className).toContain("pr-8")
    expect(standaloneBtn.className).not.toMatch(/(?:^|\s)pr-7(?:\s|$)/)

    const filterTrigger = container.querySelector<HTMLButtonElement>(
      '[data-slot="filter-field"] button[data-active="true"]'
    )!
    // Active+clearable filter trigger renders only the leading Calendar icon (no hidden trailing ChevronDownIcon).
    expect(filterTrigger.querySelectorAll("svg")).toHaveLength(1)
  })

  it("FIX-16: single-item RowMenu (data-slot='row-action') includes table-cell -mr-1.5 and -my-0.5", () => {
    render(
      <TooltipProvider>
        <RowMenu
          label="Actions for item-1"
          items={[
            {
              label: "Edit item",
              icon: PencilIcon,
              onSelect: () => {},
            },
          ]}
        />
      </TooltipProvider>
    )
    const actionBtn = screen.getByRole("button", { name: "Edit item" })
    expect(actionBtn).toHaveAttribute("data-slot", "row-action")
    expect(actionBtn.className).toContain("in-data-[slot=table-cell]:-mr-1.5")
    expect(actionBtn.className).toContain("in-data-[slot=table-cell]:-my-0.5")
  })

  it("FIX-05: DialogError renders role='alert', data-slot='dialog-error', px-3 py-2, and returns null when empty", () => {
    const { container, rerender } = render(<DialogError message="" />)
    expect(container.firstChild).toBeNull()

    rerender(<DialogError message="Server rejected changes." />)
    const alert = screen.getByRole("alert")
    expect(alert).toHaveAttribute("data-slot", "dialog-error")
    expect(alert).toHaveAttribute("tabindex", "-1")
    expect(alert.className).toContain("px-3")
    expect(alert.className).toContain("py-2")
    expect(alert).toHaveTextContent("Server rejected changes.")
  })

  it("FIX-04: Item variant='row' applies border-0 rounded-none px-4 py-3 and CappedList supports comfortable/compact row densities", () => {
    const { container } = render(
      <>
        <CappedList
          noun="events"
          items={[{ id: "1", name: "Deployed v2" }]}
          getKey={(e) => e.id}
          renderItem={(e) => (
            <Item variant="row">
              <ItemContent>
                <ItemTitle>{e.name}</ItemTitle>
              </ItemContent>
            </Item>
          )}
        />
        <CappedList
          noun="rows"
          density="compact"
          items={[{ id: "2", name: "Compact row" }]}
          getKey={(r) => r.id}
          renderItem={(r) => <span>{r.name}</span>}
        />
      </>
    )

    const item = container.querySelector<HTMLElement>('[data-slot="item"]')!
    expect(item).toHaveAttribute("data-variant", "row")
    expect(item.className).toContain("border-0")
    expect(item.className).toContain("rounded-none")
    expect(item.className).toContain("px-4")
    expect(item.className).toContain("py-3")

    const lists = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="capped-list"]')
    )
    expect(lists[0]).toHaveAttribute("data-density", "comfortable")
    expect(lists[0].querySelector("li")!.className).toContain(
      "has-[>[data-slot=item]]:p-0"
    )
    expect(lists[1]).toHaveAttribute("data-density", "compact")
    expect(lists[1].querySelector("li")!.className).toContain("px-4")
    expect(lists[1].querySelector("li")!.className).toContain("py-2.5")
  })

  it("FIX-03: Section applies framed-aware optical symmetry (data-has-note/data-has-actions) and supports explicit inset={true|false}", () => {
    const { container } = render(
      <>
        <Section title="Auto framed" note="4 items">
          <Card>
            <CardContent>Framed</CardContent>
          </Card>
        </Section>
        <Section title="Explicit inset" inset={true}>
          <p>Inset prose</p>
        </Section>
        <Section title="Explicit inset with note" note="2 notes" inset={true}>
          <p>Inset prose with note</p>
        </Section>
        <Section title="Explicit flush" inset={false}>
          <Card>
            <CardContent>Flush header</CardContent>
          </Card>
        </Section>
      </>
    )

    const sections = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="section"]')
    )
    const headers = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="section-header"]')
    )
    expect(sections[0]).toHaveAttribute("data-inset", "auto")
    expect(headers[0]).toHaveAttribute("data-has-note", "")
    expect(headers[0]).not.toHaveAttribute("data-has-actions")
    expect(headers[0].className).toContain("pl-0")
    const kitCss = readFileSync(join(ROOT, "app/kit.css"), "utf8")
    expect(kitCss).toContain('[data-slot="section"][data-inset="auto"]:has(')
    expect(kitCss).toContain(
      '> [data-slot="section-header"][data-has-note]:not([data-has-actions])'
    )

    expect(sections[1]).toHaveAttribute("data-inset", "true")
    expect(headers[1]).not.toHaveAttribute("data-has-note")
    expect(headers[1].className.split(/\s+/)).toContain("pl-4")

    expect(sections[2]).toHaveAttribute("data-inset", "true")
    expect(headers[2]).toHaveAttribute("data-has-note", "")
    expect(headers[2].className.split(/\s+/)).toContain("px-4")

    expect(sections[3]).toHaveAttribute("data-inset", "false")
    expect(headers[3].className.split(/\s+/)).toContain("pl-0")
  })
})
