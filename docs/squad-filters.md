# Squad list filters

The **Plantel** tab lets the user search, filter and sort the active players.

## What can be filtered

| Control | Matches |
|---|---|
| Buscar jugador | Name contains the text; case and accents are ignored (`nunez` finds `Núñez`). |
| Posición | A line (Arqueros, Defensores, Mediocampistas, Delanteros), an exact position, or `Sin posición`. Both the preferred and the secondary position count. |
| Certeza | `Confiable`, `Ajustando`, `Recién llegado` (same thresholds as the card badge) or `Sin dato` when the player has no `ratingSd`. |
| Último partido | Sign of the latest rating offset: `Subieron`, `Bajaron`, `Sin cambio`. |
| Media mínima / máxima | Inclusive bounds on the operational rating. Empty or non-numeric bounds are ignored. |

Sorting: media (default), nombre, posición (preferred position order, then media) or última variación. Ties fall back to name.

All filters combine with AND. When any filter is active the list shows `Mostrando X de Y` and a `Limpiar filtros` button, which resets filters but keeps the chosen sort. The secondary filters live in a collapsible `Más filtros (n)` section that opens automatically while one of them is active.

## How it works

- `src/domain/squadFilter.ts`: pure `filterSquad(players, filters, latestOffsets)`, `defaultSquadFilters` and `isFiltering`. The certainty scale is inferred from the whole active roster, not the filtered subset, so badges and filters agree.
- `src/views/SquadTab.tsx`: holds the filter state in memory and renders the controls. Card subtitles now show the secondary position (`DFC · Defensor central / MC`) so a position match is visible.

## Verification and limits

- Unit tests: `src/domain/squadFilter.test.ts` (every filter and sort), `src/views/SquadTab.test.tsx` (controls render).
- Manually exercised in the demo roster (desktop and mobile).
- Filters are not persisted: they reset when the tab is reloaded.
- Archived players are not listed; the tab only shows active players.
