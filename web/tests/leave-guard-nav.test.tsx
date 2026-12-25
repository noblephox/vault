import { act, render, renderHook, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const push = vi.fn()
const replace = vi.fn()
let mockedPathname = "/edit"
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, back: vi.fn() }),
  usePathname: () => mockedPathname,
  useSearchParams: () => new URLSearchParams(),
}))

import {
  useCloseGuard,
  useGuardedPush,
  useLeaveGuard,
} from "@/components/kit/leave-guard"
import {
  ShellBreadcrumb,
  ShellNav,
  ShellScrollReset,
} from "@/components/kit/shell-nav"
import { SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useSearchState } from "@/hooks/use-search-state"

describe("guarded navigation from code (C3)", () => {
  it("asks a dirty editor instead of navigating; goes straight when clean", () => {
    window.history.replaceState(null, "", "/edit")
    push.mockClear()
    const { result, rerender } = renderHook(
      ({ dirty }) => ({ guard: useLeaveGuard(dirty), go: useGuardedPush() }),
      { initialProps: { dirty: true } }
    )
    act(() => result.current.go("/nodes"))
    expect(push).not.toHaveBeenCalled()
    expect(result.current.guard.leaveTo).toBe("/nodes")

    act(() => result.current.guard.cancel())
    rerender({ dirty: false })
    act(() => result.current.go("/nodes"))
    expect(push).toHaveBeenCalledWith("/nodes")
  })

  it("another address of the same page takes its place in the history", () => {
    window.history.replaceState(null, "", "/edit")
    push.mockClear()
    replace.mockClear()
    const { result } = renderHook(() => useGuardedPush())
    act(() => result.current("/edit?inspect=new"))
    expect(replace).toHaveBeenCalledWith("/edit?inspect=new")
    expect(push).not.toHaveBeenCalled()
    // A jump to a heading is a step of its own.
    act(() => result.current("/edit#general"))
    expect(push).toHaveBeenCalledWith("/edit#general")
  })

  it("asks a dirty dialog (useCloseGuard) before navigating via useGuardedPush", () => {
    window.history.replaceState(null, "", "/demo/rules")
    push.mockClear()
    replace.mockClear()
    const onOpenChange = vi.fn()
    const { result, rerender } = renderHook(
      ({ open, dirty }) => ({
        guard: useCloseGuard({ open, onOpenChange, dirty }),
        go: useGuardedPush(),
      }),
      { initialProps: { open: true, dirty: true } }
    )

    act(() => result.current.go("/demo/activity"))
    expect(push).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(result.current.guard.asking).toBe(true)

    act(() => result.current.guard.cancel())
    expect(result.current.guard.asking).toBe(false)
    expect(onOpenChange).not.toHaveBeenCalled()

    act(() => result.current.go("/demo/activity"))
    expect(result.current.guard.asking).toBe(true)
    act(() => result.current.guard.confirm())
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(replace).toHaveBeenCalledWith("/demo/activity")

    push.mockClear()
    replace.mockClear()
    rerender({ open: true, dirty: false })
    act(() => result.current.go("/demo/activity"))
    expect(push).toHaveBeenCalledWith("/demo/activity")
  })

  it("asks a dirty dialog (useCloseGuard) on Browser Back (popstate)", () => {
    window.history.replaceState(null, "", "/demo/rules?inspect=rule-002")
    const goSpy = vi.spyOn(window.history, "go").mockImplementation(() => {})
    const onOpenChange = vi.fn()
    const { result, unmount } = renderHook(() =>
      useCloseGuard({ open: true, onOpenChange, dirty: true })
    )
    expect(window.history.state).toMatchObject({ __kitLeaveGuard: true })

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"))
    })
    expect(result.current.asking).toBe(true)
    expect(onOpenChange).not.toHaveBeenCalled()

    act(() => result.current.cancel())
    expect(result.current.asking).toBe(false)

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"))
    })
    expect(result.current.asking).toBe(true)
    act(() => result.current.confirm())
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(goSpy).toHaveBeenCalledWith(-2)

    goSpy.mockRestore()
    unmount()
  })
})

