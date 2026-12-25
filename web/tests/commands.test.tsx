import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react"
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

const push = vi.fn()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/here",
}))

import { CommandPalette } from "@/components/kit/command-palette"
import { SearchInput } from "@/components/kit/search-input"
import { ThemeProvider } from "@/components/theme-provider"
import { useCommands } from "@/hooks/use-commands"
import { paletteScore } from "@/components/kit/command-palette-body"
import {
  getCommands,
  openCommandPalette,
  paletteFilter,
  registerCommands,
  registerPaletteSearch,
  type Command,
} from "@/lib/commands"
import { isPaletteShortcut, isTypingTarget } from "@/lib/shortcuts"

beforeAll(() => {
  // cmdk and Base UI reach for these; jsdom has none of them.
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.getAnimations ??= () => []
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})
beforeEach(() => {
  push.mockClear()
  delete document.documentElement.dataset.mode
  window.localStorage.clear()
})

const ids = () => getCommands().map((c) => c.id)

describe("the registry", () => {
  it("adds, replaces by id, and removes exactly what it added", () => {
    const first = registerCommands([{ id: "a", label: "A", run: () => {} }])
    const second = registerCommands([
      { id: "a", label: "A again", run: () => {} },
      { id: "b", label: "B", href: "/b" },
    ])
    expect(ids()).toEqual(["a", "b"])
    expect(getCommands()[0].label).toBe("A again")
    // The first registration's "a" was replaced: removing it is a no-op.
    first()
    expect(ids()).toEqual(["a", "b"])
    second()
    expect(ids()).toEqual([])
  })
})

describe("paletteFilter", () => {
  it("needs every word, in any order, in the label or keywords", () => {
    const kw = ["Disable archived records", "retry"]
    expect(paletteFilter("x", "", kw)).toBe(1)
    expect(paletteFilter("x", "archived disable", kw)).toBeGreaterThan(0)
    expect(paletteFilter("x", "retry", kw)).toBeGreaterThan(0)
    expect(paletteFilter("x", "dar", kw)).toBe(0)
  })
  it("ranks a label that starts with the search first", () => {
    expect(paletteFilter("x", "dark", ["Dark theme"])).toBeGreaterThan(
      paletteFilter("x", "dark", ["Follow the theme", "dark"])
    )
  })
})

describe("useCommands", () => {
  it("registers while mounted and cleans up on unmount", () => {
    const { unmount } = renderHook(() =>
      useCommands([{ id: "page:x", label: "Do X", run: () => {} }])
    )
    expect(ids()).toEqual(["page:x"])
    unmount()
    expect(ids()).toEqual([])
  })

  it("re-registers only when a command changes, and runs the latest closure", () => {
    const calls: number[] = []
    const { rerender, unmount } = renderHook(
      ({ n, label }) =>
        useCommands([{ id: "page:n", label, run: () => calls.push(n) }]),
      { initialProps: { n: 1, label: "Count" } }
    )
    const before = getCommands()[0]
    rerender({ n: 2, label: "Count" })
    expect(getCommands()[0]).toBe(before)
    getCommands()[0].run?.()
    expect(calls).toEqual([2])
    rerender({ n: 3, label: "Count again" })
    expect(getCommands()[0]).not.toBe(before)
    expect(getCommands()[0].label).toBe("Count again")
    unmount()
  })
})

describe("shortcuts", () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({
    key: k,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  })
  it("⌘K and Ctrl+K, nothing else", () => {
    expect(isPaletteShortcut(key("k", { metaKey: true }))).toBe(true)
    expect(isPaletteShortcut(key("K", { ctrlKey: true }))).toBe(true)
    expect(isPaletteShortcut(key("k"))).toBe(false)
    expect(isPaletteShortcut(key("k", { metaKey: true, shiftKey: true }))).toBe(
      false
    )
    expect(isPaletteShortcut(key("b", { metaKey: true }))).toBe(false)
  })
  it("knows when the reader is typing", () => {
    const input = document.createElement("input")
    const div = document.createElement("div")
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    const inside = document.createElement("button")
    dialog.append(inside)
    expect(isTypingTarget(input)).toBe(true)
    expect(isTypingTarget(div)).toBe(false)
    expect(isTypingTarget(inside)).toBe(true)
    expect(isTypingTarget(null)).toBe(false)
  })
})

