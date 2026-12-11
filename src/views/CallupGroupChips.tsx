import { useLayoutEffect, useRef, useState } from 'react'
import type { CallupEntry } from '../domain/callup'

const chipGap = 8

/**
 * Columns for a callup line: one row when every chip fits the available width, otherwise two
 * balanced rows in reading order. Anything wider than two rows scrolls sideways.
 */
export function callupColumns(chipWidths: number[], available: number, gap = chipGap) {
  const count = chipWidths.length
  if (count < 2) return Math.max(count, 1)
  const singleRow = chipWidths.reduce((total, width) => total + width, 0) + gap * (count - 1)
  return singleRow <= available ? count : Math.ceil(count / 2)
}

type Props = { entries: CallupEntry[]; selected: ReadonlySet<string>; onToggle: (playerId: string) => void }

export function CallupGroupChips({ entries, selected, onToggle }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const chipsRef = useRef<HTMLDivElement>(null)
  const [columns, setColumns] = useState(entries.length)
  const [edges, setEdges] = useState({ start: false, end: false })

  const updateEdges = () => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const start = scroller.scrollLeft > 4
    const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 4
    setEdges((current) => current.start === start && current.end === end ? current : { start, end })
  }

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const chips = chipsRef.current
    if (!scroller || !chips) return
    const measure = () => {
      const available = scroller.clientWidth - parseFloat(getComputedStyle(scroller).paddingLeft) * 2
      setColumns(callupColumns([...chips.children].map((chip) => (chip as HTMLElement).offsetWidth), available))
      requestAnimationFrame(updateEdges)
    }
    measure()
    void document.fonts?.ready.then(measure)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [entries])

  const scrollerClass = ['callup-group-scroller', edges.start && 'more-before', edges.end && 'more-after'].filter(Boolean).join(' ')
  return <div className={scrollerClass} ref={scrollerRef} onScroll={updateEdges}>
    <div className="callup-group-chips" ref={chipsRef} style={{ gridTemplateColumns: `repeat(${columns}, max-content)` }}>
      {entries.map(({ player, secondary }) => <button type="button"
        className={['player-chip', selected.has(player.id) && 'selected', secondary && 'secondary-role'].filter(Boolean).join(' ')}
        aria-pressed={selected.has(player.id)} key={secondary ? `${player.id}:secondary` : player.id} onClick={() => onToggle(player.id)}
        onFocus={(event) => event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })}
        title={secondary ? 'Portero como posición secundaria' : undefined}>
        <span style={{ backgroundColor: player.color }}>{player.icon}</span>{player.name}
        {secondary && <small className="player-chip-tag" aria-hidden="true">2ª</small>}
        {secondary && <em className="sr-only"> (portero secundario)</em>}
      </button>)}
    </div>
  </div>
}
