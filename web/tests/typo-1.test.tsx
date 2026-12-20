import { readFileSync } from "node:fs"
import { join } from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { BoxIcon, InboxIcon, SparklesIcon } from "lucide-react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/demo/items",
  useSearchParams: () => new URLSearchParams(),
}))

import { ProductMark } from "@/components/kit/app-shell"
import { contentWidth } from "@/components/kit/cell-width"
import { ChangeList } from "@/components/kit/change-list"
import { TableFooter } from "@/components/kit/columns-menu"
import { CutText } from "@/components/kit/cut-text"
import { DateTimeField } from "@/components/kit/date-field"
import { Definition, DefinitionList } from "@/components/kit/definition"
import { Disclosure } from "@/components/kit/disclosure"
import { EntityChip } from "@/components/kit/entity-chip"
import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import { FormBar } from "@/components/kit/form-bar"
import { DialogError } from "@/components/kit/form-errors"
import { FieldNote, FormField } from "@/components/kit/form-layout"
import { useFormState } from "@/components/kit/form-state"
import { KeyValueGrid } from "@/components/kit/key-value-grid"
import { LinkCard } from "@/components/kit/link-card"
import { ListTable } from "@/components/kit/list-table"
import { Meter } from "@/components/kit/meter"
import { NameLine } from "@/components/kit/name-line"
import { NotificationsBell } from "@/components/kit/notifications-bell"
import { OperatorBadge } from "@/components/kit/operator"
import { OverflowList } from "@/components/kit/overflow-list"
import { PageHeader, Section } from "@/components/kit/page-header"
import { Pager } from "@/components/kit/pager"
import { SearchInput } from "@/components/kit/search-input"
import { SecretField } from "@/components/kit/secret-field"
import { SelectField } from "@/components/kit/select-field"
import { SortHead } from "@/components/kit/sort-head"
import { EmptyState, PageSkeleton } from "@/components/kit/states"
import { StatusChip } from "@/components/kit/status-chip"
import { TAG_CLASS, Tag } from "@/components/kit/tag"
import { ThemeSwitcher } from "@/components/kit/theme-switcher"
import UnifiedDateCalendar from "@/components/kit/unified-date-calendar"
import { ThemeProvider } from "@/components/theme-provider"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxContent,
  ComboboxGroup,
  ComboboxLabel,
} from "@/components/ui/combobox"
import {
  Command,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldTitle,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupButton } from "@/components/ui/input-group"
import { Item, ItemContent, ItemTitle } from "@/components/ui/item"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarProvider,
} from "@/components/ui/sidebar"
import { Slider, SliderValue } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Table, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ChartCard } from "@/components/widgets/chart-card"
import { Delta } from "@/components/widgets/delta"
import { EntityRow } from "@/components/widgets/entity-row"
import { KpiCard } from "@/components/widgets/kpi-card"
import { isNumericValue } from "@/lib/format"
import { textWidth } from "@/lib/text-width"

const ROOT = join(__dirname, "..")
const KIT_CSS = readFileSync(join(ROOT, "app/kit.css"), "utf8")
const GLOBALS_CSS = readFileSync(join(ROOT, "app/globals.css"), "utf8")
const LAYOUT_TSX = readFileSync(join(ROOT, "app/layout.tsx"), "utf8")
const CODE_EDITOR_IMPL = readFileSync(
  join(ROOT, "components/kit/code-editor-impl.tsx"),
  "utf8"
)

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

if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = (media: string) =>
    ({
      matches: media.includes("min-width"),
      media,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
}

afterEach(cleanup)

describe("typo-1 FIX-01: Section optical edge symmetry, baseline note & responsive inset", () => {
  it("stamps data-has-note / data-has-actions, baseline-aligns note, and line-1 aligns actions with description", () => {
    const { container } = render(
      <>
        <Section title="Needs attention" note="11 degraded items">
          <Card>
            <CardContent>Items</CardContent>
          </Card>
        </Section>
        <Section
          title="Schedules"
          description="Recurring sync jobs across regions."
          actions={<Button size="sm">New schedule</Button>}
        >
          <Card>
            <CardContent>Jobs</CardContent>
          </Card>
        </Section>
        <Section
          title="Activity"
          note="24h"
          actions={<Button size="sm">Export</Button>}
        >
          <Card>
            <CardContent>Feed</CardContent>
          </Card>
        </Section>
      </>
    )

    const headers = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="section-header"]')
    )
    expect(headers[0]).toHaveAttribute("data-has-note", "")
    expect(headers[0]).not.toHaveAttribute("data-has-actions")
    expect(headers[0].className).toContain("items-baseline")

    expect(headers[1]).not.toHaveAttribute("data-has-note")
    expect(headers[1]).toHaveAttribute("data-has-actions", "")
    expect(headers[1].className).toContain("items-start")
    const actionWrap = headers[1].querySelector("button")!.parentElement!
    expect(actionWrap.className).toContain("-my-1")

    expect(headers[2]).toHaveAttribute("data-has-note", "")
    expect(headers[2]).toHaveAttribute("data-has-actions", "")
    expect(headers[2].className).toContain("items-center")
  })

  it("enforces optical symmetry rules, Card sm 0.75rem, phone --strip-px, EmptyState framing, and zero dead form-card or nested :has() in app/kit.css", () => {
    expect(KIT_CSS).toContain(
      '> [data-slot="section-header"][data-has-note]:not([data-has-actions]) {\n  padding-inline-end: 1rem;'
    )
    expect(KIT_CSS).toContain('> [data-slot="card"][data-size="sm"]')
    expect(KIT_CSS).toContain("padding-inline-start: 0.75rem;")
    expect(KIT_CSS).toContain("padding-inline-end: 0.75rem;")
    expect(KIT_CSS).toContain("@media (max-width: 39.999rem)")
    expect(KIT_CSS).toContain("padding-inline-start: var(--strip-px, 0.75rem);")
    expect(KIT_CSS).toContain("padding-inline-end: var(--strip-px, 0.75rem);")
    expect(KIT_CSS).toContain('> [data-slot="empty"]')
    expect(KIT_CSS).not.toContain('data-slot="form-card"')
    expect(KIT_CSS).not.toMatch(/:has\([^)]*:has\(/)
  })
})

