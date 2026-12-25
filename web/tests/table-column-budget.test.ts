import { createElement } from "react"
import { describe, expect, it } from "vitest"

import { contentWidth, keptWidth } from "@/components/kit/cell-width"
import {
  columnOptionsOf,
  flattenTanStackLeafColumns,
  type Columns,
} from "@/components/kit/data-table"
import { EntityChip } from "@/components/kit/entity-chip"
import { NameLine } from "@/components/kit/name-line"
import {
  MAX_FIT_PX,
  SELECT_COLUMN_WIDTH,
  buildColumnWidthCss,
  buildTableBudgetCss,
  columnCellPx,
  columnHeadPx,
  columnHeadStyle,
  columnWidths,
  computeColumnRevealBreakpoints,
  parseLegacyResponsiveVisibility,
  parseWidthClassPx,
  resolveTableColumnBudget,
  type ColumnBudgetItem,
} from "@/components/kit/table-columns"
import { Tag } from "@/components/kit/tag"
import { Time } from "@/components/kit/time"

const MATRIX_COLUMNS: ColumnBudgetItem[] = [
  { id: "name", priority: 1, minWidth: 140, hideable: false },
  { id: "status", priority: 1, width: "w-24" }, // 96 at 16px, 120 at 20px
  { id: "util", priority: 2, width: "w-36" }, // 144
  { id: "endpoint", priority: 3, width: "w-44" }, // 176
  { id: "owner", priority: 4, width: "w-32" }, // 128
  { id: "tags", priority: 4, width: "w-40" }, // 160
  { id: "rps", priority: 2, width: "w-24" }, // 96
  { id: "updatedAt", priority: 3, width: "w-24" }, // 96
  {
    id: "actions",
    priority: 1,
    width: "w-11",
    hideable: false,
    cellKind: "menu",
  }, // 44
]

function visibleIds(
  columns: ColumnBudgetItem[],
  width: number | null,
  extraOrOpts: Parameters<typeof resolveTableColumnBudget>[2] = 0
) {
  const res = resolveTableColumnBudget(columns, width, extraOrOpts)
  return {
    ...res,
    visible: columns.filter((c) => !res.hiddenIds.has(c.id)).map((c) => c.id),
  }
}

describe("parseWidthClassPx", () => {
  it("parses Tailwind scale, arbitrary px, and arbitrary rem widths across root font sizes", () => {
    expect(parseWidthClassPx("w-24")).toBe(96)
    expect(parseWidthClassPx("w-24", 20)).toBe(120)
    expect(parseWidthClassPx("w-11")).toBe(44)
    expect(parseWidthClassPx("w-[140px]", 20)).toBe(140)
    expect(parseWidthClassPx("w-[10rem]", 16)).toBe(160)
    expect(parseWidthClassPx("w-[10rem]", 20)).toBe(200)
    expect(parseWidthClassPx("hidden md:w-40")).toBeNull()
    expect(parseWidthClassPx("w-24 w-32")).toBe(128)
  })
})

describe("flattenTanStackLeafColumns & columnOptionsOf", () => {
  type NestedRow = {
    name: string
    status: string
    nested: { detail: string; score: number }
  }

  it("matches TanStack leaf IDs for dotted accessors, header-derived accessorFns, explicit IDs, and column groups", () => {
    const cols: Columns<NestedRow> = [
      {
        accessorFn: (r) => r.name,
        header: "Service",
        meta: { hideable: false, priority: 1, minWidth: 140 },
      },
      {
        accessorKey: "nested.detail",
        header: "Details",
        meta: { priority: 2, width: "w-44" },
      },
      {
        id: "metrics",
        header: "Metrics",
        columns: [
          {
            accessorKey: "nested.score",
            header: "Score",
            meta: { priority: 2, width: "w-24" },
          },
        ],
      },
      {
        id: "explicitStatus",
        accessorFn: (r) => r.status,
        header: "Status",
        meta: { priority: 1, width: "w-28" },
      },
    ]

    expect(flattenTanStackLeafColumns(cols).map((l) => l.id)).toEqual([
      "Service",
      "nested_detail",
      "nested_score",
      "explicitStatus",
    ])
    expect(columnOptionsOf(cols)).toEqual([
      { id: "Service", label: "Service", hideable: false },
      { id: "nested_detail", label: "Details", hideable: true },
      { id: "nested_score", label: "Score", hideable: true },
      { id: "explicitStatus", label: "Status", hideable: true },
    ])
  })
})

