"use client"

import { useCallback, useMemo, useState } from "react"

import {
  SortSelect,
  hasOrder,
  TableFooter,
  TableStrip,
} from "@/components/kit/columns-menu"
import { CardGrid } from "@/components/kit/layout"
import { factWidths } from "@/components/kit/link-card"
import { PageSizeSelect, Pager } from "@/components/kit/pager"
import { SkeletonCard } from "@/components/kit/states"
import { useAshy } from "@/components/kit/ashy-context"
import { defaultSortOptions, DIMMED } from "@/components/kit/table-core"
import { useIsomorphicLayoutEffect } from "@/hooks/use-isomorphic-layout-effect"
import { useRowsPerPage } from "@/hooks/use-page-size-pref"
import { useKept } from "@/hooks/use-kept"
import { usePendingPhase } from "@/hooks/use-pending-phase"
import { useSearchState } from "@/hooks/use-search-state"
import { nounFor, num, type Noun } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Whole rows of cards in two, three and four columns. */
const CARD_PAGE_SIZES = [12, 24, 48, 96] as const

export type CardSort<T> = {
  /** Its name in the URL: `?sort=-health`. */
  id: string
  label: string
  value: (row: T) => string | number | null | undefined
  /** The direction offered first; figures start with the highest. */
  first?: "asc" | "desc"
}

export type CardListProps<T> = {
  /** The list's accessible name. */
  label: string
  /** Every entry the filters leave; the list sorts and pages them. */
  rows: readonly T[]
  getRowId: (row: T) => string
  /** One entry: a `LinkCard`. */
  renderCard: (row: T) => React.ReactNode
  /** Shown when nothing is left: `NoMatches`, or an `EmptyState`. */
  empty: React.ReactNode
  /** A `FilterBar`, 8px above the cards. */
  filters?: React.ReactNode
  /** Changes with the filters: a new one starts from page 1. */
  filterKey?: string
  /** What the cards can be sorted by, in a Sort select. Left out: `rows` as they come. */
  sorts?: readonly CardSort<T>[]
  /** The request is running. First load: skeleton cards. After that the cards, or the empty
   *  message, stay, and dim once the answer takes longer than 150ms. */
  loading?: boolean
  /** A quiet refresh runs that nobody asked for (`polling` of usePoll, useLive): `aria-busy` only,
   *  nothing dims. */
  polling?: boolean
  /** The loaded card's height (`h-34`). */
  skeletonClassName?: string
  /** Cards per page (default 12). */
  pageSize?: number
  pageSizeOptions?: readonly number[]
  /** Remembers the reader's cards per page under this key. */
  pageSizeKey?: string
  /** Sort and page in the URL, as on `DataTable`. A string is a key prefix. */
  urlState?: boolean | string
  /** The count when everything fits on one page, "8 groups": "group", or
   *  `{ one: "policy", other: "policies" }`. */
  noun?: Noun
  /** Keep the pager and cards per page on one page too (default: with `filters`),
   *  as on `DataTable`. `false`: they come with the second page. */
  steady?: boolean
  cols?: React.ComponentProps<typeof CardGrid>["cols"]
  min?: React.ComponentProps<typeof CardGrid>["min"]
  className?: string
}

type View = {
  sort: string
  page: number
  set: (next: { sort?: string; page?: number }) => void
}

/**
 * Entry cards: a table drawn as cards, for things that read better side by
 * side. It has what `DataTable` has: `filters` above, the count, the pager and
 * cards per page below, sort and page in the URL, and the same foot on one
 * page. The cards stand 8px apart, as they do under the filters. Arrow keys
 * move between cards. Cards that are a fixed set of panels are a `CardGrid`.
 *
 *   <CardList label="Alert groups" rows={filtered} getRowId={(g) => g.id}
 *     renderCard={(g) => <LinkCard ... />} filters={<FilterBar ... />}
 *     filterKey={`${q}|${status}`} empty={<NoMatches what="groups" />} urlState />
 */
