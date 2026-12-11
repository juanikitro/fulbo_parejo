import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import LandingPage from './LandingPage'
import { GuestBanner, GuestImportScreen, GuestQuickStart } from './GuestMode'

const noop = () => {}

describe('guest mode views', () => {
  it('leads the landing with trying without an account and keeps Google for existing accounts', () => {
    const markup = renderToStaticMarkup(<LandingPage onLogin={noop} onTry={noop} themeControl={null} />)
    expect(markup).toContain('Armar mi plantel sin cuenta')
    expect(markup).toContain('Continuar con Google')
    expect(renderToStaticMarkup(<LandingPage onLogin={noop} onTry={noop} guestPlayers={4} themeControl={null} />)).toContain('Seguir con mi plantel de prueba')
  })

  it('keeps the login-only landing when guest mode is not offered (dev demo)', () => {
    expect(renderToStaticMarkup(<LandingPage onLogin={noop} themeControl={null} />)).not.toContain('sin cuenta')
  })

  it('marks the roster as local and unsaved', () => {
    const markup = renderToStaticMarkup(<GuestBanner playerCount={3} onSave={noop} onExit={noop} />)
    expect(markup).toContain('Sin guardar')
    expect(markup).toContain('3 jugadores en este navegador')
    expect(markup).toContain('Guardar en mi cuenta')
  })

  it('offers names or the sample roster to start', () => {
    const markup = renderToStaticMarkup(<GuestQuickStart saving={false} onAddNames={async () => 0} onLoadSample={noop} />)
    expect(markup).toContain('Nombres, uno por línea o separados por coma')
    expect(markup).toContain('Usar un plantel de ejemplo')
  })

  it('explains each import state, including a safe retry after a failure', () => {
    const render = (state: Parameters<typeof GuestImportScreen>[0]['state']) => renderToStaticMarkup(<GuestImportScreen state={state} playerCount={5} onImport={noop} onDiscard={noop} onLater={noop} onRetry={noop} />)
    expect(render({ step: 'ask' })).toContain('Guardar como plantel nuevo')
    const failed = render({ step: 'failed', error: 'Sin conexión' })
    expect(failed).toContain('Sin conexión')
    expect(failed).toContain('Reintentar no duplica nada')
    expect(failed).toContain('Tus 5 jugadores siguen en este navegador')
    expect(render({ step: 'importing' })).toContain('Guardando 5 jugadores')
  })
})
