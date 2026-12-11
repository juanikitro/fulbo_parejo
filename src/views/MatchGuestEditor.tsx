import { useId, useState } from 'react'
import { guestNameMaxLength, type MatchGuest } from '../domain/matchGuests'

type MatchGuestEditorProps = {
  guests: readonly MatchGuest[]
  selected: ReadonlySet<string>
  onAdd: (name: string) => void
  onToggle: (id: MatchGuest['id']) => void
  onRemove: (id: MatchGuest['id']) => void
}

export default function MatchGuestEditor({ guests, selected, onAdd, onToggle, onRemove }: MatchGuestEditorProps) {
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const inputId = useId()
  return <section className="match-guests" aria-label="Invitados del partido">
    {!adding ? <button type="button" className="add-match-guest-trigger" onClick={() => setAdding(true)}>Añadir invitado</button> : <>
    <div className="match-guest-editor-heading"><h3 id={`${inputId}-heading`}>Invitados del partido</h3><button type="button" className="cancel-button" onClick={() => setAdding(false)}>Cerrar</button></div>
    <p className="muted">Solo para este partido. No se agregan al plantel ni tienen media.</p>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (!name.trim()) return
      onAdd(name)
      setName('')
    }}>
      <label htmlFor={inputId}>Nombre del invitado</label>
      <div className="match-guest-fields">
        <input id={inputId} autoComplete="off" autoCapitalize="words" enterKeyHint="done" value={name} maxLength={guestNameMaxLength} onChange={(event) => setName(event.target.value)} />
        <button type="submit" disabled={!name.trim()}>Agregar</button>
      </div>
    </form></>}
    {guests.length > 0 && <ul className="match-guest-list">
      {guests.map((guest) => <li key={guest.id}>
        <button type="button" className={selected.has(guest.id) ? 'player-chip selected' : 'player-chip'}
          aria-pressed={selected.has(guest.id)} onClick={() => onToggle(guest.id)}>
          <span aria-hidden="true" style={{ backgroundColor: guest.color }}>{guest.icon}</span>{guest.name}
        </button>
        <button type="button" className="remove-match-guest" aria-label={`Quitar a ${guest.name} de la convocatoria`}
          onClick={() => onRemove(guest.id)}>×</button>
      </li>)}
    </ul>}
  </section>
}
