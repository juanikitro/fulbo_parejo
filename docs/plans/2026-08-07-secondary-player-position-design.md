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
