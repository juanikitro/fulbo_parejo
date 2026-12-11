import { useEffect, useRef, type RefObject } from 'react'
import { haptic } from './haptics'
import { createLongPress, LONG_PRESS_DELAY, LONG_PRESS_TOLERANCE } from './longPress'

export type DragItem = { id: string; team: 'teamOne' | 'teamTwo' }
export type DragPhase = 'idle' | 'pressing' | 'lifted'

type Options = {
  /** Which player (if any) is under the pointer; the DOM lookup lives in the React binding. */
  resolveTarget: (x: number, y: number) => DragItem | null
  isLocked: (item: DragItem) => boolean
  onLift: (item: DragItem) => void
  onTarget: (target: DragItem | null) => void
  onDrop: (from: DragItem, to: DragItem) => void
  onCancel: () => void
  delay?: number
  tolerance?: number
}

/**
 * State machine for dragging a player onto one of the other team: press, hold to lift, move over a
 * target, release to drop. Releasing anywhere else, Escape or pointercancel abort without a swap.
 */
export function createDragSwap({ resolveTarget, isLocked, onLift, onTarget, onDrop, onCancel, delay = LONG_PRESS_DELAY, tolerance = LONG_PRESS_TOLERANCE }: Options) {
  let phase: DragPhase = 'idle'
  let item: DragItem | null = null
  let target: DragItem | null = null
  const press = createLongPress({
    delay, tolerance,
    onLongPress: () => { if (!item) return; phase = 'lifted'; onLift(item) },
  })
  const reset = () => { phase = 'idle'; item = null; target = null }
  const pick = (x: number, y: number) => {
    const candidate = resolveTarget(x, y)
    return candidate && item && candidate.team !== item.team && !isLocked(candidate) ? candidate : null
  }
  return {
    get phase() { return phase },
    press(next: DragItem, x: number, y: number) {
      if (phase !== 'idle' || isLocked(next)) return
      item = next; phase = 'pressing'
      press.start(x, y)
    },
    move(x: number, y: number) {
      if (phase === 'pressing') {
        if (press.move(x, y)) { press.end(); reset() }
        return
      }
      if (phase !== 'lifted') return
      const next = pick(x, y)
      if (next?.id !== target?.id) { target = next; onTarget(next) }
    },
    release(x: number, y: number): 'tap' | 'drop' | 'cancel' {
      if (phase === 'lifted' && item) {
        const from = item
        const to = pick(x, y)
        press.end(); reset()
        if (to) { onDrop(from, to); return 'drop' }
        onCancel()
        return 'cancel'
      }
      press.end(); reset()
      return 'tap'
    },
    cancel() {
      const wasLifted = phase === 'lifted'
      press.cancel(); reset()
      if (wasLifted) onCancel()
    },
  }
}

const playerSelector = '.team-player[data-player-id]'
const toItem = (element: Element | null | undefined): DragItem | null => {
  const row = element?.closest<HTMLElement>(playerSelector)
  const team = row?.dataset.team
  return row?.dataset.playerId && (team === 'teamOne' || team === 'teamTwo') ? { id: row.dataset.playerId, team } : null
}

type DragSwapBinding = { enabled: boolean; isLocked: (item: DragItem) => boolean; onSwap: (from: DragItem, to: DragItem) => void }

/**
 * Pointer binding for `createDragSwap` on a container of `.team-player[data-player-id][data-team]` rows.
 * Long-press lifts a row (mouse, touch and pen), dropping it on a row of the other team swaps them.
 * The row follows the pointer through an inline transform; buttons and keyboard remain the accessible path.
 */
export function useDragSwap(containerRef: RefObject<HTMLElement | null>, binding: DragSwapBinding) {
  const latest = useRef(binding)
  useEffect(() => { latest.current = binding })
  const { enabled } = binding
  useEffect(() => {
    const container = containerRef.current
    if (!enabled || !container) return
    let lifted: HTMLElement | null = null
    let highlighted: Element | null = null
    let origin = { x: 0, y: 0 }
    let pointerId: number | null = null
    let wasLifted = false
    const rowOf = (item: DragItem | null) => item ? [...container.querySelectorAll<HTMLElement>(playerSelector)].find((row) => row.dataset.playerId === item.id) ?? null : null
    const clearVisuals = () => {
      if (lifted) { lifted.classList.remove('drag-lifted'); lifted.style.transform = '' }
      highlighted?.classList.remove('drag-target')
      lifted = null; highlighted = null
    }
    const drag = createDragSwap({
      resolveTarget: (x, y) => toItem(document.elementFromPoint(x, y)),
      isLocked: (item) => latest.current.isLocked(item),
      onLift: (item) => {
        lifted = rowOf(item)
        lifted?.classList.add('drag-lifted')
        wasLifted = true
        haptic('tick')
      },
      onTarget: (target) => {
        highlighted?.classList.remove('drag-target')
        highlighted = rowOf(target)
        highlighted?.classList.add('drag-target')
        if (target) haptic('tick')
      },
      onDrop: (from, to) => { clearVisuals(); latest.current.onSwap(from, to) },
      onCancel: clearVisuals,
    })
    const swallowClick = (event: Event) => { event.preventDefault(); event.stopPropagation() }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', abort)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('touchmove', block)
      document.removeEventListener('contextmenu', swallowClick, true)
      pointerId = null
      if (wasLifted) { // the click that follows a drag must not open the player or toggle a swap
        window.addEventListener('click', swallowClick, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallowClick, true), 100)
        wasLifted = false
      }
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      drag.move(event.clientX, event.clientY)
      if (lifted) lifted.style.transform = `translate(${event.clientX - origin.x}px, ${event.clientY - origin.y}px) scale(1.04)`
      if (drag.phase === 'idle') stop()
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      drag.release(event.clientX, event.clientY)
      stop()
    }
    const abort = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      drag.cancel(); stop()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (drag.phase === 'lifted') event.stopPropagation()
      drag.cancel(); stop()
    }
    // Once a row is lifted the page must not scroll under the finger.
    const block = (event: TouchEvent) => { if (drag.phase === 'lifted' && event.cancelable) event.preventDefault() }
    const down = (event: PointerEvent) => {
      if (pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0)) return
      const item = toItem(event.target instanceof Element ? event.target : null)
      if (!item) return
      drag.press(item, event.clientX, event.clientY)
      if (drag.phase !== 'pressing') return
      pointerId = event.pointerId
      origin = { x: event.clientX, y: event.clientY }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', abort)
      window.addEventListener('keydown', key, true)
      window.addEventListener('touchmove', block, { passive: false })
      document.addEventListener('contextmenu', swallowClick, true)
    }
    container.addEventListener('pointerdown', down)
    return () => {
      container.removeEventListener('pointerdown', down)
      drag.cancel(); stop(); clearVisuals()
    }
  }, [containerRef, enabled])
}