describe("resolveTableColumnBudget", () => {
  it("stays unmeasured when container width is null or 0 (SSR / hidden)", () => {
    const ssr = visibleIds(MATRIX_COLUMNS, null)
    expect(ssr.measured).toBe(false)
    expect(ssr.hiddenIds.size).toBe(0)
    expect(ssr.overflowFallback).toBe(false)

    const hidden = visibleIds(MATRIX_COLUMNS, 0)
    expect(hidden.measured).toBe(false)
  })

  it("shows a column as soon as it and every more important one are whole", () => {
    // 280 for name, status and actions, then each column's own width more.
    const reveals: [string, number][] = [
      ["util", 424],
      ["rps", 520],
      ["endpoint", 696],
      ["updatedAt", 792],
      ["owner", 920],
      ["tags", 1080],
    ]
    for (const [id, width] of reveals) {
      expect(visibleIds(MATRIX_COLUMNS, width - 1).visible).not.toContain(id)
      expect(visibleIds(MATRIX_COLUMNS, width).visible).toContain(id)
    }
    expect(visibleIds(MATRIX_COLUMNS, 280).visible).toEqual([
      "name",
      "status",
      "actions",
    ])
  })

  it("takes no room from a name or a text below 600, 840 and 1080px", () => {
    const columns: ColumnBudgetItem[] = [
      { id: "name", minWidth: 140, cellPx: 300, wrap: "clamp-2", hideable: false },
      { id: "status", width: "w-24" },
      { id: "owner", priority: 3, width: "w-32" },
      { id: "kind", priority: 4, width: "w-24" },
    ]
    const shows = (id: string, width: number, cols = columns) =>
      visibleIds(cols, width).visible.includes(id)
    // Whole: 300 + 96 + 128, then 96 more.
    expect([shows("owner", 523), shows("owner", 524)]).toEqual([false, true])
    expect([shows("kind", 619), shows("kind", 620)]).toEqual([false, true])
    // A long text keeps its room up to the fixed width, then gives it.
    const long = columns.map((col) =>
      col.id === "name" ? { ...col, cellPx: 620 } : col
    )
    expect([shows("owner", 839, long), shows("owner", 840, long)]).toEqual([
      false,
      true,
    ])
    expect([shows("kind", 939, long), shows("kind", 940, long)]).toEqual([
      false,
      true,
    ])
  })

  it("waits for 600, 840 and 1080px where a need is not known, and never before a more important column", () => {
    const columns: ColumnBudgetItem[] = [
      { id: "name", minWidth: 140, hideable: false },
      { id: "kind", priority: 2, width: "w-24" },
      { id: "custom", priority: 3 }, // flexible, cells the kit can't read
      { id: "region", priority: 3, width: "w-24" },
      { id: "owner", priority: 4, width: "w-24" },
    ]
    const at = (width: number, cols = columns) => visibleIds(cols, width).visible
    expect(at(236)).toEqual(["name", "kind"])
    expect(at(839)).toEqual(["name", "kind"])
    expect(at(840)).toEqual(["name", "kind", "custom", "region"])
    expect(at(1080)).toContain("owner")
    // A `minWidth` says what it needs.
    const said = columns.map((col) =>
      col.id === "custom" ? { ...col, minWidth: 100 } : col
    )
    expect(at(700, said)).toHaveLength(5)
    // The browser lays the table out: nothing is known.
    const blind = MATRIX_COLUMNS.map((col) => ({ ...col, blind: true }))
    expect(at(599, blind)).toEqual(["name", "status", "actions"])
    expect(at(839, blind)).toEqual(["name", "status", "util", "rps", "actions"])
    for (const cols of [columns, said, blind]) {
      const reveals = computeColumnRevealBreakpoints(cols)
      for (let width = 200; width <= 1200; width += 7) {
        const hidden = resolveTableColumnBudget(cols, width).hiddenIds
        for (const [id, { revealPx }] of reveals)
          expect(hidden.has(id)).toBe(width < revealPx)
      }
    }
  })

  it("settles which columns show with the first rows: wider rows later drop none", () => {
    const first: ColumnBudgetItem[] = [
      { id: "service", minWidth: 180, cellPx: 200, hideable: false },
      { id: "checks", minWidth: 120, cellPx: 160 },
      { id: "level", width: "fit", headPx: 60, cellPx: 96, settledPx: 96 },
      { id: "fired", priority: 2, width: "fit", cellPx: 100, settledPx: 100 },
    ]
    const later = first.map((col) =>
      col.id === "level" ? { ...col, cellPx: 116 } : col
    )
    const need = 200 + 160 + 96 + 100
    for (const cols of [first, later]) {
      expect(resolveTableColumnBudget(cols, need).hiddenIds.size).toBe(0)
      expect(resolveTableColumnBudget(cols, need).overflowFallback).toBe(false)
      expect([...resolveTableColumnBudget(cols, need - 1).hiddenIds]).toEqual([
        "fired",
      ])
    }
    // A chip in a column that had none: 100px more, and still none goes.
    const chips = (keepPx: number): ColumnBudgetItem[] => [
      { id: "event", minWidth: 160, cellPx: 200, hideable: false },
      { id: "to", width: "fit", wrap: "truncate", cellPx: 80, keepPx, settledKeepPx: 0 },
      { id: "at", priority: 2, width: "fit", cellPx: 100 },
    ]
    for (const keepPx of [0, 180]) {
      expect(visibleIds(chips(keepPx), 380).visible).toHaveLength(3)
      expect(visibleIds(chips(keepPx), 379).visible).toHaveLength(2)
    }
    // The 20px come off the flexible columns.
    expect(columnWidths(later).get("level")).toBe("116px")
    expect(columnWidths(later).get("service")).toContain("clamp(0px - 20px, ")
  })

  it("sheds rightmost priority-4 column when Select Mode's checkbox would crush primary below 140px (1080px repro)", () => {
    const normal1080 = visibleIds(MATRIX_COLUMNS, 1080, 0)
    expect(normal1080.visible).toEqual(MATRIX_COLUMNS.map((c) => c.id))
    expect(normal1080.overflowFallback).toBe(false)

    const select1080 = visibleIds(MATRIX_COLUMNS, 1080, SELECT_COLUMN_WIDTH)
    expect(select1080.visible).not.toContain("tags")
    expect(select1080.visible).toContain("owner")
    expect(select1080.overflowFallback).toBe(false)

    const select1120 = visibleIds(MATRIX_COLUMNS, 1120, { selectColumn: true })
    expect(select1120.visible).toEqual(MATRIX_COLUMNS.map((c) => c.id))
  })

  it("scales fixed Tailwind widths and Select checkbox with root font size (245px @ 20px repro)", () => {
    const cols: ColumnBudgetItem[] = [
      { id: "name", priority: 1, minWidth: 140, hideable: false },
      { id: "status", priority: 1, width: "w-24" }, // 96px @ 16px, 120px @ 20px
    ]
    // At 16px root: 140 + 96 = 236 <= 245 (fits, no fallback).
    const at16 = visibleIds(cols, 245, { rootFontPx: 16 })
    expect(at16.overflowFallback).toBe(false)

    // At 20px root: 140 + 120 = 260 > 245 (activates fallback at 260px).
    const at20 = visibleIds(cols, 245, { rootFontPx: 20 })
    expect(at20.overflowFallback).toBe(true)
    expect(at20.minTableWidth).toBe(260)

    // The checkbox's room scales from 40px (@16px) to 50px (@20px): a third
    // column of 40px needs 140 + 120 + 40 + 40 = 340. It costs a column that
    // can go, never a table that scrolls while nothing is ticked.
    const third = [...cols, { id: "n", priority: 2 as const, width: "w-8" }]
    const options = { rootFontPx: 20, selectColumn: true }
    const reveals = computeColumnRevealBreakpoints(third, options)
    expect(reveals.get("n")!.revealPx).toBe(340)
    const legacy = [
      ...cols,
      { id: "n", width: "w-8", className: "hidden @[100px]:table-cell" },
    ]
    expect(visibleIds(legacy, 339, options).visible).not.toContain("n")
    expect(visibleIds(legacy, 340, options).visible).toContain("n")
    expect(visibleIds(cols, 290, options).overflowFallback).toBe(false)
  })

  it("matches legacy hidden md:table-cell visibility against viewportWidth without false overflow", () => {
    expect(parseLegacyResponsiveVisibility("hidden md:table-cell")).toEqual({
      viewportMinPx: 768,
      containerMinPx: null,
      alwaysHidden: false,
    })
    const legacyCols: ColumnBudgetItem[] = [
      { id: "name", priority: 1, minWidth: 140, hideable: false },
      {
        id: "details",
        width: "w-44",
        className: "hidden md:table-cell",
      },
      { id: "status", priority: 1, width: "w-24" },
    ]
    // Below md (390px viewport): details is CSS-hidden -> contributes 0px and 0 span.
    const belowMd = visibleIds(legacyCols, 300, { viewportWidth: 390 })
    expect(belowMd.visible).toEqual(["name", "status"])
    expect(belowMd.overflowFallback).toBe(false)

    // At 900px viewport with 300px container: details would exceed 300px, so it sheds cleanly.
    const aboveMdNarrow = visibleIds(legacyCols, 300, { viewportWidth: 900 })
    expect(aboveMdNarrow.visible).toEqual(["name", "status"])
    expect(aboveMdNarrow.overflowFallback).toBe(false)

    // At 900px viewport with 450px container: all 3 fit (140 + 176 + 96 = 412 <= 450).
    const aboveMdWide = visibleIds(legacyCols, 450, { viewportWidth: 900 })
    expect(aboveMdWide.visible).toEqual(["name", "details", "status"])
  })

  it("retains a usable data column when all columns are responsive (never renders 0 columns)", () => {
    const allP2: ColumnBudgetItem[] = [
      { id: "name", priority: 2, minWidth: 140 },
      { id: "status", priority: 2, width: "w-28" },
    ]
    const narrow = visibleIds(allP2, 245)
    expect(narrow.visible).toEqual(["name"])
    expect(narrow.overflowFallback).toBe(false)

    const wide = visibleIds(allP2, 620)
    expect(wide.visible).toEqual(["name", "status"])
  })

  it("applies matching head width for widthless cellKind='menu' and minWidth > fixedWidth", () => {
    expect(columnHeadStyle({ cellKind: "menu" }, 16)).toEqual({
      width: "2.75rem",
    })
    expect(columnHeadStyle({ width: "w-24", minWidth: 112 }, 16)).toEqual({
      width: 112,
    })
    // At 20px root, w-24 is 120px >= 112px so no inline override needed.
    expect(columnHeadStyle({ width: "w-24", minWidth: 112 }, 20)).toBeUndefined()
  })

  it("enforces equal-split budget for multiple flexible columns and horizontal fallback when infeasible", () => {
    const tightTwoFlex: ColumnBudgetItem[] = [
      { id: "name", priority: 1, minWidth: 160, hideable: false },
      { id: "notes", priority: 2, minWidth: 120 },
      { id: "status", priority: 1, width: "w-80" }, // 320
    ]
    expect(visibleIds(tightTwoFlex, 600).visible).toEqual(["name", "status"])

    const infeasible: ColumnBudgetItem[] = [
      { id: "name", priority: 1, minWidth: 140, hideable: false },
      { id: "status", priority: 1, width: "w-24" },
      { id: "region", priority: 1, width: "w-32" },
      { id: "cluster", priority: 1, width: "w-36" },
      {
        id: "actions",
        priority: 1,
        width: "w-11",
        hideable: false,
        cellKind: "menu",
      },
    ]
    const res = visibleIds(infeasible, 360)
    expect(res.visible).toEqual([
      "name",
      "status",
      "region",
      "cluster",
      "actions",
    ])
    expect(res.overflowFallback).toBe(true)
    expect(res.minTableWidth).toBe(552)
  })

  it("computes SSR reveal breakpoints matching resolveTableColumnBudget at every width", () => {
    const runsCols: ColumnBudgetItem[] = [
      { id: "level", priority: 1, width: "w-28" },
      { id: "spider", priority: 1, minWidth: 180, hideable: false },
      { id: "triggers", priority: 2, minWidth: 200 },
      { id: "squads", priority: 3, minWidth: 160 },
      { id: "items", priority: 2, width: "w-24" },
      { id: "runtime_s", priority: 3, width: "w-24" },
      { id: "source", priority: 4, width: "w-24" },
      { id: "fired_at", priority: 1, width: "w-32" },
    ]

    const breakpoints = computeColumnRevealBreakpoints(runsCols)
    expect(breakpoints.get("source")).toEqual({
      ownMinPx: 1080,
      revealPx: 1128,
      viewportMinPx: null,
    })

    // Verify 100% parity between SSR reveal breakpoints and live JS budget across
    // every width from 320px to 1600px.
    for (const cols of [MATRIX_COLUMNS, runsCols]) {
      const map = computeColumnRevealBreakpoints(cols)
      for (let w = 320; w <= 1600; w += 17) {
        const jsHidden = resolveTableColumnBudget(cols, w).hiddenIds
        const cssHidden = new Set<string>()
        for (const [id, { revealPx }] of map) {
          if (w < revealPx) cssHidden.add(id)
        }
        expect(cssHidden).toEqual(jsHidden)
      }
    }

    const css = buildTableBudgetCss("tbl-1", runsCols)
    expect(css).toContain(
      '[data-table-budget="tbl-1"] :is(th,td)[data-col-id="source"]{display:none}'
    )
    expect(css).toContain(
      '@container table (min-width:1128px){[data-table-budget="tbl-1"] :is(th,td)[data-col-id="source"]{display:table-cell}}'
    )
  })

  it("wraps legacy viewport reveal rules in @media (min-width:...) so SSR budget never overrides hidden lg:table-cell below lg", () => {
    const legacyCols: ColumnBudgetItem[] = [
      { id: "name", priority: 1, minWidth: 160, hideable: false },
      { id: "details", width: "w-44", className: "hidden lg:table-cell" },
      { id: "status", priority: 1, width: "w-24" },
    ]
    const breakpoints = computeColumnRevealBreakpoints(legacyCols)
    expect(breakpoints.get("details")).toEqual({
      ownMinPx: 0,
      revealPx: 432,
      viewportMinPx: 1024,
    })

    const css = buildTableBudgetCss("tbl-legacy", legacyCols)
    expect(css).toContain(
      '[data-table-budget="tbl-legacy"] :is(th,td)[data-col-id="details"]{display:none}@media (min-width:1024px){@container table (min-width:432px){[data-table-budget="tbl-legacy"] :is(th,td)[data-col-id="details"]{display:table-cell}}}'
    )
  })
})

