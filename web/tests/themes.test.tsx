import { readFile } from "node:fs/promises"
import path from "node:path"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
})

import { ThemeSwitcher } from "@/components/kit/theme-switcher"
import { ThemeProvider, useColorTheme } from "@/components/theme-provider"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ashyMeta } from "@/lib/ashy-meta"
import {
  DEFAULT_GRAY,
  DEFAULT_THEME,
  CONTRAST_COOKIE,
  CONTRAST_IDS,
  GRAY_COOKIE,
  GRAY_IDS,
  GRAY_STORAGE_KEY,
  GRAYS,
  isContrastId,
  isGrayId,
  isModeId,
  MODE_COOKIE,
  MODE_SCRIPT,
  resolveDefaultGray,
  resolveDefaultMode,
  THEME_COOKIE,
  THEME_IDS,
  THEME_STORAGE_KEY,
  THEMES,
  getThemeMeta,
  isThemeId,
  resolveDefaultTheme,
} from "@/lib/themes"

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.mode
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.gray
  delete document.documentElement.dataset.contrast
  window.localStorage.clear()
})

describe("modes", () => {
  afterEach(() => vi.unstubAllGlobals())
  const firstPaint = (deviceDark: boolean, cookie = "") => {
    document.cookie = `${MODE_COOKIE}=; max-age=0; path=/`
    if (cookie) document.cookie = `${MODE_COOKIE}=${cookie}; path=/`
    const root = document.documentElement
    root.className = "light"
    root.dataset.mode = "light"
    vi.stubGlobal("matchMedia", () => ({ matches: deviceDark }))
    new Function(MODE_SCRIPT)()
    const result = [root.dataset.mode, root.className]
    document.cookie = `${MODE_COOKIE}=; max-age=0; path=/`
    root.className = ""
    return result
  }

  it("falls back from the cookie to a dark device to Light", () => {
    expect(resolveDefaultMode({})).toBe("light")
    expect(isModeId("system")).toBe(false)
    expect(isModeId("dual")).toBe(false)
    expect(firstPaint(false)).toEqual(["light", "light"])
    expect(firstPaint(true)).toEqual(["dark", "dark"])
    // A choice already made wins over the device: the server painted it.
    expect(firstPaint(true, "light")).toEqual(["light", "light"])
  })
})

