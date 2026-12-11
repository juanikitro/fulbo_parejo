# Posicion secundaria del jugador

## Objetivo

Permitir una posicion secundaria opcional para mejorar el armado de equipos sin
alterar la posicion existente: `preferred_position` pasa a representarse en la
interfaz como posicion primaria.

## Modelo de datos

Se agrega `secondary_position` nullable a `public.players`. Usa los mismos diez
codigos de posicion que la primaria. Si existe, requiere una primaria y no puede
repetirla. Los jugadores existentes conservan su posicion actual como primaria y
quedan sin secundaria.

## Interfaz

El editor muestra primero el selector de posicion primaria y, debajo, el de
posicion secundaria opcional. Al elegir la primaria, esa opcion no se ofrece en
el selector secundario. La ficha de jugador muestra ambas cuando corresponda;
la cancha continua mostrando la primaria.

## Armado y cambios sugeridos

El balance conserva la media como criterio principal. Las posiciones primarias
tienen prioridad en la penalizacion posicional y al asignar arqueros. Una
posicion secundaria aporta cobertura con menor peso y solo se usa como arquero
de respaldo si no hay dos arqueros primarios. Los cambios compatibles primero
prefieren la coincidencia primaria y luego una coincidencia con secundaria.

## Recuperación en Railway

El cliente vuelve a leer y escribir la columna existente
`fulbo_parejo.players.secondary_position`. La migración de posición crea la
columna en `public` y la migración de aislamiento mueve la tabla a
`fulbo_parejo`; no se agrega otra migración. El editor limpia la secundaria
cuando se elimina la primaria o se elige esa misma posición como primaria.

El matcher cuenta la cobertura secundaria de campo con peso 0,5 y conserva
los arqueros extra en la convocatoria. Prefiere dos arqueros primarios
separados; si falta uno, puede usar un suplente. Las API actuales siguen
vigentes. `createParticipantProposal` también acepta identidades de plantel
o invitados temporales y devuelve únicamente sus IDs discriminados, incluido
el posible no asignado. Un invitado entra con un peso privado neutro 6
(reemplazable por el llamador), sin posición, fila de plantel ni química.

El selector de íconos conserva el catálogo previo, recupera los íconos retirados
y añade una selección amplia de motivos deportivos y de personalidad, incluido 🦶.

## Validación

- PostgreSQL 17 local: migraciones del repositorio con bootstrap de Auth
  simulado; alta y limpieza permitidas, y rechazo de código inválido, duplicado
  o secundaria sin primaria. Prueba con datos sintéticos y rollback.
- Vitest cubre matcher, persistencia del campo, desempates compatibles e íconos.
- La vista de ambas posiciones en la ficha y el recorrido móvil y escritorio
  se validan en integración. Sin confirmación del esquema de producción.

## Alineación con posición secundaria (2026-12-11)

### Qué cambió

- Cada jugador ocupa **un solo rol** por armado: su posición primaria o, si
  conviene, la secundaria. Antes la secundaria sumaba 0,5 de cobertura además
  de la primaria, lo que contaba al jugador en dos líneas y disimulaba
  desequilibrios como 5 defensores contra 5 delanteros.
- `src/domain/lineup.ts` (`assignLineups`) elige los roles de ambos equipos.
  La penalización posicional combina:
  - diferencia **al cuadrado** por línea entre equipos (0,16 por unidad²), para
    que un cruce muy desparejo pese mucho más que uno de un jugador;
  - diferencia por posición exacta (0,08);
  - forma de cada equipo: distancia al reparto más parejo de sus jugadores de
    campo entre defensa, medio y ataque (0,06 por jugador fuera de lugar);
  - costo de 0,05 por cada jugador movido a su secundaria, para que solo se use
    cuando hace falta.
- La búsqueda es voraz: cambia de rol a un jugador, o a uno por equipo con el
  mismo cambio de línea (arreglos simétricos), mientras baje la penalización.
- **Arquero suplente**: si un equipo no tiene arquero primario, ataja quien
  tenga `PO` como secundaria (el que menos desarma las líneas; ante empate, el
  de menor media). Para el balance no cuenta con su media de campo sino con:
  - la media del arquero primario rival menos un 10% (`STAND_IN_KEEPER_DISCOUNT`
    en `src/domain/lineup.ts`), o
  - la mediana de la convocatoria (mitad de tabla) si el rival no tiene
    arquero primario.
  La media operativa mostrada de cada equipo no cambia; la explicación del
  armado indica el valor usado.
- **Porcentajes en vez de puntos fijos** (2026-12-11): el descuento del
  suplente era 0,5 puntos y la compensación del equipo sin nadie que ataje era
  0,4. Eran valores de la escala de 10 que quedaron sin escalar al pasar a 100,
  donde casi no pesaban. Ahora son relativos: el suplente vale un 10% menos que
  el arquero rival (un arquero de campo suele atajar peor) y el equipo sin
  arquero pierde el 8% de la mediana de la convocatoria
  (`GOALKEEPER_COMPENSATION` en `src/domain/matchmaking.ts`). Con medias de
  mitad de tabla equivalen a unos 5 y 4 puntos, y se adaptan solos a cualquier
  escala. La regla de orden de medias sigue comparando medias operativas.
- **Orden de medias por arquero** (2026-12-11): cada equipo tiene un nivel de
  arquero: principal, sólo secundario o ninguno. Si los niveles difieren, el
  equipo con peor nivel debe terminar con media estrictamente mayor (sin
  arquero > arquero secundario > arquero principal). Si ambos tienen arquero
  principal, el armado empareja las medias lo más posible. La regla pesa 50
  más la diferencia de medias: le gana a cualquier diferencia de fuerza, pero
  no a separar arqueros (100). Si las fijaciones de equipo la hacen imposible,
  queda la propuesta que menos la viola. Ver `goalkeeperOrderPenalty` en
  `src/domain/matchmaking.ts`.
- La cancha y la imagen compartida ubican a cada jugador en su rol asignado.
  Un jugador en su secundaria aparece con borde punteado y la posición entre
  paréntesis. La explicación lista "Líneas en cancha" y las secundarias usadas.

### Verificación

- Vitest: 170 pruebas en verde, incluidas las nuevas de `lineup.test.ts`,
  `matchmaking.test.ts` y `matchmakingExplanation.test.ts`. `tsc -b` sin errores.
- Rendimiento (convocatoria realista con 2 arqueros y mitad con secundaria,
  con evidencia de optimización): 11 jugadores 30 ms, 15 jugadores 76 ms,
  23 jugadores 428 ms (antes 10/22/206 ms). Peor caso sintético (todos con
  secundaria, sin arqueros primarios, 23 jugadores): ~1,2 s. Una caché por
  composición de equipos evita recalcular alineaciones durante la búsqueda.

### Limitaciones

- La búsqueda de roles es voraz; no garantiza el óptimo global.
- La vista compartida pública (`projectDraftShare`) no incluye la secundaria,
  así que allí la cancha muestra la posición primaria.
- El recorrido en navegador no se verificó: la app local requiere login con
  Google y no hay credenciales de prueba.