const NAV = [
  { label: "Workspace", items: [{ href: "/items", label: "Items" }] },
]

function Page({ commands = [] }: { commands?: Command[] }) {
  useCommands(commands)
  return (
    <ThemeProvider>
      <CommandPalette nav={NAV} />
      <SearchInput id="q" value="" onChange={() => {}} />
    </ThemeProvider>
  )
}

const dialog = () => screen.queryByRole("dialog")

describe("CommandPalette", () => {
  it("⌘K opens it, ⌘K again closes it; Ctrl+K opens it too", async () => {
    render(<Page />)
    expect(dialog()).toBeNull()
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    fireEvent.keyDown(window, { key: "k", metaKey: true })
    await vi.waitFor(() => expect(dialog()).toBeNull())
    fireEvent.keyDown(window, { key: "k", ctrlKey: true })
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })

  it("works from inside an input (a chord, not a letter)", async () => {
    render(<Page />)
    const search = screen.getByRole("searchbox")
    search.focus()
    fireEvent.keyDown(search, { key: "k", ctrlKey: true })
    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })

  it("typing d or / in its search changes no theme and focuses no search box", async () => {
    render(<Page />)
    // Outside any field, d flips the theme (the baseline).
    fireEvent.keyDown(document.body, { key: "d" })
    expect(document.documentElement.dataset.mode).toBe("dark")
    fireEvent.keyDown(document.body, { key: "d" })
    expect(document.documentElement.dataset.mode).toBe("light")

    act(() => openCommandPalette())
    const input = await screen.findByRole(
      "combobox",
      { name: "Search pages and actions" },
      { timeout: 4000 }
    )
    input.focus()
    fireEvent.keyDown(input, { key: "d" })
    fireEvent.keyDown(input, { key: "/" })
    expect(document.documentElement.dataset.mode).toBe("light")
    expect(document.activeElement).toBe(input)
  })

  it("lists nav, page commands and the theme; runs after closing", async () => {
    const run = vi.fn()
    render(
      <Page
        commands={[
          { id: "p:run", label: "Run everything", group: "Items", run },
        ]}
      />
    )
    act(() => openCommandPalette())
    fireEvent.click(
      await screen.findByRole("option", { name: "Run everything" })
    )
    // Not yet: the palette closes first, then the command runs.
    expect(run).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))

    act(() => openCommandPalette())
    fireEvent.click(await screen.findByRole("option", { name: "Items" }))
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items"))

    act(() => openCommandPalette())
    fireEvent.click(await screen.findByRole("option", { name: "Mode: Dark" }))
    await vi.waitFor(() =>
      expect(document.documentElement.dataset.mode).toBe("dark")
    )
  })
})

describe("palette ranking", () => {
  it("a page whose label starts with the text beats entity results; the list row is last", () => {
    const page = paletteScore("nav:/rules", "rules", ["Rules", "Fleet"])
    const result = paletteScore("search:items:item-1", "rules", ["x"])
    const listRow = paletteScore("search:items:*", "rules", ["Search Items"])
    const keywordOnly = paletteScore("nav:/x", "rules", ["Other", "rules"])
    expect(page).toBeGreaterThan(result)
    expect(result).toBeGreaterThan(keywordOnly)
    expect(keywordOnly).toBeGreaterThan(listRow)
    expect(listRow).toBeGreaterThan(0)
  })

  it("a setting matches from the start of its words only, just under a record", () => {
    const papaya = ["Accent: Papaya", "Papaya", "papaya", "accent", "theme"]
    const score = (text: string) =>
      paletteScore("color-theme:papaya", text, papaya)
    for (const text of ["pay", "aya", "papaya x"]) expect(score(text)).toBe(0)
    const record = paletteScore("search:items:item-1", "pap", ["x"])
    const listRow = paletteScore("search:items:*", "pap", ["Search Items"])
    for (const text of ["pap", "accent", "theme papaya", "accent: papaya"]) {
      expect(score(text)).toBeGreaterThan(listRow)
      expect(score(text)).toBeLessThan(record)
    }
  })
})

