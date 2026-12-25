import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  usePathname: () => "/demo",
}))

vi.mock("next/link", () => ({
  default: ({
    href,
    prefetch: _prefetch,
    onClick,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string
    prefetch?: boolean | null
  }) => {
    void _prefetch
    return (
      <a
        // eslint-disable-next-line no-restricted-syntax -- test double for next/link
        href={href}
        {...rest}
        onClick={(event) => {
          onClick?.(event)
          event.preventDefault()
        }}
      />
    )
  },
}))

import { FilterBar, FilterField } from "@/components/kit/filter-bar"
import {
  NotificationsBell,
  type Notification,
} from "@/components/kit/notifications-bell"
import { SearchInput } from "@/components/kit/search-input"
import { MultiSelect } from "@/components/kit/multi-select"
import { ThemeSwitcher } from "@/components/kit/theme-switcher"
import { ThemeProvider } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { DEFAULT_THEME } from "@/lib/themes"

type MediaListener = (event: MediaQueryListEvent) => void

function createMatchMediaMock(initialSm: boolean) {
  let smMatches = initialSm
  const listeners = new Map<string, Set<MediaListener>>()

  const mqlFor = (query: string) => {
    if (!listeners.has(query)) listeners.set(query, new Set())
    const set = listeners.get(query)!
    return {
      get matches() {
        if (query === "(min-width: 640px)") return smMatches
        return false
      },
      media: query,
      onchange: null,
      addListener: (fn: MediaListener) => set.add(fn),
      removeListener: (fn: MediaListener) => set.delete(fn),
      addEventListener: (_type: string, fn: MediaListener) => set.add(fn),
      removeEventListener: (_type: string, fn: MediaListener) => set.delete(fn),
      dispatchEvent: () => false,
    }
  }

  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => mqlFor(query),
  })

  return {
    setSm(next: boolean) {
      smMatches = next
      const event = {
        matches: next,
        media: "(min-width: 640px)",
      } as MediaQueryListEvent
      for (const fn of listeners.get("(min-width: 640px)") ?? []) {
        fn(event)
      }
    },
  }
}

const NOTICES: Notification[] = [
  { id: "n-1", title: "export-bundler failed", read: false, href: "/demo/items/1" },
]