export function CardList<T>(props: CardListProps<T>) {
  return props.urlState ? (
    <CardListInUrl {...props} />
  ) : (
    <CardListInState {...props} />
  )
}

function CardListInState<T>(props: CardListProps<T>) {
  const [at, setAt] = useState({ sort: "none", page: 1 })
  const set = useCallback<View["set"]>(
    (next) => setAt((prev) => ({ ...prev, ...next })),
    []
  )
  return <CardListView {...props} view={{ ...at, set }} />
}

function CardListInUrl<T>(props: CardListProps<T>) {
  const { urlState, sorts } = props
  const [params, setParams] = useSearchState(
    { sort: "none", page: "1" },
    {
      prefix: typeof urlState === "string" ? urlState : undefined,
      sortFields: useMemo(() => (sorts ?? []).map(({ id }) => id), [sorts]),
    }
  )
  const set = useCallback<View["set"]>(
    ({ sort, page }) =>
      setParams({
        ...(sort === undefined ? null : { sort }),
        ...(page === undefined ? null : { page: String(page) }),
      }),
    [setParams]
  )
  const page = Math.max(1, Number.parseInt(params.page, 10) || 1)
  return <CardListView {...props} view={{ sort: params.sort, page, set }} />
}

function CardListView<T>({
  view,
  label,
  rows,
  getRowId,
  renderCard,
  empty,
  filters,
  filterKey = "",
  sorts,
  loading = false,
  polling = false,
  skeletonClassName = "h-34",
  pageSize = CARD_PAGE_SIZES[0],
  pageSizeOptions = CARD_PAGE_SIZES,
  pageSizeKey,
  noun = "item",
  steady = Boolean(filters),
  cols,
  min,
  className,
}: CardListProps<T> & { view: View }) {
  const [size, setSize] = useRowsPerPage({
    pageSize,
    options: pageSizeOptions,
    prefKey: pageSizeKey ?? null,
  })
  const { sort, set } = view

  const sorted = useMemo(() => {
    const by = sorts?.find(({ id }) => id === sort.replace(/^-/, ""))
    return by ? [...rows].sort(comparing(by, sort.startsWith("-"))) : rows
  }, [rows, sorts, sort])

  // A new filter or page size starts from page 1. This render already shows
  // page 1; the stored page follows before paint, as in DataTable.
  const resetKey = `${filterKey}|${size}`
  const [resetSeen, setResetSeen] = useState(resetKey)
  const restarted = resetSeen !== resetKey
  const total = sorted.length
  const totalPages = Math.max(1, Math.ceil(total / size))
  const page = restarted ? 1 : Math.min(view.page, totalPages)
  const stale = !loading && page !== view.page
  useIsomorphicLayoutEffect(() => {
    if (restarted) setResetSeen(resetKey)
    if (stale) set({ page })
  }, [restarted, resetKey, stale, page, set])

  // From every row, not this page's: paging moves no fact.
  const { now } = useAshy()
  const facts = useMemo(
    () => factWidths(rows.slice(0, 200).map(renderCard), now),
    // A new `renderCard` every render draws the same facts from the same rows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, now]
  )

  const shown = sorted.slice((page - 1) * size, page * size)
  // As in TableCore: the message stays until the next answer, a skeleton is
  // for the first load, and only what an answer will replace is dimmed.
  const asked = loading && total === 0
  const message = useKept<React.ReactNode>(
    total > 0 || asked ? null : (empty ?? ""),
    asked
  )
  const firstLoad = asked && message === null
  const skeleton = usePendingPhase(firstLoad, {
    delayMs: 150,
    minVisibleMs: 400,
    fadeOutMs: 0,
  }).show
  const waiting = skeleton || firstLoad
  const refreshing = loading && !waiting
  const slow = usePendingPhase(refreshing, {
    delayMs: 150,
    minVisibleMs: 0,
  }).show
  const dim = refreshing && slow && DIMMED

  const paged = steady || totalPages > 1
  const sortOptions = useMemo(
    () =>
      defaultSortOptions(
        (sorts ?? []).map(({ id, label, first, value }) => ({
          id,
          label,
          header: label,
          sortable: true,
          sortFirst: first,
          numeric:
            rows.length > 0 && typeof value(rows[0]) === "number"
              ? true
              : undefined,
          cell: () => null,
        })),
        { includeDefault: true }
      ),
    [sorts, rows]
  )

  const ordered = useKept(
    hasOrder({ total, loading: waiting, filters }),
    refreshing
  )

  return (
    <div
      data-slot="card-list"
      className={cn("grid min-w-0 grid-cols-1 gap-2", className)}
    >
      <TableStrip
        filters={filters}
        view={
          sortOptions.length && ordered ? (
            <SortSelect
              options={sortOptions}
              value={sort}
              onChange={(next) => set({ sort: next, page: 1 })}
            />
          ) : null
        }
        viewAlways
      />
      {waiting ? (
        <CardGrid cols={cols} min={min} density="entries">
          {Array.from({ length: Math.min(size, 6) }, (_, i) => (
            <SkeletonCard key={i} className={skeletonClassName} />
          ))}
        </CardGrid>
      ) : total === 0 ? (
        <div
          aria-busy={refreshing || polling || undefined}
          className={cn("min-w-0", dim)}
        >
          {message}
        </div>
      ) : (
        <div
          role="list"
          aria-label={label}
          aria-busy={loading || polling || undefined}
          style={facts}
          className={cn("min-w-0", dim)}
          // Left and right are the cards' own keys here: at the last card they
          // stop, and do not turn the page under the focus.
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowRight")
              event.preventDefault()
          }}
        >
          <CardGrid cols={cols} min={min} density="entries">
            {shown.map((row) => (
              <div key={getRowId(row)} role="listitem" className="grid">
                {renderCard(row)}
              </div>
            ))}
          </CardGrid>
        </div>
      )}
      {waiting ? (
        <div aria-hidden="true" className="min-h-8 pointer-coarse:min-h-10" />
      ) : total === 0 && !steady ? null : (
        <TableFooter
          summary={
            paged ? null : (
              <>
                <span className="font-medium text-foreground">
                  {num(total)}
                </span>{" "}
                {nounFor(total, noun)}
              </>
            )
          }
          pager={
            <Pager
              total={total}
              offset={(page - 1) * size}
              count={shown.length}
              page={page}
              pageSize={size}
              totalPages={totalPages}
              hasPrev={page > 1}
              hasNext={page < totalPages}
              onPrev={() => set({ page: page - 1 })}
              onNext={() => set({ page: page + 1 })}
              onPageChange={(next) => set({ page: next })}
              steady={steady}
              loading={loading}
            />
          }
          rowsPerPage={
            steady || total > Math.min(size, ...pageSizeOptions) ? (
              <PageSizeSelect
                label="Cards per page"
                value={size}
                onChange={setSize}
                options={pageSizeOptions}
              />
            ) : null
          }
        />
      )}
      {/* What a search leaves, while there is no pager to say it. */}
      <span className="sr-only" aria-live="polite">
        {filters && !paged && !waiting && !loading
          ? `${num(total)} ${nounFor(total, noun)}`
          : ""}
      </span>
    </div>
  )
}

/** Words as a reader sorts them ("Item 2" before "Item 10"); what is missing comes last. */
function comparing<T>({ value }: CardSort<T>, down: boolean) {
  return (a: T, b: T) => {
    const x = value(a) ?? null
    const y = value(b) ?? null
    if (x === null || y === null) return Number(x === null) - Number(y === null)
    const order =
      typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), "en", { numeric: true })
    return down ? -order : order
  }
}
