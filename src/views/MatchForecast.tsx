import { MARGIN_CLAMP, type MatchForecast } from '../domain/ratingExplanation'

type Names = readonly [string, string]

const ifNotEnough = (winToGain: number) =>
  winToGain === 1 ? 'Si empata o pierde' : winToGain === 2 ? 'Si gana por 1, empata o pierde' : `Si gana por ${winToGain - 1} o menos, empata o pierde`

/** The prediction in plain words, plus which result makes each team's players gain or lose. */
export function describeForecast({ strengths, expectedMargin, favourite, winToGain }: MatchForecast, names: Names) {
  if (favourite === null) return {
    expected: `Los equipos llegan parejos (media ${strengths[0].toFixed(2)} contra ${strengths[1].toFixed(2)}).`,
    stakes: 'El que gane suma por el resultado; un empate casi no mueve las medias.',
  }
  const fav = names[favourite - 1]
  const rival = names[favourite === 1 ? 1 : 0]
  const expected = `${fav} llega como favorito por ${Math.abs(expectedMargin).toFixed(2)} goles (media ${strengths[favourite - 1].toFixed(2)} contra ${strengths[favourite === 1 ? 1 : 0].toFixed(2)}).`
  if (Math.abs(expectedMargin) >= MARGIN_CLAMP) return {
    expected,
    stakes: `${fav} llega tan favorito que ni goleando suma por el resultado: el modelo cuenta como máximo ${MARGIN_CLAMP} goles, así que aunque gane, sus jugadores bajan.`,
  }
  const need = winToGain === 1 ? `a ${fav} le alcanza con ganar` : `${fav} tiene que ganar por ${winToGain} o más`
  return { expected, stakes: `Para sumar por el resultado, ${need}. ${ifNotEnough(winToGain)}, sus jugadores bajan y los de ${rival} suben.` }
}

/** Private pre-match reading for whoever arms the match; the shared link never carries ratings. */
export function MatchForecastPanel({ forecast, names }: { forecast: MatchForecast; names: Names }) {
  const { expected, stakes } = describeForecast(forecast, names)
  return <aside className="match-forecast" aria-label="Qué se espera">
    <p className="eyebrow">QUÉ SE ESPERA</p>
    <p><strong>{expected}</strong></p>
    <p>{stakes}</p>
    <p className="muted">Los votos de rendimiento reparten puntos aparte, dentro de cada equipo.</p>
  </aside>
}