describe("r2 F3 fixes (ThemeSwitcher touch-hit, NotificationsBell footer mod-click, FilterBar resize focus)", () => {
  let media: ReturnType<typeof createMatchMediaMock>

  beforeEach(() => {
    media = createMatchMediaMock(true)
  })

  afterEach(() => {
    cleanup()
    delete document.documentElement.dataset.theme
    delete document.documentElement.dataset.gray
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it("P4-5: ThemeSwitcher mode radios and Neutral/Accent swatches all apply touch-hit without changing visible size", () => {
    render(
      <ThemeProvider initialTheme={DEFAULT_THEME}>
        <TooltipProvider>
          <ThemeSwitcher />
        </TooltipProvider>
      </ThemeProvider>
    )

    fireEvent.click(screen.getByRole("button", { name: /^Appearance/ }))

    const modeRadios = Array.from(
      screen
        .getByRole("radiogroup", { name: "Color mode" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )
    const neutralSwatches = Array.from(
      screen
        .getByRole("radiogroup", { name: "Base" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )
    const accentSwatches = Array.from(
      screen
        .getByRole("radiogroup", { name: "Color theme" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )

    expect(modeRadios).toHaveLength(2)
    expect(neutralSwatches).toHaveLength(8)
    expect(accentSwatches).toHaveLength(14)

    for (const radio of modeRadios) {
      const tokens = radio.className.split(/\s+/)
      expect(tokens).toContain("touch-hit")
      expect(tokens).toContain("relative")
      expect(tokens).toContain("h-8")
    }
    for (const swatch of [...neutralSwatches, ...accentSwatches]) {
      const tokens = swatch.className.split(/\s+/)
      expect(tokens).toContain("touch-hit")
      expect(tokens).toContain("relative")
      expect(tokens).toContain("size-6")
    }
  })

  it("P4-8: NotificationsBell footer LinkButton keeps popover open on Cmd/Ctrl/Shift-click and closes on plain click", async () => {
    const onOpenChange = vi.fn()
    render(
      <TooltipProvider>
        <NotificationsBell
          items={NOTICES}
          unread={1}
          allHref="/demo/activity"
          allLabel="Open Activity"
          onOpenChange={onOpenChange}
        />
      </TooltipProvider>
    )

    fireEvent.click(screen.getByRole("button", { name: /^Notifications/ }))
    const allLink = await screen.findByRole("link", { name: "Open Activity" })
    expect(onOpenChange).toHaveBeenLastCalledWith(true)

    fireEvent.click(allLink, { metaKey: true })
    fireEvent.click(allLink, { ctrlKey: true })
    fireEvent.click(allLink, { shiftKey: true })
    expect(screen.getByRole("link", { name: "Open Activity" })).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    fireEvent.click(allLink)
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("M2-7: FilterBar moves focus to Filters trigger when resizing desktop -> mobile with an open filter popup", async () => {
    render(
      <FilterBar
        search={<SearchInput aria-label="Search items" value="" onChange={() => {}} />}
      >
        <FilterField id="status-filter" label="Status">
          <MultiSelect
            id="status-filter"
            labelledBy="status-filter-label"
            options={[
              { value: "active", label: "Active" },
              { value: "paused", label: "Paused" },
            ]}
            value={[]}
            onChange={() => {}}
          />
        </FilterField>
      </FilterBar>
    )

    const pillTrigger = document.getElementById("status-filter")!
    pillTrigger.focus()
    fireEvent.click(pillTrigger)
    await screen.findByRole("option", { name: "Active" })

    act(() => {
      media.setSm(false)
    })

    const sheetTrigger = document.querySelector<HTMLElement>(
      '[data-slot="filter-sheet-trigger"]'
    )
    expect(document.activeElement).toBe(sheetTrigger)
    expect(document.activeElement).not.toBe(document.body)
  })

  it("M2-7: FilterBar moves focus to filter-bar when resizing mobile -> desktop from an open drawer or focused trigger, without stealing SearchInput focus", async () => {
    media = createMatchMediaMock(false)

    render(
      <FilterBar
        search={<SearchInput aria-label="Search items" value="" onChange={() => {}} />}
      >
        <FilterField id="status-filter" label="Status">
          <MultiSelect
            id="status-filter"
            labelledBy="status-filter-label"
            options={[{ value: "active", label: "Active" }]}
            value={[]}
            onChange={() => {}}
          />
        </FilterField>
      </FilterBar>
    )

    const bar = document.querySelector<HTMLElement>('[data-slot="filter-bar"]')!
    const sheetTrigger = document.querySelector<HTMLElement>(
      '[data-slot="filter-sheet-trigger"]'
    )!

    // Case 1: mobile trigger focused (drawer closed) -> desktop
    sheetTrigger.focus()
    act(() => {
      media.setSm(true)
    })
    expect(document.activeElement).toBe(bar)

    // Case 2: unrelated SearchInput focus is preserved across both directions
    const searchInput = screen.getByRole("searchbox", { name: "Search items" })
    searchInput.focus()
    act(() => {
      media.setSm(false)
    })
    expect(document.activeElement).toBe(searchInput)
    act(() => {
      media.setSm(true)
    })
    expect(document.activeElement).toBe(searchInput)

    // Case 3: mobile drawer open -> desktop moves focus to filter-bar
    act(() => {
      media.setSm(false)
    })
    sheetTrigger.focus()
    fireEvent.click(sheetTrigger)
    await screen.findByRole("heading", { name: "Filters" })

    act(() => {
      media.setSm(true)
    })

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(bar)
    })
  })
})
