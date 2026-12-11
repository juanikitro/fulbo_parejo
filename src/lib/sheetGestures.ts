import { useEffect, useRef, type RefObject } from 'react'
import { useBackLayer } from './backStack'

/** Distance (px) or speed (px/ms) from which a downward drag dismisses the sheet. */
export const DISMISS_DISTANCE = 96
export const DISMISS_VELOCITY = 0.6

/** Pure drag model: feed it pointer samples, read the sheet offset and the final decision. */
export function createSwipeTracker() {
  let startY = 0
  let lastY = 0
  let lastTime = 0
  let velocity = 0
  return {
    start(y: number, time: number) { startY = y; lastY = y; lastTime = time; velocity = 0 },
    /** Returns the sheet offset in px: it follows the finger down and never moves above its rest position. */
    move(y: number, time: number) {
      if (time > lastTime) velocity = (y - lastY) / (time - lastTime)
      lastY = y; lastTime = time
      return Math.max(0, y - startY)
    },
    end(): 'dismiss' | 'snap' {
      const offset = Math.max(0, lastY - startY)
      return offset >= DISMISS_DISTANCE || (velocity >= DISMISS_VELOCITY && offset > 16) ? 'dismiss' : 'snap'
    },
  }
}

const dragZone = '.sheet-grab, .form-heading'
const interactive = 'button, a, input, select, textarea, summary, label'
const sheetLayout = '(max-width: 639px)'
const reducedMotion = '(prefers-reduced-motion: reduce)'

/** Pointer-driven swipe-down-to-dismiss from the grab handle and the header of a bottom sheet (< 640 px). */
export function useSheetSwipe<T extends HTMLElement>(onDismiss: () => void, ref: RefObject<T | null>) {
  const latest = useRef(onDismiss)
  useEffect(() => { latest.current = onDismiss })
  useEffect(() => {
    const sheet = ref.current
    if (!sheet) return
    const tracker = createSwipeTracker()
    let pointerId: number | null = null
    let timer = 0
    const reduced = () => window.matchMedia?.(reducedMotion).matches ?? false
    const settle = (transform: string, animate: boolean) => {
      sheet.style.transition = animate && !reduced() ? 'transform .2s ease-out' : 'none'
      sheet.style.transform = transform
    }
    const down = (event: PointerEvent) => {
      if (pointerId !== null || event.pointerType === 'mouse' || !(event.target instanceof Element)) return
      if (!window.matchMedia?.(sheetLayout).matches) return
      if (!event.target.closest(dragZone) || event.target.closest(interactive)) return
      pointerId = event.pointerId
      tracker.start(event.clientY, event.timeStamp)
      sheet.setPointerCapture?.(event.pointerId)
      sheet.style.animation = 'none' // the entrance animation keeps its final transform and would hide the drag
      sheet.style.transition = 'none'
    }
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      sheet.style.transform = `translateY(${tracker.move(event.clientY, event.timeStamp)}px)`
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      pointerId = null
      tracker.move(event.clientY, event.timeStamp)
      if (event.type === 'pointercancel' || tracker.end() === 'snap') { settle('', true); return }
      settle('translateY(100%)', true)
      timer = window.setTimeout(() => {
        latest.current()
        if (sheet.isConnected) settle('', false) // the owner kept the sheet open
      }, reduced() ? 0 : 200)
    }
    sheet.addEventListener('pointerdown', down)
    sheet.addEventListener('pointermove', move)
    sheet.addEventListener('pointerup', up)
    sheet.addEventListener('pointercancel', up)
    return () => {
      window.clearTimeout(timer)
      sheet.removeEventListener('pointerdown', down)
      sheet.removeEventListener('pointermove', move)
      sheet.removeEventListener('pointerup', up)
      sheet.removeEventListener('pointercancel', up)
    }
  }, [ref])
}

/**
 * Everything a bottom sheet needs to behave natively: the back gesture closes it and a swipe down from
 * its header dismisses it. Attach the returned ref to the sheet element (or pass the ref it already has).
 */
export function useSheet<T extends HTMLElement>(onClose: () => void | false, existing?: RefObject<T | null>) {
  const own = useRef<T | null>(null)
  const ref = existing ?? own
  useBackLayer(onClose)
  useSheetSwipe(() => { onClose() }, ref)
  return ref
}
