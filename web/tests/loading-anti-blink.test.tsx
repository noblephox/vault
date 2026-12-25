import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ActionButton } from "@/components/kit/action-button"
import { LoadingGate } from "@/components/kit/loading-gate"
import { PageFrame } from "@/components/kit/page-frame"
import { PageSkeleton } from "@/components/kit/states"
import { usePendingPhase } from "@/hooks/use-pending-phase"
import { withMinDuration } from "@/lib/min-duration"

function PhaseProbe({
  active,
  delayMs = 150,
  minVisibleMs = 350,
  fadeOutMs = 150,
}: {
  active: boolean
  delayMs?: number
  minVisibleMs?: number
  fadeOutMs?: number
}) {
  const state = usePendingPhase(active, { delayMs, minVisibleMs, fadeOutMs })
  return (
    <div
      data-testid="probe"
      data-phase={state.phase}
      data-show={String(state.show)}
      data-exiting={String(state.exiting)}
    />
  )
}

describe("3-tier loading & anti-blink state machine", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("withMinDuration holds fast resolves and rejects for at least minMs", async () => {
    let settled = false
    const fast = withMinDuration(() => Promise.resolve("ok"), 350).then((v) => {
      settled = true
      return v
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(settled).toBe(false)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(settled).toBe(true)
    expect(await fast).toBe("ok")

    let rejected = false
    const fail = withMinDuration(
      () => Promise.reject(new Error("boom")),
      350
    ).catch(() => {
      rejected = true
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(rejected).toBe(false)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    await fail
    expect(rejected).toBe(true)
  })

  it("usePendingPhase never reveals when active clears before delayMs", async () => {
    const { rerender } = render(<PhaseProbe active={false} />)
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "idle")

    rerender(<PhaseProbe active={true} />)
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "delayed")
    expect(screen.getByTestId("probe")).toHaveAttribute("data-show", "false")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    rerender(<PhaseProbe active={false} />)
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "idle")
    expect(screen.getByTestId("probe")).toHaveAttribute("data-show", "false")
  })

  it("usePendingPhase enforces minVisibleMs dwell and fadeOutMs exit once shown", async () => {
    const { rerender } = render(
      <PhaseProbe
        active={true}
        delayMs={150}
        minVisibleMs={350}
        fadeOutMs={150}
      />
    )
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "delayed")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "visible")
    expect(screen.getByTestId("probe")).toHaveAttribute("data-show", "true")

    // Response arrives 30ms after skeleton appeared (the 180ms blink trap)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30)
    })
    rerender(
      <PhaseProbe
        active={false}
        delayMs={150}
        minVisibleMs={350}
        fadeOutMs={150}
      />
    )
    // Must stay visible during dwell
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "visible")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(250)
    })
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "visible")

    // After full 350ms visible dwell -> transitions into exiting
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "exiting")
    expect(screen.getByTestId("probe")).toHaveAttribute("data-exiting", "true")

    // After 150ms cross-fade + 24ms paint cushion -> idle
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180)
    })
    expect(screen.getByTestId("probe")).toHaveAttribute("data-phase", "idle")
    expect(screen.getByTestId("probe")).toHaveAttribute("data-show", "false")
  })

  it("ActionButton guards double-clicks and holds minBusyMs on fast actions", async () => {
    const onAction = vi.fn().mockResolvedValue(undefined)
    render(
      <ActionButton minBusyMs={350} onAction={onAction}>
        Re-evaluate
      </ActionButton>
    )

    const button = screen.getByRole("button")
    fireEvent.click(button)
    fireEvent.click(button)

    expect(onAction).toHaveBeenCalledTimes(1)
    expect(button).toHaveAttribute("aria-busy", "true")
    expect(button).toHaveAttribute("aria-disabled", "true")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(button).toHaveAttribute("aria-busy", "true")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(200)
    })
    expect(button).not.toHaveAttribute("aria-busy")
  })

  it("ActionButton keeps its label while busy: the spinner takes the icon's slot", async () => {
    const onAction = vi.fn(() => new Promise<void>(() => {}))
    render(
      <ActionButton icon={<svg data-testid="icon" />} onAction={onAction}>
        Pause
      </ActionButton>
    )
    const button = screen.getByRole("button")
    fireEvent.click(button)
    expect(button).toHaveAttribute("aria-busy", "true")
    // Same name busy or not; the spinner lives inside the icon slot.
    expect(button).toHaveAccessibleName("Pause")
    expect(button.textContent).toBe("Pause")
    const slot = button.querySelector('[data-icon="inline-start"]')
    expect(slot?.querySelector('[data-slot="spinner"]')).not.toBeNull()
    expect(slot?.querySelector('[data-testid="icon"]')).not.toBeNull()
    expect(button.querySelectorAll('[data-slot="spinner"]')).toHaveLength(1)
  })

  it("LoadingGate suppresses fallback on fast loads and cross-fades slow loads", async () => {
    const { rerender } = render(
      <LoadingGate
        loading={true}
        delayMs={150}
        minVisibleMs={350}
        fadeOutMs={150}
        fallback={<div data-testid="skel">Loading...</div>}
      >
        <div data-testid="content">Loaded</div>
      </LoadingGate>
    )

    expect(screen.queryByTestId("skel")).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(screen.getByTestId("skel")).toBeInTheDocument()

    rerender(
      <LoadingGate
        loading={false}
        delayMs={150}
        minVisibleMs={350}
        fadeOutMs={150}
        fallback={<div data-testid="skel">Loading...</div>}
      >
        <div data-testid="content">Loaded</div>
      </LoadingGate>
    )

    // Still holding skeleton during minVisibleMs
    expect(screen.getByTestId("skel")).toBeInTheDocument()
    expect(screen.queryByTestId("content")).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(360)
    })
    // Both mounted during 150ms cross-fade
    expect(screen.getByTestId("content")).toBeInTheDocument()
    expect(screen.getByTestId("skel")).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(180)
    })
    expect(screen.getByTestId("content")).toBeInTheDocument()
    expect(screen.queryByTestId("skel")).toBeNull()
  })

  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  const delayOf = (el: Element | null) =>
    (el as HTMLElement).style.getPropertyValue("--skeleton-delay")

  it("a skeleton that takes another's place goes on where that one was", async () => {
    const { container, rerender } = render(
      <PageFrame>
        <PageSkeleton key="group" />
      </PageFrame>
    )
    await wait(400)
    rerender(
      <PageFrame>
        <PageSkeleton key="page" />
      </PageFrame>
    )
    const skeleton = container.querySelector("[data-slot=page-skeleton]")
    // Shown since 150ms, so it neither waits nor fades in again.
    expect(delayOf(skeleton)).toBe("-250ms")
    expect(container.querySelector("[data-slot=page-ghost] > *")).toBeNull()

    await wait(100)
    rerender(<PageFrame>The page</PageFrame>)
    // Its copy counts from the same moment: 350 of the 500ms are over.
    const ghost = container.querySelector("[data-slot=page-ghost] > *")
    expect(delayOf(ghost)).toBe("-350ms")
    await wait(140)
    expect(container.querySelector("[data-route-phase=holding]")).not.toBeNull()
    await wait(20)
    expect(container.querySelector("[data-route-phase=exiting]")).not.toBeNull()
    await wait(240)
    expect(container.querySelector("[data-slot=page-ghost] > *")).toBeNull()
  })

  it("the skeleton the server sent is held too when React swaps it for the page", async () => {
    const { container, rerender } = render(
      <PageFrame>
        <div key="sent" data-slot="page-skeleton" data-served="true" />
      </PageFrame>
    )
    await wait(200)
    rerender(<PageFrame>The page</PageFrame>)
    await wait(0)
    expect(container.querySelector("[data-route-phase=holding]")).not.toBeNull()
    await wait(560)
    expect(container.querySelector("[data-route-phase]")).toBeNull()
  })
})
