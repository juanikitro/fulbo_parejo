import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ResultEditor } from './App'

vi.mock('./lib/supabase', () => ({ supabase: null }))

const noop = () => {}
const render = (participants: Parameters<typeof ResultEditor>[0]['participants']) => renderToStaticMarkup(<ResultEditor result="teamOne" goalDifference="" saving={false}
  participants={participants} performanceRatings={new Map([['ana', 0]])} goalDrafts={new Map()}
  onClose={noop} onGoalDifferenceChange={noop} onPerformanceChange={noop} onPlayerGoalsChange={noop} onSave={noop} />)

it('renders guests with a goals field only, and roster players with performance options', () => {
  const markup = render([
    { kind: 'roster', id: 'ana', name: 'Ana', icon: '⚽', color: '#000' },
    { kind: 'guest', id: 'guest:g1', name: 'Luz', icon: '👤', color: '#d9d4bf' },
  ])
  expect(markup).toContain('Invitado')
  expect(markup).toContain('aria-label="Goles de Luz"')
  expect(markup).not.toContain('Luz: ')
  expect(markup).not.toContain('aria-label="Cómo jugó Luz"')
  expect(markup).toContain('aria-label="Cómo jugó Ana"')
  expect(markup).toContain('aria-label="Goles de Ana"')
})

it('keeps the roster-only editor unchanged (no guest labels)', () => {
  const markup = render([{ id: 'ana', name: 'Ana', icon: '⚽', color: '#000' }])
  expect(markup).not.toContain('Invitado')
  expect(markup).toContain('aria-label="Cómo jugó Ana"')
})
