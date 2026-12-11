import { useEffect, useRef, type RefObject } from 'react'

/** Distance (px) of the first movement that decides the gesture direction. */
export const LOCK_SLOP = 8
/** A partial swipe past this distance snaps the row open and shows its action buttons. */
export const OPEN_DISTANCE = 72
/** Width (px) of the revealed action panel. */
export const ACTION_WIDTH = 88
/** A swipe past this share of the row width triggers the action directly. */
export const FULL_SWIPE_RATIO = 0.6

export type RowSide = 'start' | 'end'
export type RowSwipeLock = 'pending' | 'horizontal' | 'vertical'
export type RowSwipeDecision = 'trigger-start' | 'trigger-end' | 'open-start' | 'open-end' | 'close' | 'keep'

type RowSwipeOptions = {
  width: number
  /** Swiping right reveals the "start" action (edit). */
  canStart: boolean
  /** Swiping left reveals the "end" action (destructive). */
  canEnd: boolean
  /** Side the row is currently open on, if any. */
  open?: RowSide | null
}

/**
 * Pure swipe model: feed it pointer samples, read the row offset (negative = left) and the final decision.
 * The first movement locks the direction; a vertical lock leaves the gesture to the page scroll.
 */
export function createRowSwipe({ width, canStart, canEnd, open = null }: RowSwipeOptions) {
  const base = open === 'end' ? -ACTION_WIDTH : open === 'start' ? ACTION_WIDTH : 0
  const min = canEnd ? -width : Math.min(0, base)
  const max = canStart ? width : Math.max(0, base)
  let startX = 0
  let startY = 0
  let lock: RowSwipeLock = 'pending'
  let offset = base
  return {
    start(x: number, y: number) { startX = x; startY = y; lock = 'pending'; offset = base },
    move(x: number, y: number): { lock: RowSwipeLock; offset: number } {
      const dx = x - startX
      const dy = y - startY
      if (lock === 'pending' && Math.max(Math.abs(dx), Math.abs(dy)) >= LOCK_SLOP) lock = Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical'
      if (lock === 'horizontal') offset = Math.min(max, Math.max(min, base + dx))
      return { lock, offset: lock === 'horizontal' ? offset : base }
    },
    end(): RowSwipeDecision {
      if (lock !== 'horizontal') return 'keep'
      const distance = Math.abs(offset)
      if (distance >= width * FULL_SWIPE_RATIO) return offset < 0 ? 'trigger-end' : 'trigger-start'
      if (distance >= OPEN_DISTANCE) return offset < 0 ? 'open-end' : 'open-start'
      return 'close'
    },
  }
}

type SwipeHandle = { close: () => void }
let openRow: SwipeHandle | null = null

type RowSwipeConfig = {
  canStart: boolean
  canEnd: boolean
  onStart: () => void
  onEnd: () => void
}

const reducedMotion = '(prefers-reduced-motion: reduce)'

/**
 * Touch/pen swipe actions for a row. `ref` is the wrapper (`.swipe-row`); its `.swipe-surface` child moves.
 * Only one row stays open at a time; a tap elsewhere or a scroll closes it. Mouse input is ignored.
 */
export function useRowSwipe<T extends HTMLElement>(ref: RefObject<T | null>, config: RowSwipeConfig): { close: () => void } {
  const latest = useRef(config)
  useEffect(() => { latest.current = config })
  const closeRef = useRef<() => void>(() => {})
  useEffect(() => {
    const row = ref.current
    const surface = row?.querySelector<HTMLElement>('.swipe-surface')
    if (!row || !surface) return
    let state: RowSide | null = null
    let tracker: ReturnType<typeof createRowSwipe> | null = null
    let pointerId: number | null = null
    let dragged = false
    const handle: SwipeHandle = { close: () => settle(null) }
    const reduced = () => window.matchMedia?.(reducedMotion).matches ?? false
    function settle(next: RowSide | null) {
      state = next
      row!.dataset.swipe = next ?? 'none'
      row!.removeAttribute('data-dragging')
      surface!.style.transform = next === 'end' ? `translateX(${-ACTION_WIDTH}px)` : next === 'start' ? `translateX(${ACTION_WIDTH}px)` : ''
      if (next) { if (openRow && openRow !== handle) openRow.close(); openRow = handle } else if (openRow === handle) openRow = null
    }
    closeRef.current = () => settle(null)
    row.dataset.swipe = 'none'
    const down = (event: PointerEvent) => {
      if (pointerId !== null || event.pointerType === 'mouse' || !(event.target instanceof Element)) return
      if (!surface.contains(event.target)) return
      pointerId = event.pointerId
      dragged = false
      tracker = createRowSwipe({ width: row.offsetWidth, canStart: latest.current.canStart, canEnd: latest.current.canEnd, open: state })
      tracker.start(event.clientX, event.clientY)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId || !tracker) return
      const { lock, offset } = tracker.move(event.clientX, event.clientY)
      if (lock !== 'horizontal') return
      dragged = true
      if (openRow && openRow !== handle) openRow.close()
      row.dataset.swipe = offset < 0 ? 'end' : offset > 0 ? 'start' : 'none'
      row.setAttribute('data-dragging', '')
      surface.style.transform = `translateX(${offset}px)`
    }
    const finish = (event: PointerEvent, cancelled: boolean) => {
      if (event.pointerId !== pointerId || !tracker) return
      const decision = cancelled ? 'close' : tracker.end()
      pointerId = null
      tracker = null
      if (decision === 'keep') { settle(state); return }
      if (decision === 'open-end') settle('end')
      else if (decision === 'open-start') settle('start')
      else {
        settle(null)
        if (decision === 'trigger-end') latest.current.onEnd()
        else if (decision === 'trigger-start') latest.current.onStart()
      }
    }
    const up = (event: PointerEvent) => finish(event, false)
    const cancel = (event: PointerEvent) => finish(event, true)
    // a swipe must not also click what is under the finger; a tap on an open row only closes it
    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !surface.contains(event.target)) return
      if (dragged || state) { event.preventDefault(); event.stopPropagation(); dragged = false; if (state) settle(null) }
    }
    const outside = (event: PointerEvent) => { if (state && event.target instanceof Node && !row.contains(event.target)) settle(null) }
    const scroll = () => { if (state) settle(null) }
    row.addEventListener('pointerdown', down)
    row.addEventListener('pointermove', move)
    row.addEventListener('pointerup', up)
    row.addEventListener('pointercancel', cancel)
    row.addEventListener('click', click, true)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', scroll, { passive: true })
    if (reduced()) surface.style.transition = 'none'
    return () => {
      row.removeEventListener('pointerdown', down)
      row.removeEventListener('pointermove', move)
      row.removeEventListener('pointerup', up)
      row.removeEventListener('pointercancel', cancel)
      row.removeEventListener('click', click, true)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', scroll)
      if (openRow === handle) openRow = null
      closeRef.current = () => {}
    }
  }, [ref])
  return { close: () => closeRef.current() }
}