describe("column grow (weighted flexible columns)", () => {
  const WEIGHTED: ColumnBudgetItem[] = [
    { id: "service", priority: 1, minWidth: 180, grow: 2, hideable: false },
    { id: "level", priority: 1, width: "w-28" }, // 112
    { id: "checks", priority: 2, minWidth: 160 },
    { id: "groups", priority: 2, minWidth: 160 },
    { id: "fired", priority: 1, width: "w-36" }, // 144
  ]

  it("gives each flexible column its share of what the others leave, when no column's content is known", () => {
    const widths = columnWidths(WEIGHTED)
    expect(widths.get("level")).toBe("112px")
    expect(widths.get("service")).toBe(
      "calc((100cqw - 256px - var(--select-col)) * 0.5)"
    )
    expect(widths.get("checks")).toBe(
      "calc((100cqw - 256px - var(--select-col)) * 0.25)"
    )
  })

  it("leaves hidden columns out", () => {
    const widths = columnWidths(WEIGHTED, {
      hiddenIds: new Set(["groups", "level"]),
    })
    expect(widths.get("service")).toBe(
      "calc((100cqw - 144px - var(--select-col)) * 0.6667)"
    )
    expect(widths.has("groups")).toBe(false)
  })

  it("leaves a lone flexible column the rest of the table", () => {
    expect(columnWidths(MATRIX_COLUMNS).get("name")).toBe("auto")
  })

  it("ignores grow that is not a positive number", () => {
    const widths = columnWidths([
      { id: "a", grow: 0 },
      { id: "b", grow: Number.NaN },
      { id: "c", grow: 2 },
    ])
    expect(widths.get("a")).toContain("* 0.25")
    expect(widths.get("b")).toContain("* 0.25")
    expect(widths.get("c")).toContain("* 0.5")
  })

  it("keeps every weighted column at or above its floor, or sheds a column", () => {
    // service floor 180 at 2 shares, checks/groups floor 160 at 1 share:
    // one share must be >= 160, so the flexible columns need 4 * 160 = 640.
    const fits = resolveTableColumnBudget(WEIGHTED, 256 + 640)
    expect(fits.hiddenIds.size).toBe(0)
    expect(fits.overflowFallback).toBe(false)

    const tight = resolveTableColumnBudget(WEIGHTED, 256 + 639)
    expect([...tight.hiddenIds]).toEqual(["groups"])
    // With groups gone: 3 shares, one share >= 160 -> 480 needed, 895 - 256 fits.
    expect(tight.overflowFallback).toBe(false)
  })

  it("matches the unweighted budget when every grow is 1", () => {
    const plain = WEIGHTED.map((c) => ({ ...c, grow: undefined }))
    const ones = WEIGHTED.map((c) => (c.width ? c : { ...c, grow: 1 }))
    for (const width of [500, 700, 736, 737, 900, 1200]) {
      expect([...resolveTableColumnBudget(ones, width).hiddenIds]).toEqual([
        ...resolveTableColumnBudget(plain, width).hiddenIds,
      ])
    }
  })
})

