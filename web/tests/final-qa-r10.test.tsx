import { cleanup, render } from "@testing-library/react"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { TimeSeries } from "@/components/kit/time-series"
import { Delta } from "@/components/widgets/delta"
import { DonutChart, donutRows } from "@/components/widgets/donut-chart"
import { GaugeChart } from "@/components/widgets/gauge-chart"
import { PulseBars, TickerNumber } from "@/components/widgets/live"
import { SeriesChart } from "@/components/widgets/series-chart"
import { Sparkline } from "@/components/widgets/sparkline"
import { partsCaption, trendCaption } from "@/lib/chart-caption"
import { DASH } from "@/lib/format"

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
})

function stubChartBox(width = 320, height = 240) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const h = this.classList.contains("recharts-legend-wrapper") ? 24 : height
      return {
        width,
        height: h,
        top: 0,
        left: 0,
        right: width,
        bottom: h,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }
    }
  )
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("Round 9-11 QA: Charts, Sparkline, TimeSeries & Live Widgets", () => {
  describe("1. DonutChart, GaugeChart, donutRows & partsCaption non-finite / negative filtering", () => {
    it("donutRows rejects negative, zero, NaN, and Infinity parts", () => {
      const rows = donutRows([
        { key: "ok", label: "Ok", value: 60 },
        { key: "zero", label: "Zero", value: 0 },
        { key: "neg", label: "Negative", value: -100 },
        { key: "nan", label: "Missing", value: Number.NaN },
        { key: "inf", label: "Overflow", value: Number.POSITIVE_INFINITY },
        { key: "ninf", label: "Underflow", value: Number.NEGATIVE_INFINITY },
        { key: "warn", label: "Warn", value: 40 },
      ])
      expect(rows.map((r) => [r.key, r.value])).toEqual([
        ["ok", 60],
        ["warn", 40],
      ])
    })

    it("partsCaption computes total and shares from positive finite parts only", () => {
      const sharePct = (r: number) => `${Math.round(r * 100)}%`
      // Canceling negative value must not zero out the total.
      expect(
        partsCaption(
          [
            { label: "Passed", value: 100 },
            { label: "Cancelled", value: -100 },
          ],
          String,
          sharePct,
          "Runs"
        )
      ).toBe("Runs: 100. Passed 100 (100%).")

      // NaN, Infinity, and negatives must never poison total or produce >100% shares.
      expect(
        partsCaption(
          [
            { label: "A", value: 60 },
            { label: "B", value: 40 },
            { label: "Neg", value: -50 },
            { label: "Nan", value: Number.NaN },
            { label: "Inf", value: Number.POSITIVE_INFINITY },
          ],
          String,
          sharePct
        )
      ).toBe("Total: 100. A 60 (60%), B 40 (40%).")

      // Only invalid / non-positive parts yields none.
      expect(
        partsCaption(
          [
            { label: "Neg", value: -10 },
            { label: "Nan", value: Number.NaN },
            { label: "Inf", value: Number.POSITIVE_INFINITY },
          ],
          String,
          sharePct
        )
      ).toBe("Total: none.")
    })

    it("DonutChart and GaugeChart compute totals and shares from filtered rows only", () => {
      stubChartBox(240, 240)
      const parts = [
        { key: "ok", label: "Passed", value: 100 },
        { key: "neg", label: "Refund", value: -100 },
        { key: "nan", label: "Broken", value: Number.NaN },
        { key: "inf", label: "Overflow", value: Number.POSITIVE_INFINITY },
      ]

      const { container: donut } = render(
        <DonutChart parts={parts} totalLabel="Runs" summary="Build runs." />
      )
      expect(donut.querySelector("figcaption")).toHaveTextContent(
        "Build runs. Runs: 100. Passed 100 (100%)."
      )
      expect(donut.textContent).not.toContain("NaN")
      expect(donut.textContent).toContain("100%")
      // Center SVG total label reads 100, not 0 or NaN.
      const donutTspans = Array.from(
        donut.querySelectorAll("svg text tspan"),
        (el) => el.textContent
      )
      expect(donutTspans).toContain("100")

      const { container: gauge } = render(
        <GaugeChart parts={parts} caption="Runs" summary="Gauge runs." />
      )
      expect(gauge.querySelector("figcaption")).toHaveTextContent(
        "Gauge runs. Runs: 100. Passed 100 (100%)."
      )
      expect(gauge.textContent).not.toContain("NaN")
      expect(gauge.textContent).toContain("100%")
      const gaugeTspans = Array.from(
        gauge.querySelectorAll("svg text tspan"),
        (el) => el.textContent
      )
      expect(gaugeTspans).toContain("100")
    })
  })

  describe("2 & 3. Single-point SeriesChart / TimeSeries dots and TimeSeries caption filtering", () => {
    it("SeriesChart renders visible dots for 1-point line, dashed, and area series and omits them for 2+ points", () => {
      stubChartBox(320, 240)
      const series = [
        { key: "a", label: "Line", as: "line" as const },
        { key: "b", label: "Dashed", as: "dashed" as const },
        { key: "c", label: "Area", as: "area" as const },
      ]

      const { container, rerender } = render(
        <SeriesChart
          data={[{ x: "Mon", a: 10, b: 20, c: 30 }]}
          xKey="x"
          series={series}
          summary="Single point chart."
        />
      )
      const singleDots = container.querySelectorAll("circle.recharts-dot")
      expect(singleDots.length).toBe(3)
      for (const dot of singleDots) {
        expect(dot.getAttribute("r")).toBe("3")
        expect(dot.getAttribute("stroke-width")).toBe("0")
        expect(dot.getAttribute("fill")).toMatch(/^var\(--color-[abc]\)$/)
      }

      rerender(
        <SeriesChart
          data={[
            { x: "Mon", a: 10, b: 20, c: 30 },
            { x: "Tue", a: 15, b: 25, c: 35 },
          ]}
          xKey="x"
          series={series}
          summary="Two point chart."
        />
      )
      expect(container.querySelectorAll("circle.recharts-dot").length).toBe(0)
    })

    it("TimeSeries renders a visible dot for 1 valid point and filters invalid timestamps out of figcaption", () => {
      stubChartBox(320, 220)
      const series = [
        { key: "rps" as const, label: "Requests", color: "var(--chart-1)" },
      ]

      const { container, rerender } = render(
        <TimeSeries
          data={[
            { at: "not-a-timestamp", rps: 9999 },
            { at: "2026-10-10T12:00:00Z", rps: 42 },
          ]}
          series={series}
          summary="Request rate."
        />
      )

      // Only 1 valid parsed row -> single-point dot is rendered.
      const dots = container.querySelectorAll("circle.recharts-dot")
      expect(dots.length).toBe(1)
      expect(dots[0].getAttribute("r")).toBe("3")
      expect(dots[0].getAttribute("stroke-width")).toBe("0")
      expect(dots[0].getAttribute("fill")).toBe(`var(--color-${series[0].key})`)

      // Screen-reader caption uses chartData (filtered), never the unparseable row or 9,999.
      const caption = container.querySelector("figcaption")?.textContent ?? ""
      expect(caption).toContain("1 point")
      expect(caption).toContain("42")
      expect(caption).not.toContain("not-a-timestamp")
      expect(caption).not.toContain("9,999")

      // When all timestamps are unparseable, caption reports No data.
      rerender(
        <TimeSeries
          data={[{ at: "bad-ts", rps: 500 }]}
          series={series}
          summary="Request rate."
        />
      )
      expect(container.querySelector("figcaption")).toHaveTextContent(
        "Request rate. No data."
      )

      // With 2+ valid rows, static dots are disabled.
      rerender(
        <TimeSeries
          data={[
            { at: "2026-10-10T12:00:00Z", rps: 42 },
            { at: "2026-10-10T13:00:00Z", rps: 84 },
          ]}
          series={series}
          summary="Request rate."
        />
      )
      expect(container.querySelectorAll("circle.recharts-dot").length).toBe(0)
    })
  })

  describe("4. Sparkline single-point aspect ratio & trendCaption singular", () => {
    it("uses uniform preserveAspectRatio for single-point Sparkline and singularizes trendCaption", () => {
      expect(trendCaption([42], String)).toBe(
        "Trend over 1 point: from 42 to 42, low 42, high 42."
      )
      expect(
        trendCaption([Number.NaN, 42, Number.POSITIVE_INFINITY], String)
      ).toBe("Trend over 1 point: from 42 to 42, low 42, high 42.")
      expect(trendCaption([10, 20], String)).toBe(
        "Trend over 2 points: from 10 to 20, low 10, high 20."
      )

      const { container, rerender } = render(
        <Sparkline data={[50]} height={24} />
      )
      const svg = container.querySelector('svg[data-slot="sparkline"]')
      expect(svg?.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet")
      expect(svg?.querySelector("circle")).not.toBeNull()
      expect(container.querySelector(".sr-only")).toHaveTextContent(
        "Trend over 1 point: from 50 to 50, low 50, high 50."
      )

      rerender(<Sparkline data={[10, 50]} height={24} />)
      expect(
        container
          .querySelector('svg[data-slot="sparkline"]')
          ?.getAttribute("preserveAspectRatio")
      ).toBe("none")
      expect(container.querySelector(".sr-only")).toHaveTextContent(
        "Trend over 2 points:"
      )
    })
  })

  describe("5. PulseBars fractional / max < 1 scale", () => {
    it("scales fractional series against their own maximum instead of clamping up to 1", () => {
      const { container } = render(
        <PulseBars values={[0.02, 0.05, 0.08]} summary="Error rate" />
      )
      const heights = Array.from(
        container.querySelectorAll<HTMLElement>('[data-slot="pulse-bar"] > div'),
        (el) => el.style.height
      )
      expect(heights).toEqual([
        "max(2px, 25%)",
        "max(2px, 62.5%)",
        "max(2px, 100%)",
      ])
    })

    it("respects explicit max < 1 and falls back to 1 only when resolved max <= 0", () => {
      const { container, rerender } = render(
        <PulseBars values={[0.1, 0.25, 0.5]} max={0.5} summary="Load" />
      )
      const heights = Array.from(
        container.querySelectorAll<HTMLElement>('[data-slot="pulse-bar"] > div'),
        (el) => el.style.height
      )
      expect(heights).toEqual([
        "max(2px, 20%)",
        "max(2px, 50%)",
        "max(2px, 100%)",
      ])

      rerender(<PulseBars values={[0, 0]} summary="Idle" />)
      const zeroHeights = Array.from(
        container.querySelectorAll<HTMLElement>('[data-slot="pulse-bar"] > div'),
        (el) => el.style.height
      )
      expect(zeroHeights).toEqual(["max(2px, 0%)", "max(2px, 0%)"])

      rerender(<PulseBars values={[0.5]} max={0} summary="Non-positive max" />)
      const fallbackHeights = Array.from(
        container.querySelectorAll<HTMLElement>('[data-slot="pulse-bar"] > div'),
        (el) => el.style.height
      )
      expect(fallbackHeights).toEqual(["max(2px, 50%)"])
    })
  })

  describe("6. TickerNumber & Delta NaN / non-finite handling", () => {
    it("TickerNumber snaps immediately on NaN / Infinity without scheduling a rAF loop", () => {
      const rafSpy = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation(() => 1)

      const { container, rerender } = render(<TickerNumber value={100} />)
      expect(rafSpy).not.toHaveBeenCalled()
      expect(
        container.querySelector('[data-slot="ticker-number"] [aria-hidden]')
      ).toHaveTextContent("100")

      // Finite -> NaN snaps immediately without rAF.
      rerender(<TickerNumber value={Number.NaN} />)
      expect(rafSpy).not.toHaveBeenCalled()
      expect(
        container.querySelector('[data-slot="ticker-number"] [aria-hidden]')
      ).toHaveTextContent(DASH)
      expect(
        container.querySelector('[data-slot="ticker-number"] .sr-only')
      ).toHaveTextContent(DASH)

      // NaN -> Finite snaps immediately without rAF (from.current was NaN).
      rerender(<TickerNumber value={250} />)
      expect(rafSpy).not.toHaveBeenCalled()
      expect(
        container.querySelector('[data-slot="ticker-number"] [aria-hidden]')
      ).toHaveTextContent("250")

      // Finite -> Infinity snaps immediately without rAF.
      rerender(<TickerNumber value={Number.POSITIVE_INFINITY} />)
      expect(rafSpy).not.toHaveBeenCalled()
      expect(
        container.querySelector('[data-slot="ticker-number"] [aria-hidden]')
      ).toHaveTextContent("∞")

      // Finite -> Finite still schedules normal rAF easing.
      rerender(<TickerNumber value={10} />)
      expect(rafSpy).not.toHaveBeenCalled()
      rerender(<TickerNumber value={20} />)
      expect(rafSpy).toHaveBeenCalledTimes(1)

      // Reduced motion + NaN settles cleanly without looping.
      const prevMatchMedia = window.matchMedia
      window.matchMedia = vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
      try {
        rerender(<TickerNumber value={Number.NaN} />)
        expect(
          container.querySelector('[data-slot="ticker-number"] [aria-hidden]')
        ).toHaveTextContent(DASH)
      } finally {
        window.matchMedia = prevMatchMedia
      }
    })

    it("Delta treats NaN and Infinity as flat/neutral instead of a downward danger arrow", () => {
      const { container } = render(
        <>
          <Delta value={Number.NaN} text={DASH} />
          <Delta value={Number.NaN} text={DASH} goodWhen="down" />
          <Delta value={Number.NaN} text={DASH} look="text" />
          <Delta value={Number.POSITIVE_INFINITY} text="∞" />
          <Delta value={Number.NEGATIVE_INFINITY} text="−∞" />
        </>
      )
      const nodes = Array.from(container.querySelectorAll('[data-slot="delta"]'))
      expect(nodes).toHaveLength(5)
      for (const node of nodes) {
        expect(node.getAttribute("data-good")).toBeNull()
        expect(node.querySelector(".sr-only")).toHaveTextContent("No change:")
        expect(node.className).not.toContain("danger")
      }
    })
  })
})
