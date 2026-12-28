"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"

import {
  clampServerPage,
  useServerTableState,
} from "@/hooks/use-server-table-state"
import { describeError, onApiWrite } from "@/lib/api"
import { parsePageParam } from "@/lib/sort-url"

/** What a server-paged endpoint answers with, beside its rows. */
export type ServerTablePage = {
  /** Rows on all pages. */
  total: number
  /** The page it answered with (it may clamp the one asked for). */
  page: number
  pageSize: number
}

type Loaded<T> = {
  data: T
  /** The request for exactly this page; stays when `reload` made it old. */
  from: string
  /** The requests this data answers; none once `reload` made it old. */
  keys: readonly string[]
  /** From an earlier visit: right to show, and asked for again without a sign. */
  remembered?: true
}

const requestKey = (key: string, page: number, pageSize: number) =>
  `${key}|${page}|${pageSize}`

/** An answer also stands for the page it was clamped to, so turning the URL
 *  to that page asks nothing again. */
function loadedAs<T extends ServerTablePage>(
  data: T,
  asked: string,
  key: string,
  pageSize: number
): Loaded<T> {
  const { page } = clampServerPage(data.total, data.page, data.pageSize)
  const from = requestKey(key, page, pageSize)
  return { data, from, keys: page === data.page ? [asked, from] : [asked] }
}

/** The last page there is, when `data` is the answer for one past it: its rows
 *  were deleted, and a backend that does not clamp sends none. */
function lastPageBefore({ total, page, pageSize }: ServerTablePage) {
  const last = clampServerPage(total, page, pageSize).page
  return total > 0 && page > last ? last : null
}

/**
 * The last good answers of all tables, for the way back: Next keeps the payload
 * a list was opened with, and the address says page 2. Only in the browser's
 * memory, the newest last. A write anywhere forgets them all, also what was
 * asked before it and comes after: no deleted row is ever shown again.
 */
const answers = new Map<string, ServerTablePage>()
const ANSWERS_KEPT = 20
let writes = 0
if (typeof window !== "undefined")
  onApiWrite(() => {
    writes++
    answers.clear()
  })

function remember(name: string, data: ServerTablePage) {
  answers.delete(name)
  answers.set(name, data)
  for (const oldest of answers.keys()) {
    if (answers.size <= ANSWERS_KEPT) break
    answers.delete(oldest)
  }
}

/**
 * The loading of a server-paged table (`ListTable`): the server's first page,
 * then one request per change of filters, sort, page or rows per page.
 *
 *   const table = useServerTable({
 *     tableKey: "jobs",
 *     key: `${params.q}|${params.status}|${params.sort}`,
 *     page: params.page,
 *     onPageChange: (page) => setParams({ page: String(page) }),
 *     initial, initialKey, urlPageSize,
 *     load: (paging, signal) => api.jobs({ ...filters, ...paging }, signal),
 *   })
 *   <ListTable rows={table.data.items} loading={table.loading}
 *     pager={<Pager {...table.pager} count={table.data.items.length} />}
 *     rowsPerPage={<PageSizeSelect {...table.rowsPerPage} />} />
 *
 * - The last good rows stay on screen while a request runs or after it failed.
 * - Only the newest request counts: a change aborts the one before it, and an
 *   answer that comes late is dropped, a retry's too.
 * - Going back to the filters the rows are for ends the request and its error;
 *   nothing is asked again.
 * - `error` stays until the next good answer, so its message at the page's foot
 *   does not blink between two filters that both fail.
 * - Every press counts: Next, Previous and the jump go on from the page asked
 *   for, while the range names the rows on screen. After a failure a step
 *   towards the page that failed asks for it again.
 * - A page past the end turns into the last one, in the URL as well. That it
 *   has no rows is never shown: the rows before stay until the last page is there.
 * - Coming back to a list that was turned, sorted or filtered shows its last
 *   answer at once and asks again quietly; only another answer changes the rows.
 */