describe("theme registry and CSS coverage", () => {
  it("validates all 14 accents and falls back safely", () => {
    expect(THEME_IDS).toHaveLength(14)
    expect(THEMES).toHaveLength(14)
    expect(isThemeId("ash")).toBe(true)
    expect(isThemeId("periwinkle")).toBe(true)
    expect(isThemeId("flamingo")).toBe(true)
    expect(isThemeId("marigold")).toBe(true)
    expect(isThemeId("lagoon")).toBe(true)
    expect(isThemeId("iris")).toBe(false)
    expect(isThemeId("unknown")).toBe(false)
    expect(isThemeId(null)).toBe(false)
    expect(getThemeMeta("marigold").label).toBe("Marigold")
    expect(THEMES.map((t) => t.id)).toEqual([...THEME_IDS])
    expect(resolveDefaultTheme(ashyMeta)).toBe(ashyMeta.defaultTheme)
    expect(resolveDefaultTheme({})).toBe(DEFAULT_THEME)
    expect(resolveDefaultTheme({ defaultTheme: "marigold" })).toBe("marigold")
    expect(resolveDefaultTheme({ defaultTheme: "bogus" })).toBe(DEFAULT_THEME)
  })

  it("defines light and dark CSS rules for every accent", async () => {
    const css = await readFile(
      path.join(process.cwd(), "app/themes.css"),
      "utf8"
    )
    for (const id of THEME_IDS) {
      // One Light block and one Dark block per accent (--ring is neutral var(--muted-foreground) across levels).
      const lightStart = css.indexOf(`[data-theme="${id}"]:not(.dark) {`)
      expect(lightStart, `light block for ${id}`).toBeGreaterThan(-1)
      const light = css.slice(lightStart, css.indexOf("}", lightStart))
      expect(light).toContain("--primary:")
      expect(light).toContain("--ring: var(--muted-foreground);")
      const darkStart = css.indexOf(`.dark[data-theme="${id}"] {`)
      expect(darkStart, `dark block for ${id}`).toBeGreaterThan(-1)
      const dark = css.slice(darkStart, css.indexOf("}", darkStart))
      expect(dark).toContain("--primary:")
      expect(dark).toContain("--ring: var(--muted-foreground);")
    }
  })


  it("validates the 8 bases, defaults to graphite, and styles each in CSS", async () => {
    expect(GRAY_IDS).toEqual([
      "graphite",
      "clay",
      "sand",
      "moss",
      "mist",
      "steel",
      "dusk",
      "heather",
    ])
    expect(GRAYS.map((s) => s.id)).toEqual([...GRAY_IDS])
    expect(DEFAULT_GRAY).toBe("graphite")
    expect(isGrayId("sand")).toBe(true)
    expect(isGrayId("slate")).toBe(false)
    expect(resolveDefaultGray(ashyMeta)).toBe(ashyMeta.defaultGray)
    expect(resolveDefaultGray({})).toBe("graphite")
    expect(resolveDefaultGray({ defaultGray: "sand" })).toBe("sand")
    expect(resolveDefaultGray({ defaultGray: "bogus" })).toBe("graphite")
    const css = await readFile(
      path.join(process.cwd(), "app/themes.css"),
      "utf8"
    )
    // One block per base and contrast level in light and dark, plus the
    // 2 defaults (:root/.light, .dark) and the single proximity-bound
    // ALL_NIGHT_SIDEBAR mapping (--night-background carries each base/level).
    for (const id of GRAY_IDS)
      for (const level of CONTRAST_IDS) {
        expect(css).toContain(`[data-gray="${id}"][data-contrast="${level}"]`)
        expect(css).toContain(
          `.dark[data-gray="${id}"][data-contrast="${level}"]`
        )
      }
    expect(css.match(/^  --background:/gm)).toHaveLength(
      GRAY_IDS.length * CONTRAST_IDS.length * 2 + 3
    )
    expect(css.match(/^  --night-background:/gm)).toHaveLength(
      GRAY_IDS.length * CONTRAST_IDS.length + 1
    )
  })

  it("configures valid defaultTheme and defaultGray in ashyMeta", () => {
    expect(isThemeId(ashyMeta.defaultTheme)).toBe(true)
    expect(isGrayId(ashyMeta.defaultGray)).toBe(true)
    expect(isContrastId(ashyMeta.defaultContrast)).toBe(true)
  })

  it("updates data-gray, cookie, and localStorage through useColorTheme", () => {
    function Probe() {
      const { colorGray, setColorGray } = useColorTheme()
      return (
        <div>
          <span data-testid="active-gray">{colorGray}</span>
          <button type="button" onClick={() => setColorGray("sand")}>
            Switch to sand
          </button>
        </div>
      )
    }

    render(
      <ThemeProvider initialTheme={DEFAULT_THEME}>
        <Probe />
      </ThemeProvider>
    )

    expect(screen.getByTestId("active-gray")).toHaveTextContent("graphite")
    expect(document.documentElement.dataset.gray).toBe("graphite")

    fireEvent.click(screen.getByRole("button", { name: "Switch to sand" }))
    expect(screen.getByTestId("active-gray")).toHaveTextContent("sand")
    expect(document.documentElement.dataset.gray).toBe("sand")
    expect(window.localStorage.getItem(GRAY_STORAGE_KEY)).toBe("sand")
    expect(document.cookie).toContain(`${GRAY_COOKIE}=sand`)
  })

  it("updates data-theme, cookie, and localStorage through useColorTheme", () => {
    function Probe() {
      const { colorTheme, setColorTheme } = useColorTheme()
      return (
        <div>
          <span data-testid="active-theme">{colorTheme}</span>
          <button type="button" onClick={() => setColorTheme("marigold")}>
            Switch to marigold
          </button>
        </div>
      )
    }

    render(
      <ThemeProvider initialTheme={DEFAULT_THEME}>
        <Probe />
      </ThemeProvider>
    )

    expect(screen.getByTestId("active-theme")).toHaveTextContent(DEFAULT_THEME)

    fireEvent.click(screen.getByRole("button", { name: "Switch to marigold" }))
    expect(screen.getByTestId("active-theme")).toHaveTextContent("marigold")
    expect(document.documentElement.dataset.theme).toBe("marigold")
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("marigold")
    expect(document.cookie).toContain(`${THEME_COOKIE}=marigold`)
  })

  it("switches Mode, Contrast, Base, and Accent through ThemeSwitcher with roving keyboard navigation", () => {
    render(
      <ThemeProvider initialTheme={DEFAULT_THEME}>
        <TooltipProvider>
          <ThemeSwitcher />
        </TooltipProvider>
      </ThemeProvider>
    )

    const trigger = screen.getByRole("button", { name: /^Appearance/ })
    expect(trigger).toHaveAccessibleName("Appearance (Ash, Light)")
    fireEvent.click(trigger)

    expect(screen.queryByRole("radio", { name: "Device" })).toBeNull()
    expect(screen.queryByRole("radio", { name: "Dual" })).toBeNull()
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }))
    expect(document.documentElement.dataset.mode).toBe("dark")
    expect(document.documentElement).toHaveClass("dark")
    expect(document.cookie).toContain(`${MODE_COOKIE}=dark`)
    // D flips between Light and Dark.
    fireEvent.keyDown(document.body, { key: "d" })
    expect(document.documentElement.dataset.mode).toBe("light")
    expect(document.documentElement).toHaveClass("light")
    fireEvent.keyDown(document.body, { key: "d" })
    expect(document.documentElement.dataset.mode).toBe("dark")
    fireEvent.keyDown(document.body, { key: "d" })
    expect(document.documentElement.dataset.mode).toBe("light")

    const modeRadios = Array.from(
      screen
        .getByRole("radiogroup", { name: "Color mode" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )
    expect(modeRadios.filter((r) => r.tabIndex === 0)).toHaveLength(1)

    const neutrals = Array.from(
      screen
        .getByRole("radiogroup", { name: "Base" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )
    expect(neutrals.map((r) => r.getAttribute("aria-label"))).toEqual(
      GRAYS.map((g) => g.label)
    )
    const start = GRAYS.findIndex((g) => g.id === DEFAULT_GRAY)
    expect(neutrals[start]).toHaveAttribute("aria-checked", "true")
    neutrals[start].focus()
    fireEvent.keyDown(neutrals[start], { key: "ArrowRight" })
    expect(document.activeElement).toBe(neutrals[start + 1])
    expect(document.documentElement.dataset.gray).toBe(GRAYS[start + 1].id)
    expect(document.cookie).toContain(`${GRAY_COOKIE}=${GRAYS[start + 1].id}`)

    const levels = screen.getByRole("radiogroup", { name: "Contrast" })
    fireEvent.click(
      levels.querySelector<HTMLButtonElement>('[role="radio"]:last-child')!
    )
    expect(document.documentElement.dataset.contrast).toBe("soft")
    expect(document.cookie).toContain(`${CONTRAST_COOKIE}=soft`)

    const accents = Array.from(
      screen
        .getByRole("radiogroup", { name: "Color theme" })
        .querySelectorAll<HTMLButtonElement>('[role="radio"]')
    )
    expect(accents).toHaveLength(THEMES.length)
    expect(accents.filter((r) => r.tabIndex === 0)).toHaveLength(1)

    accents[0].focus()
    fireEvent.keyDown(accents[0], { key: "ArrowRight" })
    expect(document.activeElement).toBe(accents[1])
    expect(document.documentElement.dataset.theme).toBe("flamingo")
    expect(document.cookie).toContain(`${THEME_COOKIE}=flamingo`)

    fireEvent.keyDown(accents[1], { key: "End" })
    expect(document.activeElement).toBe(accents[THEMES.length - 1])
    expect(document.documentElement.dataset.theme).toBe(
      THEMES[THEMES.length - 1].id
    )
  })
})
