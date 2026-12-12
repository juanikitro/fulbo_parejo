import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { forecastMatch } from '../domain/ratingExplanation'
import { describeForecast, MatchForecastPanel } from './MatchForecast'

const names = ['Claro', 'Oscuro'] as const

describe('describeForecast', () => {
  it('names the favourite, the margin and what result moves each team', () => {
    // Claro 63.18 vs Oscuro 71.71 -> Oscuro by 1.28 goals.
    expect(describeForecast(forecastMatch([63.18], [71.71]), names)).toEqual({
      expected: 'Oscuro llega como favorito por 1.28 goles (media 71.71 contra 63.18).',
      stakes: 'Para sumar por el resultado, Oscuro tiene que ganar por 2 o más. Si gana por 1, empata o pierde, sus jugadores bajan y los de Claro suben.',
    })
  })

  it('covers a big favourite, a narrow one and even teams', () => {
    expect(describeForecast(forecastMatch([70], [55]), names).stakes)
      .toBe('Para sumar por el resultado, Claro tiene que ganar por 3 o más. Si gana por 2 o menos, empata o pierde, sus jugadores bajan y los de Oscuro suben.')
    expect(describeForecast(forecastMatch([54], [50]), names).stakes)
      .toBe('Para sumar por el resultado, a Claro le alcanza con ganar. Si empata o pierde, sus jugadores bajan y los de Oscuro suben.')
    expect(describeForecast(forecastMatch([50], [50.5]), names)).toEqual({
      expected: 'Los equipos llegan parejos (media 50.00 contra 50.50).',
      stakes: 'El que gane suma por el resultado; un empate casi no mueve las medias.',
    })
  })

  it('warns when even a rout does not beat the prediction', () => {
    expect(describeForecast(forecastMatch([95], [40]), names).stakes)
      .toBe('Claro llega tan favorito que ni goleando suma por el resultado: el modelo cuenta como máximo 6 goles, así que aunque gane, sus jugadores bajan.')
  })
})

describe('MatchForecastPanel', () => {
  it('shows the forecast as a private note for the creator', () => {
    const html = renderToStaticMarkup(<MatchForecastPanel forecast={forecastMatch([63.18], [71.71])} names={names} />)
    expect(html).toContain('Qué se espera')
    expect(html).toContain('Oscuro llega como favorito por 1.28 goles')
    expect(html).toContain('Para sumar por el resultado')
    expect(html).toContain('Los votos de rendimiento reparten puntos aparte, dentro de cada equipo.')
    expect(html).not.toContain('Sólo lo ves vos')
  })
})