describe("CommandPalette entity search", () => {
  const RULES_NAV = [
    {
      label: "Fleet",
      items: [
        { href: "/items", label: "Items" },
        { href: "/rules", label: "Rules" },
      ],
    },
  ]
  function Searching() {
    return (
      <ThemeProvider>
        <CommandPalette nav={RULES_NAV} />
      </ThemeProvider>
    )
  }
  const selected = () =>
    screen
      .getAllByRole("option")
      .find((row) => row.getAttribute("aria-selected") === "true")
  async function typeInPalette(text: string) {
    act(() => openCommandPalette())
    const input = await screen.findByRole(
      "combobox",
      { name: "Search pages and actions" },
      { timeout: 4000 }
    )
    fireEvent.change(input, { target: { value: text } })
    return input
  }

  it("an empty search never takes the highlight from a matching page", async () => {
    const off = registerPaletteSearch({
      id: "items",
      name: "Items",
      search: async () => [],
      listHref: (q) => `/items?q=${q}`,
    })
    render(<Searching />)
    const input = await typeInPalette("rules")
    expect(
      await screen.findByText("No matches", {}, { timeout: 2000 })
    ).toBeInTheDocument()
    expect(selected()).toHaveAccessibleName("Rules")
    // The page is lit: a screen reader is not told "0 results found".
    expect(screen.queryByText(/results? found/)).toBeNull()
    fireEvent.keyDown(input, { key: "Enter" })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/rules"))
    off()
  })

  it("results take the highlight from the list row and show their id", async () => {
    const off = registerPaletteSearch({
      id: "items",
      name: "Items",
      search: async () => [
        {
          id: "item-010",
          label: "export-bundler",
          secondary: "item-010",
          detail: "Failed · sync · Liam Gallagher",
          href: "/items/item-010",
        },
      ],
      listHref: (q) => `/items?q=${q}`,
    })
    render(<Searching />)
    await typeInPalette("item-01")
    const row = await screen.findByRole(
      "option",
      { name: /export-bundler/ },
      { timeout: 2000 }
    )
    expect(row).toHaveTextContent("export-bundleritem-010")
    const detail = row.querySelector('[data-slot="command-shortcut"]')
    expect(detail).not.toBeNull()
    const tokens = detail!.className.split(/\s+/)
    expect(tokens).toContain("group-data-selected/command-item:text-foreground")
    expect(tokens).toContain("max-sm:hidden")
    await vi.waitFor(() => expect(selected()).toBe(row))
    off()
  })

  it("re-selects the first result and runs it on Enter after changing entity query", async () => {
    const off = registerPaletteSearch({
      id: "items",
      name: "Items",
      search: async (q) =>
        q === "item-001"
          ? [
              {
                id: "item-001",
                label: "invoice-dispatcher",
                secondary: "item-001",
                href: "/items/item-001",
              },
            ]
          : q === "item-002"
            ? [
                {
                  id: "item-002",
                  label: "tax-reconciler",
                  secondary: "item-002",
                  href: "/items/item-002",
                },
              ]
            : [],
      listHref: (q) => `/items?q=${q}`,
    })
    render(<Searching />)
    const input = await typeInPalette("item-001")
    const firstRow = await screen.findByRole(
      "option",
      { name: /invoice-dispatcher/ },
      { timeout: 2000 }
    )
    await vi.waitFor(() => expect(selected()).toBe(firstRow))

    fireEvent.change(input, { target: { value: "item-002" } })
    const secondRow = await screen.findByRole(
      "option",
      { name: /tax-reconciler/ },
      { timeout: 2000 }
    )
    await vi.waitFor(() => expect(selected()).toBe(secondRow))
    fireEvent.keyDown(input, { key: "Enter" })
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items/item-002"))
    off()
  })

  it("clears stale entity results immediately when the query changes and never opens the old item on Enter", async () => {
    let resolveSecond:
      ((items: { id: string; label: string; href: string }[]) => void) | null =
      null
    const off = registerPaletteSearch({
      id: "items",
      name: "Items",
      search: (q) => {
        if (q === "item-001") {
          return Promise.resolve([
            {
              id: "item-001",
              label: "invoice-dispatcher",
              secondary: "item-001",
              href: "/items/item-001",
            },
          ])
        }
        return new Promise((resolve) => {
          resolveSecond = resolve
        })
      },
      listHref: (q) => `/items?q=${q}`,
    })
    render(<Searching />)
    const input = await typeInPalette("item-001")
    const firstRow = await screen.findByRole(
      "option",
      { name: /invoice-dispatcher/ },
      { timeout: 2000 }
    )
    await vi.waitFor(() => expect(selected()).toBe(firstRow))

    // Change the query: stale item-001 disappears immediately (during debounce and mid-fetch).
    fireEvent.change(input, { target: { value: "item-002" } })
    expect(
      screen.queryByRole("option", { name: /invoice-dispatcher/ })
    ).toBeNull()
    const listRow = await screen.findByRole(
      "option",
      { name: /Search items for “item-002”/ },
      { timeout: 2000 }
    )
    await vi.waitFor(() => expect(selected()).toBe(listRow))

    // Wait past debounce so the second request is in-flight; still no stale item-001.
    await vi.waitFor(() => expect(resolveSecond).not.toBeNull(), {
      timeout: 2000,
    })
    expect(
      screen.queryByRole("option", { name: /invoice-dispatcher/ })
    ).toBeNull()
    expect(selected()).toBe(listRow)

    // Enter mid-fetch waits for the new query's record, never /items/item-001.
    fireEvent.keyDown(input, { key: "Enter" })
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)))
    expect(push).not.toHaveBeenCalled()
    await act(async () =>
      resolveSecond!([
        { id: "item-002", label: "tax-reconciler", href: "/items/item-002" },
      ])
    )
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items/item-002"))
    expect(push).not.toHaveBeenCalledWith("/items/item-001")
    off()
  })

  describe("a setting is lit while records load", () => {
    let answer: (items: { id: string; label: string; href: string }[]) => void
    let off = () => {}
    beforeEach(() => {
      push.mockClear()
      off = registerPaletteSearch({
        id: "items",
        name: "Items",
        search: () => new Promise((resolve) => (answer = resolve)),
        listHref: (q) => `/items?q=${q}`,
      })
      answer = () => {}
    })
    afterEach(() => off())
    const RECORD = { id: "item-1", label: "soft-launch", href: "/items/item-1" }
    async function loading() {
      const contrast = document.documentElement.dataset.contrast
      render(<Searching />)
      const input = await typeInPalette("sof")
      await vi.waitFor(() =>
        expect(selected()).toHaveAccessibleName("Contrast: Soft")
      )
      await screen.findByText("Searching...", {}, { timeout: 2000 })
      return { input, contrast }
    }

    it("the first record takes the highlight", async () => {
      await loading()
      await act(async () => answer([RECORD]))
      await vi.waitFor(() =>
        expect(selected()).toHaveAccessibleName("soft-launch")
      )
    })

    it("a row the reader moved to keeps it", async () => {
      const { input } = await loading()
      fireEvent.keyDown(input, { key: "ArrowDown" })
      fireEvent.keyDown(input, { key: "ArrowUp" })
      await act(async () => answer([RECORD]))
      await screen.findByRole("option", { name: "soft-launch" })
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)))
      expect(selected()).toHaveAccessibleName("Contrast: Soft")
    })

    it("a resting mouse does not take it, a moving one does", async () => {
      await loading()
      const list = screen.getByRole("option", { name: /Search items for/ })
      fireEvent.pointerMove(list, { clientX: 5, clientY: 5 })
      fireEvent.pointerMove(list, { clientX: 5, clientY: 5 })
      expect(selected()).toHaveAccessibleName("Contrast: Soft")
      fireEvent.pointerMove(list, { clientX: 5, clientY: 6 })
      await vi.waitFor(() => expect(selected()).toBe(list))
    })

    it("a quick Enter waits for the record and changes no setting", async () => {
      const { input, contrast } = await loading()
      fireEvent.keyDown(input, { key: "Enter" })
      await act(() => new Promise((resolve) => setTimeout(resolve, 60)))
      expect(dialog()).not.toBeNull()
      await act(async () => answer([RECORD]))
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items/item-1"))
      expect(document.documentElement.dataset.contrast).toBe(contrast)
    })

    it("Enter in the frame the record arrives in opens the record", async () => {
      const { input, contrast } = await loading()
      await act(async () => answer([RECORD]))
      // The highlight has not moved yet.
      expect(selected()).toHaveAccessibleName("Contrast: Soft")
      fireEvent.keyDown(input, { key: "Enter" })
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items/item-1"))
      expect(document.documentElement.dataset.contrast).toBe(contrast)
    })

    it("a quick Enter after the whole word runs the setting at once", async () => {
      const { input } = await loading()
      fireEvent.change(input, { target: { value: "contrast soft" } })
      await vi.waitFor(() =>
        expect(selected()).toHaveAccessibleName("Contrast: Soft")
      )
      expect(document.documentElement.dataset.contrast).not.toBe("soft")
      fireEvent.keyDown(input, { key: "Enter" })
      await vi.waitFor(() =>
        expect(document.documentElement.dataset.contrast).toBe("soft")
      )
      expect(push).not.toHaveBeenCalled()
    })

    it("a quick Enter after a hidden word of a setting waits for the record", async () => {
      const { input } = await loading()
      const mode = document.documentElement.dataset.mode
      const before = answer
      fireEvent.change(input, { target: { value: "night" } })
      await vi.waitFor(() =>
        expect(selected()).toHaveAccessibleName("Mode: Light")
      )
      await vi.waitFor(() => expect(answer).not.toBe(before))
      fireEvent.keyDown(input, { key: "Enter" })
      await act(async () => answer([RECORD]))
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith("/items/item-1"))
      expect(document.documentElement.dataset.mode).toBe(mode)
    })

    it("a quick Enter after part of a word runs the setting when the search never answers", async () => {
      const { input } = await loading()
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
      try {
        fireEvent.keyDown(input, { key: "Enter" })
        await act(async () => vi.advanceTimersByTime(4900))
        expect(document.documentElement.dataset.contrast).not.toBe("soft")
        await act(async () => vi.advanceTimersByTime(200))
        await act(async () => vi.advanceTimersByTime(10))
        expect(document.documentElement.dataset.contrast).toBe("soft")
      } finally {
        vi.useRealTimers()
      }
    })

    it("a quick Enter still picks the setting when no record matches", async () => {
      const { input } = await loading()
      fireEvent.keyDown(input, { key: "Enter" })
      await act(async () => answer([]))
      await vi.waitFor(() =>
        expect(document.documentElement.dataset.contrast).toBe("soft")
      )
      expect(push).not.toHaveBeenCalled()
    })
  })

  it("restores focus to the opener when closed with Escape", async () => {
    render(<Page />)
    const trigger = screen.getByRole("button", {
      name: "Search pages and actions",
    })
    trigger.focus()
    fireEvent.click(trigger)
    const input = await screen.findByRole(
      "combobox",
      { name: "Search pages and actions" },
      { timeout: 4000 }
    )
    input.focus()
    fireEvent.keyDown(input, { key: "Escape" })
    await vi.waitFor(() => expect(dialog()).toBeNull())
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger))

    const search = screen.getByRole("searchbox")
    search.focus()
    fireEvent.keyDown(search, { key: "k", metaKey: true })
    const input2 = await screen.findByRole(
      "combobox",
      { name: "Search pages and actions" },
      { timeout: 4000 }
    )
    input2.focus()
    fireEvent.keyDown(input2, { key: "Escape" })
    await vi.waitFor(() => expect(dialog()).toBeNull())
    await vi.waitFor(() => expect(document.activeElement).toBe(search))
  })
})

describe("CommandPalette appearance rows", () => {
  it("use the menu's words and show D on the mode it switches to", async () => {
    render(<Page />)
    act(() => openCommandPalette())
    const dark = await screen.findByRole(
      "option",
      { name: "Mode: Dark" },
      { timeout: 4000 }
    )
    // Light now: D goes to dark.
    expect(dark).toHaveTextContent("Mode: DarkD")
    expect(screen.getByRole("option", { name: "Mode: Light" })).toBeVisible()
    expect(
      screen
        .getAllByRole("option")
        .some((row) => /^Accent: /.test(row.textContent ?? ""))
    ).toBe(true)
    expect(
      screen
        .getAllByRole("option")
        .some((row) => /^Theme: /.test(row.textContent ?? ""))
    ).toBe(false)
  })
})