describe("useSearchState keeps the history entry's state (C4)", () => {
  it("does not wipe LeaveGuard's mark when it writes the URL", () => {
    window.history.replaceState({ __kitLeaveGuard: true }, "", "/edit")
    const { result } = renderHook(() => useSearchState({ tab: "general" }))
    act(() => result.current[1]({ tab: "alerts" }))
    expect(window.history.state).toMatchObject({ __kitLeaveGuard: true })
  })

  it("strips Next.js internal __NA/_N markers while preserving LeaveGuard's mark", () => {
    window.history.replaceState(
      {
        __NA: true,
        _N: true,
        __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] },
        __kitLeaveGuard: true,
      },
      "",
      "/edit"
    )
    const { result } = renderHook(() => useSearchState({ tab: "general" }))
    act(() => result.current[1]({ tab: "alerts" }))
    expect(window.history.state).toEqual({ __kitLeaveGuard: true })
  })

  it("namespaces query params with optional prefix so multiple tables share a URL", () => {
    window.history.replaceState(null, "", "/edit")
    const a = renderHook(() =>
      useSearchState({ page: "1", q: "" }, { prefix: "orders" })
    )
    const b = renderHook(() =>
      useSearchState({ page: "1", q: "" }, { prefix: "audit" })
    )
    act(() => a.result.current[1]({ page: "2", q: "paid" }))
    act(() => b.result.current[1]({ page: "3", q: "err" }))
    expect(window.location.search).toBe(
      "?orders_page=2&orders_q=paid&audit_page=3&audit_q=err"
    )
    expect(a.result.current[0]).toEqual({ page: "2", q: "paid" })
    expect(b.result.current[0]).toEqual({ page: "3", q: "err" })
  })
})

describe("downloads are not navigation (kit 3.0.2)", () => {
  const click = (attrs: Record<string, string>) => {
    const a = document.createElement("a")
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v)
    a.textContent = "x"
    document.body.append(a)
    // jsdom has no navigation: stop the default after the guard has run.
    const stop = (event: Event) => event.preventDefault()
    window.addEventListener("click", stop)
    act(() => a.click())
    window.removeEventListener("click", stop)
    a.remove()
  }

  it("a download link or a blob:/data: URL never asks a dirty editor", () => {
    window.history.replaceState(null, "", "/edit")
    const { result } = renderHook(() => useLeaveGuard(true))
    click({ href: "/files/cert.pem", download: "cert.pem" })
    click({ href: `blob:${window.location.origin}/0b3f`, download: "" })
    click({ href: `blob:${window.location.origin}/0b3f` })
    click({ href: "data:text/plain,hello" })
    expect(result.current.leaveTo).toBeNull()
    // A plain link to another page still asks.
    click({ href: "/nodes" })
    expect(result.current.leaveTo).toBe("/nodes")
  })
})

describe("Cancel and Save leave no form in the history", () => {
  const go = vi.fn()
  /** The Navigation API over a history of these pages, the last one open. */
  const visited = (...urls: string[]) => {
    const all = urls.map((url) => ({ url: `${window.location.origin}${url}` }))
    window.history.replaceState(null, "", urls[urls.length - 1])
    vi.stubGlobal("navigation", {
      currentEntry: { index: all.length - 1 },
      entries: () => all,
    })
    mockedPathname = "/items/1/edit"
    push.mockClear()
    replace.mockClear()
    go.mockClear()
    vi.spyOn(window.history, "go").mockImplementation(go)
  }
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    mockedPathname = "/edit"
  })

  it("Cancel goes back when the page before is the one it leads to", () => {
    visited("/items", "/items/1", "/items/1/edit")
    const { result } = renderHook(() => useLeaveGuard(false))
    act(() => result.current.leave("/items/1"))
    expect(go).toHaveBeenCalledWith(-1)
    expect(push).not.toHaveBeenCalled()
  })

  it("the list comes back with its filters; another page is opened", () => {
    visited("/items?status=active", "/items/1/edit")
    const { result } = renderHook(() => useLeaveGuard(false))
    act(() => result.current.leave("/items"))
    expect(go).toHaveBeenCalledWith(-1)
    act(() => result.current.leave("/items/1"))
    expect(push).toHaveBeenCalledWith("/items/1")
  })

  it("with changes it asks first, then goes back over its spare entry too", () => {
    visited("/items/1", "/items/1/edit", "/items/1/edit")
    const { result } = renderHook(() => useLeaveGuard(true))
    act(() => result.current.leave("/items/1"))
    expect(result.current.asking).toBe(true)
    expect(go).not.toHaveBeenCalled()
    act(() => result.current.confirm())
    expect(go).toHaveBeenCalledWith(-2)
    expect(replace).not.toHaveBeenCalled()
  })
})