describe("typo-1 FIX-02: Unified heading typography contract", () => {
  it("applies font-heading across structural headings, removes tracking-tight from EmptyTitle, and fixes CardTitle sm, CardAction, ChartCard, Disclosure, and EmptyState h1", () => {
    const { container } = render(
      <>
        <Card size="sm">
          <CardHeader>
            <CardTitle>Compact card</CardTitle>
            <CardAction>
              <Button size="xs">Edit</Button>
            </CardAction>
          </CardHeader>
        </Card>
        <Dialog open>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Dialog heading</DialogTitle>
            </DialogHeader>
          </DialogContent>
        </Dialog>
        <AlertDialog open>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Alert heading</AlertDialogTitle>
            </AlertDialogHeader>
          </AlertDialogContent>
        </AlertDialog>
        <Sheet open>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Sheet heading</SheetTitle>
            </SheetHeader>
          </SheetContent>
        </Sheet>
        <Drawer open>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Drawer heading</DrawerTitle>
            </DrawerHeader>
          </DrawerContent>
        </Drawer>
        <Popover open>
          <PopoverTrigger render={<Button>Open</Button>} />
          <PopoverContent>
            <PopoverHeader>
              <PopoverTitle>Popover heading</PopoverTitle>
            </PopoverHeader>
          </PopoverContent>
        </Popover>
        <Alert>
          <AlertTitle>Alert banner</AlertTitle>
        </Alert>
        <Accordion>
          <AccordionItem value="a">
            <AccordionTrigger>Accordion heading</AccordionTrigger>
            <AccordionContent>Body</AccordionContent>
          </AccordionItem>
        </Accordion>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No entries</EmptyTitle>
          </EmptyHeader>
        </Empty>
        <FieldLegend variant="legend">Section legend</FieldLegend>
        <ProductMark icon={BoxIcon} product="Ashy" />
        <LinkCard href="/groups/1" title="EU Payments" />
        <ChartCard title="Throughput" description="Last 24h">
          <div>Chart</div>
        </ChartCard>
        <Disclosure summary="Raw diagnostics">
          <div>Body</div>
        </Disclosure>
        <EmptyState
          icon={InboxIcon}
          title="Page not found"
          titleAs="h1"
          description="Check the URL."
        />
      </>
    )

    const headingSlots = [
      '[data-slot="card-title"]',
      '[data-slot="dialog-title"]',
      '[data-slot="alert-dialog-title"]',
      '[data-slot="sheet-title"]',
      '[data-slot="drawer-title"]',
      '[data-slot="popover-title"]',
      '[data-slot="alert-title"]',
      '[data-slot="accordion-trigger"]',
      '[data-slot="empty-title"]',
      '[data-slot="sidebar-brand-label"]',
    ]
    for (const sel of headingSlots) {
      const el = document.querySelector<HTMLElement>(sel)
      expect(el, `missing ${sel}`).not.toBeNull()
      expect(el!.className, `${sel} missing font-heading`).toContain("font-heading")
    }

    const legend = container.querySelector<HTMLElement>('[data-slot="field-legend"]')!
    expect(legend.className).toContain("data-[variant=legend]:font-heading")

    const linkCardTitle = container.querySelector<HTMLElement>(
      '[data-slot="link-card"] [data-slot="cut-text"]'
    )!
    expect(linkCardTitle.className).toContain("font-heading")

    const toastSrc = readFileSync(
      join(ROOT, "components/ui/toast.tsx"),
      "utf8"
    )
    expect(toastSrc).toContain('data-slot="toast-title"')
    expect(toastSrc).toContain("font-heading text-sm font-medium")

    const emptyTitle = container.querySelector<HTMLElement>(
      '[data-slot="empty-title"]'
    )!
    expect(emptyTitle.className).not.toContain("tracking-tight")

    const cardTitle = container.querySelector<HTMLElement>('[data-slot="card-title"]')!
    expect(cardTitle.className).toContain("group-data-[size=sm]/card:leading-5")

    const cardAction = container.querySelector<HTMLElement>('[data-slot="card-action"]')!
    expect(cardAction.className).toContain("self-start")

    const chartHeader = container.querySelector<HTMLElement>(
      '[data-widget="chart-card"] [data-slot="card-header"]'
    )!
    expect(chartHeader.className).toContain("items-baseline")
    const chartMeta = container.querySelector<HTMLElement>(
      '[data-slot="chart-card-meta"]'
    )!
    expect(chartMeta).not.toBeNull()
    expect(chartMeta.textContent).toBe("Last 24h")

    const disclosureBtn = screen.getByRole("button", {
      name: "Raw diagnostics",
      hidden: true,
    })
    expect(disclosureBtn.className).toContain("font-medium")

    const emptyH1 = container.querySelector("h1")!
    expect(emptyH1.textContent).toBe("Page not found")
    expect(emptyH1.className).toContain("text-2xl")
  })
})