describe("columns as wide as what they hold", () => {
  /** `columnWidths` at a container width, as numbers. */
  function widthsAt(columns: ColumnBudgetItem[], container: number, select = 0) {
    const clamp = (lo: number, x: number, hi: number) =>
      Math.min(Math.max(x, lo), hi)
    const out = new Map<string, number>()
    let rest = container - select
    let auto = ""
    for (const [id, css] of columnWidths(columns)) {
      if (css === "auto") {
        auto = id
        continue
      }
      const js = css
        .replaceAll("calc(", "(")
        .replaceAll("100cqw", String(container))
        .replaceAll("var(--select-col)", String(select))
        .replaceAll(/(\d)px/g, "$1")
      const value = new Function("clamp", "max", `return ${js}`)(
        clamp,
        Math.max
      ) as number
      out.set(id, value)
      rest -= value
    }
    if (auto) out.set(auto, rest)
    return out
  }

  const COLUMNS: ColumnBudgetItem[] = [
    { id: "name", minWidth: 180, headPx: 90, cellPx: 220, hideable: false },
    { id: "status", width: "fit", headPx: 76, cellPx: 104 },
    { id: "owner", width: "fit", wrap: "truncate", headPx: 70, cellPx: 140, keepPx: 140 },
    { id: "groups", minWidth: 120, headPx: 96, cellPx: 280 },
    { id: "latency", width: "w-20", headPx: 92, cellPx: 70 },
  ]

  it("never makes a column narrower than its head, or than cells that can't be cut", () => {
    const widths = columnWidths(COLUMNS)
    expect(widths.get("latency")).toBe("92px") // w-20 is 80
    expect(widths.get("status")).toBe("104px")
  })

  it("fills the table exactly, at every width, Select Mode included", () => {
    for (const container of [580, 640, 700, 900, 1400])
      for (const select of [0, 40]) {
        const widths = [...widthsAt(COLUMNS, container, select).values()]
        const total = widths.reduce((sum, width) => sum + width, select)
        // Below the floors only Select Mode's own 40px may be missing.
        if (container >= 580) expect(total).toBeCloseTo(container, 0)
      }
  })

  it("gives room to cut names first, then to flexible columns by need, then by grow", () => {
    // Floors: 180 + 104 + 140 + 120 + 92 = 636; the owner's least is 80.
    const at = (container: number) => widthsAt(COLUMNS, container)
    expect(at(576).get("owner")).toBe(80)
    expect(at(606).get("owner")).toBe(110)
    expect(at(606).get("name")).toBe(180)
    expect(at(636).get("owner")).toBe(140)
    // name needs 40 more, groups 160: 100px of room is split 20 / 80.
    expect(at(736).get("name")).toBeCloseTo(200, 0)
    expect(at(736).get("groups")).toBeCloseTo(200, 0)
    // Nothing is cut any more; what is left is split evenly.
    expect(at(936).get("name")).toBeCloseTo(270, 0)
    expect(at(936).get("owner")).toBe(140)
  })

  it("cuts one long owner at MAX_FIT_PX while another column needs the room", () => {
    // One 50-char owner measured 384px: it took the room the name needed.
    const outlier = COLUMNS.map((col) =>
      col.id === "owner" ? { ...col, cellPx: 384 } : col
    )
    // Whole: 220 + 104 + 240 + 280 + 92 = 936. Until then the owner has 240.
    for (const container of [736, 836, 936])
      expect(widthsAt(outlier, container).get("owner")).toBe(MAX_FIT_PX)
    expect(widthsAt(outlier, 836).get("name")).toBeLessThan(220)
    expect(widthsAt(outlier, 936).get("name")).toBeCloseTo(220, 0)
  })

  it("gives spare room to a name cut at MAX_FIT_PX first, up to its widest cell, then to the flexible columns", () => {
    const outlier = COLUMNS.map((col) =>
      col.id === "owner" ? { ...col, cellPx: 384 } : col
    )
    const at = (container: number, select = 0) =>
      widthsAt(outlier, container, select)
    expect(at(1000).get("owner")).toBeCloseTo(304, 0)
    expect(at(1000).get("name")).toBeCloseTo(220, 0)
    expect(at(1000, 40).get("owner")).toBeCloseTo(264, 0)
    expect(at(1080).get("owner")).toBeCloseTo(384, 0)
    expect(at(1280).get("owner")).toBeCloseTo(384, 0)
    expect(at(1280).get("name")).toBeCloseTo(320, 0)
    for (const container of [736, 936, 1000, 1080, 1280])
      for (const select of [0, 40]) {
        const widths = [...at(container, select).values()]
        expect(widths.reduce((sum, w) => sum + w, select)).toBeCloseTo(
          container,
          0
        )
      }
    // It drops no column sooner.
    const short = COLUMNS.map((col) =>
      col.id === "owner" ? { ...col, cellPx: MAX_FIT_PX } : col
    )
    for (let width = 300; width <= 1300; width += 20)
      expect(resolveTableColumnBudget(outlier, width).hiddenIds).toEqual(
        resolveTableColumnBudget(short, width).hiddenIds
      )
    // Where a flexible column's need is not known, no room is spare.
    const unread = outlier.map((col) =>
      col.id === "groups" ? { ...col, cellPx: undefined } : col
    )
    expect(widthsAt(unread, 1280).get("owner")).toBe(MAX_FIT_PX)
  })

  it("lets long text in a flexible column change widths, never which columns show", () => {
    const long = COLUMNS.map((col) =>
      !col.width ? { ...col, cellPx: 600 } : col
    )
    for (const width of [500, 575, 576, 800])
      expect([...resolveTableColumnBudget(long, width).hiddenIds]).toEqual([
        ...resolveTableColumnBudget(COLUMNS, width).hiddenIds,
      ])
  })

  it("drops the least important column before an id, a chip or a name is cut, the checkbox counted", () => {
    // Live stream's shape: a sized service, a `fit` id, a message, a figure.
    const columns: ColumnBudgetItem[] = [
      { id: "level", width: "w-24", cellPx: 116 },
      { id: "service", width: "w-36", wrap: "truncate", cellPx: 172, keepPx: 172 },
      { id: "trace", priority: 2, width: "fit", wrap: "truncate", cellPx: 92, keepPx: 92 },
      { id: "message", wrap: "truncate", cellPx: 360 },
      { id: "latency", priority: 2, width: "w-20", headPx: 96, cellPx: 80 },
    ]
    for (const selectColumn of [false, true])
      for (let width = 600; width <= 860; width += 4) {
        const { hiddenIds } = resolveTableColumnBudget(columns, width, {
          selectColumn,
        })
        const shown = columns.filter((col) => !hiddenIds.has(col.id))
        const widths = widthsAt(shown, width, selectColumn ? SELECT_COLUMN_WIDTH : 0)
        expect(widths.get("service")).toBe(172)
        expect(widths.get("trace") ?? 92).toBe(92)
        expect(hiddenIds.has("latency")).toBe(
          width < 116 + 172 + 92 + 160 + 96 + (selectColumn ? SELECT_COLUMN_WIDTH : 0)
        )
      }
  })

  it("squeezes names, and only then scrolls, when no column is left to go", () => {
    const columns: ColumnBudgetItem[] = [
      { id: "name", minWidth: 140, wrap: "truncate", keepPx: 220, cellPx: 220 },
      { id: "owner", width: "fit", wrap: "truncate", cellPx: 200, keepPx: 200 },
      { id: "status", width: "fit", cellPx: 100 },
    ]
    const at = (width: number) => resolveTableColumnBudget(columns, width)
    expect(at(520).overflowFallback).toBe(false)
    expect(widthsAt(columns, 520).get("owner")).toBe(200)
    // 200px missing of the 80 + 120 the two can give: both are at their least.
    expect(at(320).overflowFallback).toBe(false)
    expect(widthsAt(columns, 320).get("owner")).toBeCloseTo(80, 0)
    expect(widthsAt(columns, 320).get("name")).toBeCloseTo(140, 0)
    expect(at(319).minTableWidth).toBe(320)
  })

  it("cuts a head only when it is absurdly long", () => {
    expect(columnHeadPx(60, { sortable: true })).toBe(90)
    expect(columnHeadPx(400)).toBeLessThan(200)
    expect(columnCellPx(61) % 4).toBe(0)
  })

  it("hides idle sort arrows only while something is cut, before a column goes", () => {
    const css = buildColumnWidthCss("t", [
      { id: "name", minWidth: 180, cellPx: 260, hideable: false },
      { id: "status", width: "w-24" },
      { id: "extra", width: "w-24", priority: 2 },
    ])
    // All three show from 260 + 96 + 96, where nothing is cut.
    expect(css).toContain(
      '@container table (min-width:452px){[data-table-budget="t"] thead{--idle-arrow:0.6}}'
    )
    // Two columns: name and status need 260 + 96.
    expect(css).toContain(
      '@container table (min-width:356px){[data-table-budget="t"] thead{--idle-arrow:0.6}}'
    )
  })
})