describe("basePath & trailingSlash compatibility (GitHub Pages regressions)", () => {
  it("strips basePath before passing intercepted link hrefs to router.replace and suppresses beforeunload after confirm()", () => {
    mockedPathname = "/demo/items/item-018/edit/"
    window.history.replaceState(null, "", "/ashy/demo/items/item-018/edit/")
    replace.mockClear()
    push.mockClear()

    const { result, unmount } = renderHook(() => useLeaveGuard(true))
    const a = document.createElement("a")
    a.setAttribute("href", "/ashy/demo/items/item-018/")
    document.body.append(a)
    const stop = (event: Event) => event.preventDefault()
    window.addEventListener("click", stop)
    act(() => a.click())
    window.removeEventListener("click", stop)
    a.remove()

    expect(result.current.leaveTo).toBe("/demo/items/item-018/")
    act(() => result.current.confirm())
    expect(replace).toHaveBeenCalledWith("/demo/items/item-018/")

    // After confirming discard, beforeunload must not trigger the native browser dialog.
    const unloadEvent = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(unloadEvent)
    expect(unloadEvent.defaultPrevented).toBe(false)

    unmount()
    mockedPathname = "/edit"
  })

  it("useSearchState preserves basePath in window.location.pathname", () => {
    mockedPathname = "/demo/items/"
    window.history.replaceState(null, "", "/ashy/demo/items/")
    const { result, unmount } = renderHook(() => useSearchState({ q: "" }))
    act(() => result.current[1]({ q: "alert" }))
    expect(window.location.pathname).toBe("/ashy/demo/items/")
    expect(window.location.search).toBe("?q=alert")
    unmount()
    mockedPathname = "/edit"
  })

  it("ShellNav and ShellBreadcrumb keep non-root home active when trailingSlash is enabled", () => {
    mockedPathname = "/demo/"
    const groups = [
      {
        label: "Monitoring",
        items: [
          { href: "/demo", label: "Overview" },
          { href: "/demo/items", label: "Items" },
        ],
      },
    ]
    const { unmount } = render(
      <TooltipProvider>
        <SidebarProvider>
          <ShellNav groups={groups} home="/demo" />
          <ShellBreadcrumb groups={groups} home="/demo" />
        </SidebarProvider>
      </TooltipProvider>
    )
    const overviewLink = screen.getByRole("link", { name: "Overview" })
    expect(overviewLink).toHaveAttribute("aria-current", "page")
    expect(overviewLink).toHaveAttribute("data-active")
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" })
    expect(within(breadcrumb).getByText("Monitoring")).toBeInTheDocument()
    unmount()
    mockedPathname = "/edit"
  })

  it("ShellScrollReset does not yank #main scrollTop back to 0 on initial mount, only on route changes", () => {
    mockedPathname = "/widgets"
    const main = document.createElement("main")
    main.id = "main"
    const scrollTo = vi.fn()
    main.scrollTo = scrollTo
    document.body.append(main)

    const { rerender, unmount } = render(<ShellScrollReset />)
    expect(scrollTo).not.toHaveBeenCalled()

    mockedPathname = "/demo"
    rerender(<ShellScrollReset />)
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 })

    unmount()
    main.remove()
    mockedPathname = "/edit"
  })
})
