import * as React from "react"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { HomeIcon } from "lucide-react"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

let mockPathname = "/demo"
const push = vi.fn()
const replace = vi.fn()
const refresh = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push,
    replace,
    refresh,
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}))

import { AppShell, type NavGroup } from "@/components/kit/app-shell"
import { BulkBar, BulkButton } from "@/components/kit/bulk-bar"
import { useFormPopoverLayout } from "@/components/kit/form-bar"
import {
  QueryFilters,
  type QueryFilterField,
} from "@/components/kit/query-filters"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  coerceValues,
  compileClientFilter,
  filterRows,
  matchesFilterRule,
  parseFilterRules,
  type FilterFieldSchema,
} from "@/lib/filter-engine"
import {
  PAGE_SIZE_COOKIE_SANITY_BOUNDS,
  PAGE_SIZE_PREFS_COOKIE,
  parsePageSizePrefsCookie,
  syncPageSizeCookie,
} from "@/lib/page-size-prefs"

function readCookieValue(name: string): string | undefined {
  const prefix = `${name}=`
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length)
  }
  return undefined
}

function clearPageSizeCookie() {
  document.cookie = `${PAGE_SIZE_PREFS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn()
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
})

beforeEach(() => {
  mockPathname = "/demo"
  clearPageSizeCookie()
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: 1440,
  })
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: 900,
  })
  window.matchMedia = vi.fn().mockImplementation((query: string) => {
    const minMatch = query.match(/min-width:\s*(\d+)px/)
    const maxMatch = query.match(/max-width:\s*(\d+)px/)
    const matches = minMatch
      ? window.innerWidth >= Number(minMatch[1])
      : maxMatch
        ? window.innerWidth <= Number(maxMatch[1])
        : false
    return {
      matches,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }
  })
})

afterEach(() => {
  cleanup()
  clearPageSizeCookie()
  vi.restoreAllMocks()
})

describe("Round 9-11 QA regressions", () => {
  describe("Filter engine validation, whitespace coercion & boolean consistency", () => {
    type Row = {
      id: string
      score: number
      status: string
      enabled: boolean | string | null | undefined
    }

    const FIELDS: FilterFieldSchema<Row>[] = [
      { id: "score", label: "Score", kind: "number" },
      {
        id: "status",
        label: "Status",
        kind: "select",
        options: [
          { value: "ok", label: "OK" },
          { value: "warn", label: "Warn" },
        ],
      },
      { id: "enabled", label: "Enabled", kind: "boolean" },
    ]

    it("rejects non-numeric, infinite, and blank number rules in parseFilterRules", () => {
      const parsed = parseFilterRules(
        [
          "score:eq:abc",
          "score:gt:NaN",
          "score:lt:Infinity",
          "score:gte:-Infinity",
          "score:lte:%20%20",
          "score:between:10|abc",
          "score:between:10|%20",
          "score:between:10|25",
          "score:eq:0",
          "score:empty",
        ].join(";"),
        FIELDS
      )

      expect(parsed.map((r) => [r.field, r.operator, r.values])).toEqual([
        ["score", "between", ["10", "25"]],
        ["score", "eq", ["0"]],
        ["score", "empty", []],
      ])
    })

    it("strips whitespace-only tokens in coerceValues and multi-value URL parsing", () => {
      expect(coerceValues([" ", "ok", "   ", "ok"], "multi")).toEqual(["ok"])
      expect(coerceValues(["   ", "ok"], "single")).toEqual(["ok"])
      expect(coerceValues(["   "], "single")).toEqual([])

      const parsed = parseFilterRules("status:any_of:%20|ok|%09", FIELDS)
      expect(parsed.map((r) => [r.field, r.operator, r.values])).toEqual([
        ["status", "any_of", ["ok"]],
      ])
    })

    it("agrees between boolean matchers and facet counts on null, undefined, and 'false'", () => {
      const rows: Row[] = [
        { id: "1", score: 10, status: "ok", enabled: true },
        { id: "2", score: 20, status: "ok", enabled: false },
        { id: "3", score: 30, status: "warn", enabled: "false" },
        { id: "4", score: 40, status: "warn", enabled: "true" },
        { id: "5", score: 50, status: "ok", enabled: null },
        { id: "6", score: 60, status: "warn", enabled: undefined },
      ]

      const falseRule = {
        id: "b1",
        field: "enabled",
        operator: "is" as const,
        values: ["false"],
      }
      const trueRule = {
        id: "b2",
        field: "enabled",
        operator: "is" as const,
        values: ["true"],
      }
      const notTrueRule = {
        id: "b3",
        field: "enabled",
        operator: "is_not" as const,
        values: ["true"],
      }

      // Direct rule matcher checks
      expect(matchesFilterRule(falseRule, false, "boolean")).toBe(true)
      expect(matchesFilterRule(falseRule, "false", "boolean")).toBe(true)
      expect(matchesFilterRule(falseRule, true, "boolean")).toBe(false)
      expect(matchesFilterRule(falseRule, null, "boolean")).toBe(false)
      expect(matchesFilterRule(falseRule, undefined, "boolean")).toBe(false)

      expect(matchesFilterRule(trueRule, "false", "boolean")).toBe(false)
      expect(matchesFilterRule(trueRule, "true", "boolean")).toBe(true)
      expect(matchesFilterRule(trueRule, null, "boolean")).toBe(false)
      expect(matchesFilterRule(notTrueRule, null, "boolean")).toBe(false)
      expect(matchesFilterRule(notTrueRule, undefined, "boolean")).toBe(false)
      expect(matchesFilterRule(notTrueRule, "false", "boolean")).toBe(true)

      // Facet counts must match filtered row counts exactly
      const base = filterRows(rows, [], FIELDS)
      expect(base.counts.enabled).toEqual({ true: 2, false: 2 })

      const filteredFalse = filterRows(rows, [falseRule], FIELDS)
      expect(filteredFalse.rows.map((r) => r.id)).toEqual(["2", "3"])
      expect(filteredFalse.rows.length).toBe(base.counts.enabled.false)

      const filteredTrue = filterRows(rows, [trueRule], FIELDS)
      expect(filteredTrue.rows.map((r) => r.id)).toEqual(["1", "4"])
      expect(filteredTrue.rows.length).toBe(base.counts.enabled.true)

      const compiledFalse = compileClientFilter([falseRule], FIELDS)
      expect(rows.filter(compiledFalse).map((r) => r.id)).toEqual(["2", "3"])
    })
  })

  describe("QueryFilters number guard and useFormPopoverLayout auto-open sync", () => {
    it("guards non-finite number values before passing to NumberField", () => {
      const fields: QueryFilterField<{ cpu: number }>[] = [
        { id: "cpu", label: "CPU", kind: "number" },
      ]
      render(
        <QueryFilters
          fields={fields}
          rules={[{ id: "r1", field: "cpu", operator: "eq", values: ["abc"] }]}
          onChange={() => {}}
        />
      )

      fireEvent.click(screen.getByRole("button", { name: /^CPU value:/ }))
      const input = screen.getByLabelText("CPU") as HTMLInputElement
      expect(input.value).toBe("")
      expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled()
    })

    it("syncs collisionPadding automatically when open transitions false -> true", () => {
      function Harness({ open }: { open: boolean }) {
        const triggerRef = React.useRef<HTMLButtonElement>(null)
        const { collisionPadding } = useFormPopoverLayout({
          open,
          onAutoClose: () => {},
          triggerRef,
        })
        return (
          <div>
            <button ref={triggerRef} type="button">
              Trigger
            </button>
            <output data-testid="pad-bottom">{collisionPadding.bottom}</output>
          </div>
        )
      }

      const bar = document.createElement("div")
      bar.setAttribute("data-slot", "bulk-bar")
      bar.setAttribute("data-state", "open")
      vi.spyOn(bar, "getBoundingClientRect").mockReturnValue({
        top: 820,
        bottom: 884,
        left: 100,
        right: 500,
        width: 400,
        height: 64,
        x: 100,
        y: 820,
        toJSON: () => ({}),
      })
      document.body.appendChild(bar)

      try {
        const { rerender } = render(<Harness open={false} />)
        expect(screen.getByTestId("pad-bottom")).toHaveTextContent("8")

        rerender(<Harness open />)
        // vh (900) - bar.top (820) = 80, + 8px gap = 88
        expect(screen.getByTestId("pad-bottom")).toHaveTextContent("88")
      } finally {
        bar.remove()
      }
    })
  })

  describe("Custom page-size cookie bounds", () => {
    it("preserves custom page sizes < 10 and > 200 across updates to other tables", () => {
      syncPageSizeCookie("small_table", 5)
      syncPageSizeCookie("large_table", 500)
      // Updating a third standard-sized table must not drop custom bounds.
      syncPageSizeCookie("normal_table", 50)

      const raw = readCookieValue(PAGE_SIZE_PREFS_COOKIE)
      const parsed = parsePageSizePrefsCookie(
        raw,
        PAGE_SIZE_COOKIE_SANITY_BOUNDS
      )
      expect(parsed).toEqual({
        small_table: 5,
        large_table: 500,
        normal_table: 50,
      })
    })
  })

  describe("BulkBar everything check with off-page selection", () => {
    it("does NOT report 'All N selected' or disable 'Select all' when current-page rows are unselected", async () => {
      const onSelectAll = vi.fn()
      render(
        <BulkBar
          count={5}
          offPage={3}
          onClear={() => {}}
          page={{ count: 5, only: false, onSelect: () => {} }}
          all={{ count: 5, onSelect: onSelectAll }}
        >
          <BulkButton onClick={() => {}}>Archive</BulkButton>
        </BulkBar>
      )

      const chip = document.querySelector<HTMLButtonElement>(
        '[data-slot="bulk-select"]'
      )!
      expect(chip).toHaveTextContent("5 rows selected")
      expect(chip).not.toHaveTextContent("All 5 rows selected")

      fireEvent.click(chip)
      const selectAll = await screen.findByRole("menuitem", {
        name: "Select all 5",
      })
      expect(selectAll).not.toHaveAttribute("aria-disabled", "true")
      fireEvent.click(selectAll)
      expect(onSelectAll).toHaveBeenCalledTimes(1)
    })

    it("reports 'All N selected' and disables 'Select all' when on-page + off-page covers all rows", async () => {
      render(
        <BulkBar
          count={12}
          offPage={7}
          onClear={() => {}}
          page={{ count: 5, only: false, onSelect: () => {} }}
          all={{ count: 12, onSelect: () => {} }}
        >
          <BulkButton onClick={() => {}}>Archive</BulkButton>
        </BulkBar>
      )

      const chip = document.querySelector<HTMLButtonElement>(
        '[data-slot="bulk-select"]'
      )!
      expect(chip).toHaveTextContent("All 12 rows selected")

      fireEvent.click(chip)
      const selectAll = await screen.findByRole("menuitem", {
        name: "Select all 12",
      })
      expect(selectAll).toHaveAttribute("aria-disabled", "true")
    })
  })

  describe("AppShell landmark semantics", () => {
    it("renders <header> outside <main id='main'> and exposes <nav aria-label='Main navigation'>", async () => {
      const nav: NavGroup[] = [
        {
          label: "Workspace",
          items: [
            { href: "/demo", label: "Overview", icon: <HomeIcon aria-hidden /> },
          ],
        },
      ]

      const { container } = render(
        <ThemeProvider initialMode="light">
          <TooltipProvider>
            <AppShell product="Ashy" icon={HomeIcon} home="/demo" nav={nav}>
              <h1>Overview</h1>
            </AppShell>
          </TooltipProvider>
        </ThemeProvider>
      )

      await waitFor(() => {
        expect(screen.getByRole("main")).toBeInTheDocument()
      })

      const mains = container.querySelectorAll("main")
      expect(mains).toHaveLength(1)

      const main = screen.getByRole("main")
      expect(main).toHaveAttribute("id", "main")
      expect(main).toHaveAttribute("data-slot", "main-scroll")
      expect(main).toHaveAttribute("tabindex", "-1")

      const inset = container.querySelector('[data-slot="sidebar-inset"]')
      expect(inset?.tagName).toBe("DIV")

      const header = container.querySelector('[data-slot="sidebar-inset"] > header')
      expect(header).not.toBeNull()
      expect(main.contains(header)).toBe(false)

      const mainNav = screen.getByRole("navigation", {
        name: "Main navigation",
      })
      expect(mainNav.tagName).toBe("NAV")
      expect(mainNav.querySelector("nav")).toBeNull()
      expect(screen.getByRole("link", { name: "Overview" })).toBeInTheDocument()
    })
  })
})