describe("typo-1 FIX-03: Chrome, overlay & trigger optical alignment", () => {
  it("locks AccordionTrigger border-0, OperatorBadge leading-4, PageHeader/PageSkeleton min-h-7, SidebarGroupLabel pr-8, SortHead block flex + CutText, and TableFooter text-xs + size-4 icons", () => {
    const { container } = render(
      <TooltipProvider>
        <Accordion>
          <AccordionItem value="a">
            <AccordionTrigger>Trigger</AccordionTrigger>
            <AccordionContent>Body</AccordionContent>
          </AccordionItem>
        </Accordion>
        <OperatorBadge name="A. Operator" detail="Production" />
        <PageHeader title="Items" freshness={<span>Updated 4s ago</span>} />
        <PageSkeleton freshness delay={0} />
        <SidebarProvider>
          <Sidebar>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>Workspace</SidebarGroupLabel>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
        </SidebarProvider>
        <Table>
          <TableHeader>
            <TableRow>
              <SortHead onSort={() => {}}>Name</SortHead>
              <SortHead>Region</SortHead>
            </TableRow>
          </TableHeader>
        </Table>
        <TableFooter
          summary="42 items"
          onToggleSelect={() => {}}
          onOpenColumns={() => {}}
          visibility={{
            hidden: new Set(["region"]),
            columns: [{ id: "name", label: "Name", hideable: true }],
            customised: true,
            isVisible: (id) => id !== "region",
            setVisible: () => {},
            reset: () => {},
          }}
        />
      </TooltipProvider>
    )

    const acc = container.querySelector<HTMLElement>(
      '[data-slot="accordion-trigger"]'
    )!
    expect(acc.className).toContain("border-0")
    expect(acc.className).not.toContain("border-transparent")

    const operatorCuts = Array.from(
      container.querySelectorAll<HTMLElement>(
        '[data-slot="operator-label"] [data-slot="cut-text"]'
      )
    )
    expect(operatorCuts).toHaveLength(2)
    for (const cut of operatorCuts) {
      expect(cut.className).toContain("leading-4")
    }

    const pageStatus = container.querySelector<HTMLElement>(
      '[data-slot="page-status"]'
    )!
    expect(pageStatus.className).toContain("min-h-7")
    const skeletonFreshness = container.querySelector<HTMLElement>(
      '[data-slot="skeleton-header-freshness"]'
    )!
    expect(skeletonFreshness.className).toContain("min-h-7")

    const groupLabel = container.querySelector<HTMLElement>(
      '[data-slot="sidebar-group-label"]'
    )!
    expect(groupLabel.className).toContain(
      "group-has-data-[sidebar=group-action]/sidebar-group:pr-8"
    )

    const sortBtn = screen.getByRole("button", { name: "Name" })
    expect(sortBtn.className.split(/\s+/)).toContain("flex")
    expect(sortBtn.className.split(/\s+/)).not.toContain("inline-flex")
    expect(sortBtn.querySelector('[data-slot="cut-text"]')).not.toBeNull()
    const plainHead = container.querySelectorAll("th")[1]
    expect(plainHead.querySelector('[data-slot="cut-text"]')).not.toBeNull()

    const summaryEl = screen.getByText("42 items")
    expect(summaryEl.className).toContain("text-xs")
    const foot = summaryEl.closest<HTMLElement>('[data-slot="table-foot"]')!
    const resetPillIcons = Array.from(
      foot.querySelectorAll('[data-slot="columns-hidden-pill"] svg')
    )
    expect(resetPillIcons).toHaveLength(2)
    for (const icon of resetPillIcons) {
      expect(icon.getAttribute("class")).toContain("size-4")
    }
    for (const icon of Array.from(foot.querySelectorAll("button svg"))) {
      expect(icon.getAttribute("class")).not.toContain("size-3.5")
    }
  })
})