export function useServerTable<T extends ServerTablePage>({
  key,
  page,
  onPageChange,
  load,
  initial,
  initialKey,
  tableKey,
  urlPageSize,
  prefix,
}: {
  /** The filters and the sort, as one string: a new one is a new request. */
  key: string
  /** The page asked for, as the URL has it. */
  page: number | string
  /** Turns the page (`setParams({ page })`). */
  onPageChange: (page: number) => void
  /** One page from the backend. Pass the signal to `request()`. */
  load: (
    paging: { page: number; pageSize: number },
    signal: AbortSignal
  ) => Promise<T>
  /** The page the Server Component fetched. */
  initial: T
  /** What `initial` was fetched for: `${key}|${page}|${pageSize}`. Default: the first `key`, `page` and page size. */
  initialKey?: string
  /** Where rows per page are remembered, `urlPageSize` and `prefix`: see useServerTableState. */
  tableKey: string | null
  urlPageSize?: number
  prefix?: string
}) {
  const { pageSize, handlePageSizeChange } = useServerTableState({
    tableKey,
    initialPageSize: initial.pageSize,
    urlPageSize,
    prefix,
    onPageChange,
  })
  const askedPage = parsePageParam(page)
  const asked = requestKey(key, askedPage, pageSize)

  const table = `${usePathname()}|${tableKey}|${prefix}`

  const [loaded, setLoaded] = useState<Loaded<T>>(() => {
    if (initialKey === undefined || initialKey === asked)
      return loadedAs(initial, asked, key, pageSize)
    // The server never has one, nor has a new document: there `initial` counts.
    const data = answers.get(`${table}|${asked}`) as T | undefined
    return data
      ? { ...loadedAs(data, asked, key, pageSize), remembered: true }
      : { data: initial, from: initialKey, keys: [initialKey] }
  })
  // `asked`: the request that failed; none while the next one runs.
  const [failure, setFailure] = useState<{
    asked: string | null
    text: string
  } | null>(null)

  const upToDate = loaded.keys.includes(asked)
  if (upToDate && failure) setFailure(null)
  // The server's own page can be past the end too: it counts as not there yet.
  const past = lastPageBefore(loaded.data) !== null
  const loading = (past || !upToDate) && failure?.asked !== asked

  const now = {
    asked,
    key,
    askedPage,
    pageSize,
    load,
    table,
    upToDate,
    remembered: loaded.remembered,
  }
  const latest = useRef(now)
  const turnPage = useRef(onPageChange)
  useEffect(() => {
    latest.current = now
    turnPage.current = onPageChange
  })

  const controller = useRef<AbortController | null>(null)
  const ask = useCallback(async (): Promise<T | null> => {
    controller.current?.abort()
    const { signal } = (controller.current = new AbortController())
    const { asked, key, askedPage, pageSize, load, table } = latest.current
    const before = writes
    setFailure((last) => last && { ...last, asked: null })
    try {
      const data = await load({ page: askedPage, pageSize }, signal)
      if (signal.aborted) return null
      const last = lastPageBefore(data)
      if (last !== null && last < askedPage) {
        // Turning the page asks for it. The rows on screen are from before the
        // deletion, also when they are that page's.
        setLoaded((before) => ({ ...before, keys: [] }))
        turnPage.current(last)
        return data
      }
      const next = loadedAs(data, asked, key, pageSize)
      if (writes === before)
        for (const name of next.keys) remember(`${table}|${name}`, data)
      setLoaded((last) =>
        last.remembered && JSON.stringify(last.data) === JSON.stringify(data)
          ? { ...next, data: last.data }
          : next
      )
      setFailure(null)
      return data
    } catch (error) {
      if (!signal.aborted) setFailure({ asked, text: describeError(error) })
      return null
    }
  }, [])

  useEffect(() => {
    const { upToDate, remembered } = latest.current
    if (!upToDate || remembered) void ask()
    return () => controller.current?.abort()
  }, [asked, ask])

  /** Asks again for the page on screen (Retry, or after a write). Null when it
   *  failed or something newer took over. */
  const reload = useCallback(() => {
    // Rows that were right are old now: coming back to them asks again.
    if (latest.current.upToDate) setLoaded((last) => ({ ...last, keys: [] }))
    return ask()
  }, [ask])

  const { data } = loaded
  const paging = clampServerPage(data.total, data.page, data.pageSize)
  const outOfRange = upToDate && String(page) !== String(paging.page)
  useEffect(() => {
    if (outOfRange) turnPage.current(paging.page)
  }, [outOfRange, paging.page])

  // The arrows count from the page asked for, not from the one on screen.
  const target = clampServerPage(data.total, askedPage, pageSize)
  const failed = failure?.asked === asked
  const sameList = loaded.from === requestKey(key, paging.page, pageSize)
  /** The page asked for failed and lies this way, still unseen. */
  const unseen = (step: 1 | -1) =>
    failed && (sameList ? (target.page - paging.page) * step > 0 : step === 1)
  const turn = (step: 1 | -1) => {
    if (unseen(step)) void reload()
    else
      onPageChange(Math.min(target.totalPages, Math.max(1, target.page + step)))
  }

  return {
    data,
    /** Why the newest request failed, as a sentence; null once one lands. */
    error: failure?.text ?? null,
    /** A request is running, from its first moment to its answer. For `ListTable loading`
     *  and `ErrorState retrying`: each waits 150ms itself before it shows it. */
    loading,
    reload,
    pageSize,
    /** For `<PageSizeSelect>`. */
    rowsPerPage: { value: pageSize, onChange: handlePageSizeChange },
    /** For `<Pager>`; `count` is the rows on this page. `offset` is of the rows
     *  on screen, `page` and the arrows are of the page asked for. */
    pager: {
      ...target,
      offset: paging.offset,
      hasPrev: target.hasPrev || unseen(-1),
      hasNext: target.hasNext || unseen(1),
      total: data.total,
      pageSize: data.pageSize,
      steady: true,
      loading,
      onPrev: () => turn(-1),
      onNext: () => turn(1),
      onPageChange: (to: number) => {
        if (failed && to === target.page) void reload()
        else onPageChange(to)
      },
    },
  }
}
