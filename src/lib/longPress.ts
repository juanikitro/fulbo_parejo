import { useEffect, useRef, type RefObject } from 'react'

export const LONG_PRESS_DELAY = 350
/** Finger/pointer travel (px) allowed while holding before the press counts as a scroll or drag instead. */
export const LONG_PRESS_TOLERANCE = 10

type Options = { onLongPress: (point: { x: number; y: number }) => void; delay?: number; tolerance?: number }

/**
 * Pure long-press detector: feed it pointer samples. `end()` says what the gesture was, so callers can
 * ignore the click that follows a long press.
 */
export function createLongPress({ onLongPress, delay = LONG_PRESS_DELAY, tolerance = LONG_PRESS_TOLERANCE }: Options) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let origin = { x: 0, y: 0 }
  let fired = false
  let cancelled = false
  const clear = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined }
  return {
    get fired() { return fired },
    start(x: number, y: number) {
      clear()
      origin = { x, y }; fired = false; cancelled = false
      timer = setTimeout(() => { timer = undefined; fired = true; onLongPress(origin) }, delay)
    },
    /** Returns true when the movement cancelled a pending press. */
    move(x: number, y: number) {
      if (fired || cancelled || timer === undefined) return false
      if (Math.hypot(x - origin.x, y - origin.y) <= tolerance) return false
      clear(); cancelled = true
      return true
    },
    cancel() { clear(); cancelled = true },
    end(): 'tap' | 'long' | 'cancelled' {
      clear()
      const result = fired ? 'long' : cancelled ? 'cancelled' : 'tap'
      fired = false; cancelled = false
      return result
    },
  }
}

type DelegatedOptions = {
  enabled?: boolean
  /** Maps the element under the pointer to the id of the thing being pressed, or null to ignore it. */
  resolve: (target: Element) => string | null
  onLongPress: (id: string) => void
  /** Secondary menu gesture (desktop right click / touch callout): opens the same preview. */
  onContextMenu?: (id: string) => void
}

/**
 * Pointer binding for `createLongPress` on a container with many pressable children. A long press calls
 * `onLongPress` and swallows the click that follows, so a normal tap keeps its own behaviour.
 */
export function useDelegatedLongPress(containerRef: RefObject<HTMLElement | null>, options: DelegatedOptions) {
  const latest = useRef(options)
  useEffect(() => { latest.current = options })
  const enabled = options.enabled ?? true
  useEffect(() => {
    const container = containerRef.current
    if (!enabled || !container) return
    let pressed: string | null = null
    let pointerId: number | null = null
    let suppressClick = false
    const press = createLongPress({ onLongPress: () => { if (pressed !== null) { suppressClick = true; latest.current.onLongPress(pressed) } } })
    const end = () => {
      press.end(); pressed = null; pointerId = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    const move = (event: PointerEvent) => { if (event.pointerId === pointerId) press.move(event.clientX, event.clientY) }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return
      end()
      if (suppressClick) setTimeout(() => { suppressClick = false }, 100) // a click only follows right away
    }
    const down = (event: PointerEvent) => {
      if (pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0) || !(event.target instanceof Element)) return
      const id = latest.current.resolve(event.target)
      if (id === null) return
      pressed = id; pointerId = event.pointerId; suppressClick = false
      press.start(event.clientX, event.clientY)
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', up)
    }
    const click = (event: MouseEvent) => {
      if (!suppressClick) return
      suppressClick = false
      event.preventDefault(); event.stopPropagation()
    }
    const contextMenu = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const id = latest.current.resolve(event.target)
      if (id === null) return
      event.preventDefault() // no native callout or text-selection menu on a pressable item
      if (!suppressClick) latest.current.onContextMenu?.(id)
    }
    container.addEventListener('pointerdown', down)
    container.addEventListener('click', click, true)
    container.addEventListener('contextmenu', contextMenu)
    return () => {
      container.removeEventListener('pointerdown', down)
      container.removeEventListener('click', click, true)
      container.removeEventListener('contextmenu', contextMenu)
      end()
    }
  }, [containerRef, enabled])
}
