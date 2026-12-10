import { positionLabel } from '../data/catalog'
import { positions, type Position } from '../domain/types'

type PositionPickerProps = {
  label: string
  value: Position | ''
  excluded?: Position
  onChange: (position: Position | '') => void
}

export function PositionPicker({ label, value, excluded, onChange }: PositionPickerProps) {
  return <div className="position-picker" role="group" aria-label={label}>
    <button type="button" className={!value ? 'selected' : ''} aria-pressed={!value} onClick={() => onChange('')}>Sin posición</button>
    {positions.filter((position) => position !== excluded).map((position) => <button type="button"
      className={value === position ? 'selected' : ''} aria-label={`Usar ${position}: ${positionLabel[position]}`}
      aria-pressed={value === position} key={position} onClick={() => onChange(position)}>
      <strong>{position}</strong><span>{positionLabel[position]}</span>
    </button>)}
  </div>
}