describe("typo-1 FIX-04: Canonical type scale & off-scale micro/calendar cleanup", () => {
  it("locks Toggle sm text-sm, InputGroupButton xs text-xs, AvatarGroupCount tabular-nums + sm:text-xs, Calendar no arbitrary sizes, CountBadge/NotificationsBell/UnifiedDateCalendar text-xs, and CodeEditor rem/weight vars", () => {
    const popupRef = { current: null }
    const { container } = render(
      <TooltipProvider>
        <Toggle size="sm">Compact</Toggle>
        <InputGroup>
          <InputGroupButton size="xs">Run</InputGroupButton>
        </InputGroup>
        <AvatarGroup>
          <Avatar size="sm" />
          <AvatarGroupCount>+4</AvatarGroupCount>
        </AvatarGroup>
        <Calendar mode="single" selected={new Date(2026, 11, 17)} />
        <FilterBar active={2} onClear={() => {}}>
          <FilterField id="f1" label="Status" active>
            <span>Active</span>
          </FilterField>
        </FilterBar>
        <NotificationsBell items={[]} unread={3} />
        <UnifiedDateCalendar
          mode="range"
          popup={popupRef}
          defaultMonth={new Date(2026, 11, 1)}
          disabled={[]}
          today={new Date(2026, 11, 17)}
          presets={[{ label: "Today", onSelect: () => {} }]}
          selected={{ from: new Date(2026, 11, 10), to: undefined }}
          pickingEnd={true}
          canApply={false}
          onApply={() => {}}
          onSelectRange={() => {}}
        />
      </TooltipProvider>
    )

    const toggle = container.querySelector<HTMLElement>('[data-slot="toggle"]')!
    expect(toggle.className).toContain("text-sm")
    expect(toggle.className).not.toMatch(/text-\[/)

    const igBtn = container.querySelector<HTMLElement>(
      '[data-slot="input-group-button"]'
    )!
    expect(igBtn.className).toContain("text-xs")

    const groupCount = container.querySelector<HTMLElement>(
      '[data-slot="avatar-group-count"]'
    )!
    expect(groupCount.className).toContain("tabular-nums")
    expect(groupCount.className).toContain("group-has-data-[size=sm]/avatar-group:text-xs")

    const calendar = container.querySelector<HTMLElement>('[data-slot="calendar"]')!
    expect(calendar.innerHTML).not.toMatch(/text-\[/)

    const filterCount = container.querySelector<HTMLElement>(
      '[data-slot="filter-bar"] [data-state="open"]'
    )
    expect(filterCount?.className).toContain("text-xs")

    const pickEnd = screen.getByText("Pick end date")
    expect(pickEnd.className).toContain("text-xs")

    const notifSrc = readFileSync(
      join(ROOT, "components/kit/notifications-bell.tsx"),
      "utf8"
    )
    expect(notifSrc).toContain("px-1.5 py-0.5 text-xs leading-none font-medium")
    expect(notifSrc).not.toMatch(/text-\[/)

    expect(CODE_EDITOR_IMPL).toContain('fontSize: "0.75rem"')
    expect(CODE_EDITOR_IMPL).toContain('lineHeight: "1.25rem"')
    expect(CODE_EDITOR_IMPL).toContain("var(--font-weight-medium)")
    expect(CODE_EDITOR_IMPL).toContain("var(--font-weight-semibold)")
  })
})

describe("typo-1 FIX-05: Font loading & font-stack integrity", () => {
  it("loads Inter with opsz + normal/italic, JetBrains Mono with normal/italic, and hoists Ashy Dots ahead of --theme-font-mono", () => {
    expect(LAYOUT_TSX).toContain('axes: ["opsz"]')
    const styleMatches = LAYOUT_TSX.match(/style:\s*\["normal",\s*"italic"\]/g) ?? []
    expect(styleMatches.length).toBeGreaterThanOrEqual(2)

    const monoBlock = GLOBALS_CSS.match(/--font-mono:[\s\S]*?;/)?.[0] ?? ""
    expect(monoBlock).toContain('"Ashy Dots"')
    expect(monoBlock).toContain("var(\n      --theme-font-mono,")
    expect(monoBlock.indexOf('"Ashy Dots"')).toBeLessThan(
      monoBlock.indexOf("--theme-font-mono")
    )
  })
})

describe("typo-1 FIX-06: Universal font-mono optical sizing & translate='no' contract", () => {
  it("locks SelectField mono, CodeBlock default/lg, ChangeList prose vs mono, KeyValueGrid mono/JSON, and SecretField translate='no'", () => {
    const { container } = render(
      <>
        <SelectField
          mono
          value="v1.2.0"
          onValueChange={() => {}}
          options={[
            { value: "v1.2.0", label: "v1.2.0" },
            { value: "v1.3.0", label: "v1.3.0" },
          ]}
        />
        <CodeBlock>
          <CodeBlockContent>{"const x = 1"}</CodeBlockContent>
        </CodeBlock>
        <CodeBlock size="lg">
          <CodeBlockContent>{"const y = 2"}</CodeBlockContent>
        </CodeBlock>
        <ChangeList
          changes={[
            { label: "Retries", from: "3", to: "5" },
            { label: "Image", from: "ashy:1.0", to: "ashy:2.0", mono: true },
          ]}
        />
        <KeyValueGrid
          mono={["slug"]}
          values={{ slug: "eu-payments", payload: { retries: 3 } }}
        />
        <SecretField id="s-1" label="API key" value="sk_test_123456789" />
      </>
    )

    const trigger = container.querySelector<HTMLElement>(
      '[data-slot="select-trigger"]'
    )!
    expect(trigger).toHaveAttribute("translate", "no")
    expect(trigger.className).toContain("font-mono")
    expect(trigger.className).toContain("text-xs")
    expect(trigger.className).toContain("leading-5")

    const selectFieldSrc = readFileSync(
      join(ROOT, "components/kit/select-field.tsx"),
      "utf8"
    )
    expect(selectFieldSrc).toContain('translate={mono ? "no" : undefined}')
    expect(selectFieldSrc).toContain('mono && "font-mono text-xs leading-5"')

    const codeContents = Array.from(
      container.querySelectorAll<HTMLElement>('[data-slot="code-block-content"]')
    )
    expect(codeContents[0]).toHaveAttribute("translate", "no")
    expect(codeContents[0].className).toContain("text-xs")
    expect(codeContents[0].className).toContain("leading-5")
    expect(codeContents[1].closest('[data-slot="code-block"]')).toHaveAttribute(
      "data-size",
      "lg"
    )
    expect(codeContents[1].className).toContain(
      "group-data-[size=lg]/code-block:text-sm"
    )

    const changeDds = Array.from(container.querySelectorAll("dl")[0].querySelectorAll("dd"))
    expect(changeDds[0].className).toContain("text-sm")
    expect(changeDds[0].className).not.toContain("font-mono")
    expect(changeDds[0]).not.toHaveAttribute("translate")
    expect(changeDds[1].className).toContain("font-mono")
    expect(changeDds[1].className).toContain("text-xs")
    expect(changeDds[1].className).toContain("leading-5")
    expect(changeDds[1]).toHaveAttribute("translate", "no")

    const slugVal = screen.getByText("eu-payments")
    expect(slugVal).toHaveAttribute("translate", "no")
    expect(slugVal.className).toContain("font-mono")
    expect(slugVal.className).toContain("text-xs")
    expect(slugVal.className).toContain("leading-5")

    const jsonCode = container.querySelector<HTMLElement>("dd code")!
    expect(jsonCode).toHaveAttribute("translate", "no")
    expect(jsonCode.className).toContain("text-xs")
    expect(jsonCode.className).toContain("leading-5")

    const secretInput = container.querySelector<HTMLInputElement>("#s-1")!
    expect(secretInput).toHaveAttribute("translate", "no")
  })
})

describe("typo-1 FIX-07: Universal tabular-nums policy & non-numeric hyphen guard", () => {
  it("isNumericValue returns true for numeric displays and false for slugs and plain words", () => {
    for (const yes of [
      0,
      42,
      -3.14,
      "1,284",
      "99.4%",
      "-23.8%",
      "05 Dec 11:54",
      "2m 18s",
      "1d ago",
      "10 / 14",
      "32 active",
    ]) {
      expect(isNumericValue(yes), `${String(yes)} should be numeric`).toBe(true)
    }
    for (const no of [
      "item-018",
      "tier-1",
      "eu-west-1",
      "Healthy",
      "catalog-sync",
      Number.NaN,
      Number.POSITIVE_INFINITY,
      null,
      undefined,
    ]) {
      expect(isNumericValue(no), `${String(no)} should NOT be numeric`).toBe(false)
    }
  })

  it("guards tabular-nums on Tag, Definition, KeyValueGrid inline, LinkCard, KpiCard, FormBar, StatusChip, OverflowList, Kbd, and app/kit.css .text-end", () => {
    const { container } = render(
      <>
        <Tag>99.4%</Tag>
        <Tag>tier-1</Tag>
        <DefinitionList>
          <Definition label="Count">1,284</Definition>
          <Definition label="Slug">item-018</Definition>
        </DefinitionList>
        <KeyValueGrid inline values={{ retries: 3, slug: "item-018" }} />
        <LinkCard
          href="/g/1"
          title="Group"
          facts={[
            { label: "Health", value: "99.1%" },
            { label: "Tier", value: "tier-1" },
          ]}
        />
        <KpiCard label="Errors" value="12" caption="from 18 yesterday" />
        <KpiCard label="Primary" value="item-018" />
        <FormBar status="2 changes">
          <Button type="submit">Save</Button>
        </FormBar>
        <StatusChip tone="ok" label="Synced" detail="4m ago" title="Sync">
          <span>OK</span>
        </StatusChip>
        <OverflowList noun="tags" texts={["a", "b"]}>
          <Tag>a</Tag>
          <Tag>b</Tag>
        </OverflowList>
        <Kbd>K</Kbd>
      </>
    )

    const tags = container.querySelectorAll<HTMLElement>('[data-slot="tag"]')
    expect(tags[0].className).toContain("tabular-nums")
    expect(tags[1].className).not.toContain("tabular-nums")

    const defValues = container.querySelectorAll<HTMLElement>("dl")[0].querySelectorAll("dd")
    expect(defValues[0].className).toContain("tabular-nums")
    expect(defValues[1].className).not.toContain("tabular-nums")

    expect(screen.getByText("3").className).toContain("tabular-nums")
    expect(screen.getAllByText("item-018")[1].className).not.toContain("tabular-nums")

    const linkDds = container.querySelectorAll<HTMLElement>(
      '[data-slot="link-card"] dd'
    )
    expect(linkDds[0].className).toContain("tabular-nums")
    expect(linkDds[1].className).not.toContain("tabular-nums")

    const kpiCards = container.querySelectorAll<HTMLElement>(
      '[data-widget="kpi-card"]'
    )
    expect(kpiCards[0].querySelector("p")?.className).toContain("tabular-nums")
    expect(
      kpiCards[0].querySelector('[data-slot="cut-text"]:last-of-type')?.className
    ).toContain("tabular-nums")
    const nonNumKpiVal = kpiCards[1].querySelectorAll('[data-slot="cut-text"]')[1]
    expect(nonNumKpiVal.className).not.toContain("tabular-nums")

    const formBarStatus = container.querySelector<HTMLElement>(
      '[data-slot="form-bar-status"]'
    )!
    expect(formBarStatus.className).toContain("tabular-nums")

    const statusDetail = screen.getByText("4m ago")
    expect(statusDetail.className).toContain("tabular-nums")

    const kbd = container.querySelector<HTMLElement>('[data-slot="kbd"]')!
    expect(kbd.className).toContain("tabular-nums")

    const overflowSrc = readFileSync(
      join(ROOT, "components/kit/overflow-list.tsx"),
      "utf8"
    )
    expect(overflowSrc).toContain(
      "text-xs leading-4 text-muted-foreground tabular-nums"
    )

    expect(KIT_CSS).toContain(":is(td, th):is(.text-right, .text-end)")
  })
})

describe("typo-1 FIX-08: Form & read-only label/value hierarchy", () => {
  it("unifies Label, FieldLabel, FieldTitle, FieldLegend on leading-5 + select-none, and SelectLabel, ComboboxLabel, BreadcrumbPage on font-medium", () => {
    const { container } = render(
      <>
        <Label>Base label</Label>
        <FieldLabel>Field label</FieldLabel>
        <FieldTitle>Field title</FieldTitle>
        <FieldLegend variant="label">Legend label</FieldLegend>
        <Select open value="a" onValueChange={() => {}}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Regions</SelectLabel>
              <SelectItem value="a">EU</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Combobox open>
          <ComboboxContent>
            <ComboboxGroup>
              <ComboboxLabel>Targets</ComboboxLabel>
            </ComboboxGroup>
          </ComboboxContent>
        </Combobox>
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbPage>Overview</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </>
    )

    const baseLabel = container.querySelector<HTMLElement>('[data-slot="label"]')!
    expect(baseLabel.className).toContain("leading-5")
    expect(baseLabel.className).toContain("select-none")

    const fieldLabels = container.querySelectorAll<HTMLElement>(
      '[data-slot="field-label"]'
    )
    expect(fieldLabels[0].className).toContain("leading-5")
    expect(fieldLabels[0].className).toContain("select-none")
    expect(fieldLabels[1].className).toContain("leading-5")
    expect(fieldLabels[1].className).toContain("select-none")

    const legend = container.querySelector<HTMLElement>('[data-slot="field-legend"]')!
    expect(legend.className).toContain("data-[variant=label]:leading-5")

    const selectLabel = document.querySelector<HTMLElement>(
      '[data-slot="select-label"]'
    )!
    expect(selectLabel.className).toContain("font-medium")

    const comboboxLabel = document.querySelector<HTMLElement>(
      '[data-slot="combobox-label"]'
    )!
    expect(comboboxLabel.className).toContain("font-medium")

    const crumbPage = container.querySelector<HTMLElement>(
      '[data-slot="breadcrumb-page"]'
    )!
    expect(crumbPage.className).toContain("font-medium")
  })
})

describe("typo-1 FIX-09: Hints, descriptions, popup empties & error feedback", () => {
  it("locks FieldDescription orientation selector, FieldNote items-start, DialogError icon + multi-error list, ToastDescription, ProgressValue font-medium, and StatusChip/ThemeSwitcher text-sm", () => {
    const { container } = render(
      <ThemeProvider initialMode="light" initialTheme="ash">
        <TooltipProvider>
          <Field orientation="horizontal">
            <FieldDescription>Helper text</FieldDescription>
          </Field>
          <FieldNote error="Invalid format" was="Was old" onUndo={() => {}} />
          <DialogError errors={["First problem", "Second problem"]} />
          <Progress value={60}>
            <ProgressLabel>Upload</ProgressLabel>
            <ProgressValue />
          </Progress>
          <StatusChip tone="ok" label="Healthy" title="Health">
            <span>OK</span>
          </StatusChip>
          <ThemeSwitcher />
        </TooltipProvider>
      </ThemeProvider>
    )

    const desc = container.querySelector<HTMLElement>(
      '[data-slot="field-description"]'
    )!
    expect(desc.className).toContain(
      "group-data-[orientation=horizontal]/field:text-balance"
    )
    expect(desc.className).not.toContain("group-has-data-horizontal")

    const errRow = container.querySelector<HTMLElement>(
      '[data-slot="field-error-row"]'
    )!
    expect(errRow.className).toContain("items-start")

    const dialogErr = container.querySelector<HTMLElement>(
      '[data-slot="dialog-error"]'
    )!
    expect(dialogErr.querySelector("svg")).not.toBeNull()
    const items = dialogErr.querySelectorAll("ul li")
    expect(items).toHaveLength(2)
    expect(items[0].textContent).toBe("First problem")

    const toastSrc = readFileSync(
      join(ROOT, "components/ui/toast.tsx"),
      "utf8"
    )
    expect(toastSrc).toContain("text-xs leading-normal text-muted-foreground")

    const progressVal = container.querySelector<HTMLElement>(
      '[data-slot="progress-value"]'
    )!
    expect(progressVal.className).toContain("font-medium")

    const chipText = screen.getByText("Healthy")
    expect(chipText.className).toContain("text-sm")

    const themeSwitcherSrc = readFileSync(
      join(ROOT, "components/kit/theme-switcher.tsx"),
      "utf8"
    )
    expect(themeSwitcherSrc).toContain("text-sm")
  })
})

describe("typo-1 FIX-10: Universal touch 16px inputs, checkbox/radio/switch alignment & controls", () => {
  it("guarantees max-sm:text-base + pointer-coarse:text-base across inputs, direct-child Field radio, Switch mt-0, DateTimeField sm, UnifiedDateCalendar text-sm, and SliderValue", () => {
    function SwitchSample() {
      const { form } = useFormState({ on: true }, { on: { label: "Enabled" } })
      return (
        <FormField form={form} name="on" id="sw-1" layout="switch">
          {({ id, value, onChange }) => (
            <Switch id={id} checked={value} onCheckedChange={onChange} />
          )}
        </FormField>
      )
    }

    const popupRef = { current: null }
    const { container } = render(
      <>
        <Input aria-label="Text" />
        <Textarea aria-label="Body" />
        <SecretField id="sec-touch" label="Token" value="abc123456" />
        <SearchInput value="" onChange={() => {}} aria-label="Find" />
        <Field orientation="horizontal">
          <SwitchSample />
        </Field>
        <DateTimeField
          id="dt-sm"
          size="sm"
          value="2026-12-17T09:00"
          onChange={() => {}}
          label="Scheduled"
        />
        <UnifiedDateCalendar
          mode="single"
          popup={popupRef}
          defaultMonth={new Date(2026, 11, 1)}
          disabled={[]}
          today={new Date(2026, 11, 17)}
          presets={[{ label: "Today", onSelect: () => {} }]}
          selected={new Date(2026, 11, 17)}
          canApply={true}
          onApply={() => {}}
          onSelectDay={() => {}}
        />
        <Slider defaultValue={[40]} aria-label="Threshold" />
        <SliderValue>40%</SliderValue>
        <Pager
          total={100}
          offset={0}
          count={20}
          page={1}
          pageSize={20}
          hasPrev={false}
          hasNext={true}
          onPrev={() => {}}
          onNext={() => {}}
          onPageChange={() => {}}
        />
      </>
    )

    for (const el of [
      screen.getByLabelText("Text"),
      screen.getByLabelText("Body"),
      container.querySelector<HTMLElement>("#sec-touch")!,
      container.querySelector<HTMLElement>('input[type="search"]')!,
    ]) {
      expect(el.className).toContain("max-sm:text-base")
      expect(el.className).toContain("pointer-coarse:text-base")
    }

    for (const rel of [
      "components/kit/pager.tsx",
      "components/kit/option-list.tsx",
      "components/kit/overflow-list.tsx",
      "components/kit/query-filters.tsx",
    ]) {
      const src = readFileSync(join(ROOT, rel), "utf8")
      expect(src, `${rel} missing max-sm:text-base`).toContain("max-sm:text-base")
      expect(src, `${rel} missing pointer-coarse:text-base`).toContain(
        "pointer-coarse:text-base"
      )
    }

    const horizField = container.querySelector<HTMLElement>(
      '[data-slot="field"][data-orientation="horizontal"]'
    )!
    expect(horizField.className).toContain("[&>[role=radio]]:mt-0.5")
    expect(horizField.className).not.toContain("[&>[role=checkbox],[role=radio]]")
    expect(horizField.className).toContain("[&>[role=switch]]:mt-0")

    const timeInput = container.querySelector<HTMLInputElement>(
      'input[aria-label*="time" i], input[placeholder*="HH" i]'
    )
    expect(timeInput?.className).toContain("text-sm")
    expect(timeInput?.className).toContain("max-sm:text-sm")

    const presetBtn = screen.getByRole("button", { name: "Today" })
    expect(presetBtn.className).toContain("text-sm")
    const applyBtn = screen.getByRole("button", { name: "Apply" })
    expect(applyBtn.className).toContain("text-sm")

    const sliderVal = container.querySelector<HTMLElement>(
      '[data-slot="slider-value"]'
    )!
    expect(sliderVal.className).toContain("tabular-nums")
    expect(sliderVal.textContent).toBe("40%")
  })
})

describe("typo-1 FIX-11: text-box-trim fixes & table-only scope", () => {
  it("stamps data-multiline on multiline={true} without alignTop, keeps NameLine inner flex wrapper, and expands clamp-2 descender clip box", () => {
    const { container } = render(
      <>
        <ListTable
          label="Notes"
          multiline
          rows={[{ id: "1", note: "Long multi-line entry" }]}
          getRowId={(r) => r.id}
          columns={[
            {
              id: "note",
              header: "Note",
              cell: (r) => r.note,
            },
          ]}
          empty="None"
        />
        <NameLine secondary="run-0240">catalog-sync</NameLine>
      </>
    )

    const bodyRow = container.querySelector<HTMLElement>("tbody tr")!
    expect(bodyRow).toHaveAttribute("data-multiline", "true")

    const nameLine = container.querySelector<HTMLElement>('[data-slot="name-line"]')!
    const innerFlex = nameLine.querySelector<HTMLElement>(
      ":scope > span.flex > span.flex"
    )!
    expect(innerFlex).not.toBeNull()
    expect(innerFlex.className).toContain("h-6")
    expect(innerFlex.className).toContain("overflow-hidden")

    expect(KIT_CSS).toContain(
      '> :is([data-cell-wrap="truncate"], [data-cell-wrap="clamp-2"]):not('
    )
    expect(KIT_CSS).toContain("padding-block: 0.25rem;")
    expect(KIT_CSS).toContain("margin-block: -0.25rem;")
  })
})

describe("typo-1 FIX-12 (Option B): Badges, tags, chips, Delta, unframed shortcuts & 14 regular badge containers", () => {
  it("unifies Tag/Delta gap-1 + -2px trim + Delta size, EntityChip rounded-md px-1.5 leading-4, ComboboxChip leading-4, plain unframed shortcuts, KbdGroup <kbd>, and 14 regular badge containers", () => {
    const { container } = render(
      <>
        <Tag>
          <SparklesIcon aria-hidden />
          Beta
        </Tag>
        <Delta value={12} text="+12%" size="regular" />
        <EntityChip href="" icon={BoxIcon}>
          Unlinked
        </EntityChip>
        <EntityChip href="/items/1" icon={BoxIcon}>
          Linked
        </EntityChip>
        <Combobox>
          <ComboboxChips>
            <ComboboxChip>EU-WEST</ComboboxChip>
          </ComboboxChips>
        </Combobox>
        <Command>
          <CommandList>
            <CommandItem>
              Search <CommandShortcut>⌘K</CommandShortcut>
            </CommandItem>
          </CommandList>
        </Command>
        <DropdownMenu open>
          <DropdownMenuTrigger render={<Button>Menu</Button>} />
          <DropdownMenuContent>
            <DropdownMenuItem>
              Copy <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <ContextMenu open>
          <ContextMenuTrigger>
            <span>Area</span>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem>
              Inspect <ContextMenuShortcut>⌘I</ContextMenuShortcut>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        <KbdGroup>
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </>
    )

    expect(TAG_CLASS).toContain("gap-1")
    const tagFill = container.querySelector<HTMLElement>('[data-slot="tag"]')
    expect(tagFill?.className).toContain(
      "has-[>svg:first-child:not(:last-child)]:ps-[calc(var(--pill-px)-0.125rem)]"
    )

    const delta = container.querySelector<HTMLElement>('[data-slot="delta"]')!
    expect(delta).toHaveAttribute("data-badge-size", "regular")
    expect(delta.className).toContain("gap-1")
    expect(delta.className).toContain("pl-[calc(var(--pill-px)-0.125rem)]")

    const chips = container.querySelectorAll<HTMLElement>(
      '[data-slot="entity-chip"]'
    )
    expect(chips).toHaveLength(2)
    for (const chip of chips) {
      expect(chip.className).toContain("rounded-md")
      expect(chip.className).toContain("px-1.5")
      expect(chip.className).toContain("leading-4")
      expect(chip.className).not.toContain("rounded-full")
    }

    const comboChip = container.querySelector<HTMLElement>(
      '[data-slot="combobox-chip"]'
    )!
    expect(comboChip.className).toContain("leading-4")

    for (const slot of [
      "command-shortcut",
      "dropdown-menu-shortcut",
      "context-menu-shortcut",
    ]) {
      const sc = document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!
      expect(sc, `missing ${slot}`).not.toBeNull()
      expect(sc.tagName).toBe("SPAN")
      expect(sc.className).toContain("text-xs")
      expect(sc.className).toContain("tracking-normal")
      expect(sc.className).toContain("tabular-nums")
      expect(sc.className).toContain("shrink-0")
      expect(sc.className).not.toMatch(/tracking-wide(?:r|st)?/)
      expect(sc.className).not.toContain("border-kbd-line")
    }

    const kbdGroup = container.querySelector<HTMLElement>('[data-slot="kbd-group"]')!
    expect(kbdGroup.tagName).toBe("KBD")

    const regularSlots = [
      "card-header",
      "dialog-header",
      "alert-dialog-header",
      "sheet-header",
      "drawer-header",
      "page-header",
      "section-header",
      "facts",
      "stat",
      "stat-grid",
      "kpi-strip",
      "kpi-strip-item",
      "definition-list",
      "definition",
      "form-bar",
      "bulk-bar",
      "alert-dialog-body",
    ]
    for (const slot of regularSlots) {
      expect(KIT_CSS, `missing regular badge slot ${slot}`).toContain(
        `[data-slot="${slot}"]`
      )
    }
  })
})

describe("typo-1 FIX-13 & FIX-14: Row parity, cell-width 12px meter, CutText & CSS truncation/bidi/italic-pad", () => {
  it("locks ItemTitle without line-clamp-1, EntityRow text-sm, cell-width 12px inline meter, PhoneRow compact/tabular-nums, CutText numbers + vertical overflow, and kit.css truncation/bidi/italic rules", () => {
    const prevMatchMedia = window.matchMedia
    window.matchMedia = (media: string) =>
      ({
        matches: false,
        media,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList
    try {
      const { container } = render(
        <>
          <Item>
            <ItemContent>
              <ItemTitle>Item heading</ItemTitle>
            </ItemContent>
          </Item>
          <EntityRow name="worker-eu" facts={["eu-west", "42 ms"]}>
            <span>Ready</span>
          </EntityRow>
          <ListTable
            label="Fleet"
            rows={[{ id: "1", name: "alpha", count: 42 }]}
            getRowId={(r) => r.id}
            columns={[
              { id: "name", header: "Name", hideable: false, cell: (r) => r.name },
              { id: "count", header: "Count", align: "end", cell: (r) => r.count },
            ]}
            empty="None"
          />
          <CutText>{12345}</CutText>
        </>
      )

      const itemTitle = container.querySelector<HTMLElement>(
        '[data-slot="item-title"]'
      )!
      expect(itemTitle.className).not.toContain("line-clamp-1")
      expect(itemTitle.querySelector("span")?.className).toContain("truncate")

      const entityRow = container.querySelector<HTMLElement>(
        '[data-slot="entity-row"]'
      )!
      expect(entityRow.className).toContain("text-sm")

      const meterWidth = contentWidth(
        <Meter variant="inline" label="Memory" value={50} max={100} />
      )
      expect(meterWidth).toBe(textWidth("Memory", { size: 12 }) + 6 + 32 + 6 + 32)
      const shortMeterWidth = contentWidth(
        <Meter variant="inline" label="CPU" value={50} max={100} />
      )
      expect(shortMeterWidth).toBe(32 + 6 + 32 + 6 + 32)
      const hiddenMeterWidth = contentWidth(
        <Meter variant="inline" label="Memory" hideLabel value={50} max={100} />
      )
      expect(hiddenMeterWidth).toBe(32 + 6 + 32)

      const phoneList = container.querySelector<HTMLElement>(
        'ul[data-badge-size="compact"]'
      )!
      expect(phoneList).not.toBeNull()
      const phoneMeta = phoneList.querySelector<HTMLElement>(
        '[data-slot="phone-row"] .tabular-nums'
      )
      expect(phoneMeta).not.toBeNull()

      const numCut = container.querySelector<HTMLElement>(
        '[data-slot="cut-text"][data-cut-text="12345"]'
      )!
      expect(numCut).not.toBeNull()
      Object.defineProperty(numCut, "scrollHeight", { value: 48, configurable: true })
      Object.defineProperty(numCut, "clientHeight", { value: 20, configurable: true })
      fireEvent.pointerEnter(numCut)
      expect(numCut.getAttribute("title")).toBe("12345")

      expect(KIT_CSS).toContain('.line-clamp-2,\n[data-cell-wrap="clamp-2"]:not(:has(> .cell-line)) {\n  text-overflow: "...";')
      expect(KIT_CSS).toContain("unicode-bidi: plaintext;")
      expect(KIT_CSS).toContain(
        ".italic:is(.truncate, .text-ellipsis, .line-clamp-1, .line-clamp-2)"
      )
      expect(KIT_CSS).toContain("padding-inline-end: 0.15em;")
      expect(KIT_CSS).not.toContain(".truncate.italic, .italic.truncate")
    } finally {
      window.matchMedia = prevMatchMedia
    }
  })
})