describe("contentWidth", () => {
  it("knows text, plain elements and kit cells, and says when it doesn't know", () => {
    const text = contentWidth("eu-core-ingest")!
    expect(text).toBeGreaterThan(85)
    expect(text).toBeLessThan(110)
    const small = contentWidth(
      createElement("span", { className: "text-xs" }, "eu-core-ingest")
    )!
    expect(small).toBeCloseTo((text * 12) / 14, 5)
    expect(contentWidth(createElement(Tag, null, "Batch"))).toBeGreaterThan(40)
    expect(contentWidth(createElement("span", { className: "sr-only" }, "x"))).toBe(0)
    expect(contentWidth(createElement(() => null))).toBeNull()
    expect(
      contentWidth(createElement("div", null, "a", createElement(() => null)))
    ).toBeNull()
  })

  it("knows what a cell must show whole: ids and chips, not text or labels", () => {
    const id = createElement("span", { className: "font-mono text-xs" }, "tr_100000")
    expect(keptWidth(id)).toBe(contentWidth(id))
    expect(keptWidth(createElement("div", null, id))).toBeGreaterThan(60)
    expect(keptWidth("Partition checkpoint committed")).toBe(0)
    expect(keptWidth(createElement(Tag, null, "Batch"))).toBe(0)
    const chip = createElement(
      EntityChip,
      { href: "/items/1", icon: null } as never,
      "order-webhook"
    )
    expect(keptWidth(chip)).toBe(contentWidth(chip))
    const name = (props: Omit<Parameters<typeof NameLine>[0], "children">) =>
      createElement(NameLine, props as never, "checkout_core")
    expect(keptWidth(name({}))).toBe(0)
    // A name's id is part of it, a tag behind it is not.
    expect(
      keptWidth(name({ mono: true, trailing: createElement(Tag, null, "Batch") }))
    ).toBe(contentWidth(name({ mono: true })))
    expect(keptWidth(name({ mono: true, secondary: "run-0240" }))).toBeGreaterThan(
      keptWidth(name({ mono: true }))
    )
  })

  it("measures a no-break space as a space (350 ms)", () => {
    expect(contentWidth("350\u00a0ms")).toBe(contentWidth("350 ms"))
  })

  it("gives a ticking time one width", () => {
    const a = contentWidth(createElement(Time, { iso: "2026-12-01", mode: "ago" }))
    const b = contentWidth(createElement(Time, { iso: "2020-01-01", mode: "ago" }))
    expect(a).toBe(b)
  })
})
