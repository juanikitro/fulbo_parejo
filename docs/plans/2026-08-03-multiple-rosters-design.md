# Múltiples planteles

## Objetivo

Permitir que una Cuenta alterne rápidamente entre varios Planteles propios y compartidos, sin mezclar Jugadores, Partidos, Historial ni valoraciones.

## Decisiones MVP

- El selector compacto del encabezado abre una hoja inferior con planteles propios, compartidos y la acción para crear uno nuevo.
- Una Cuenta puede crear varios Planteles y colaborar en otros. El último seleccionado se recuerda por Cuenta.
- Sólo la Cuenta dueña puede renombrar e invitar. Los Colaboradores gestionan Jugadores y Partidos.
- Una Cuenta nueva nombra su primer Plantel; los planteles existentes se conservan intactos.
- Si hay convocatoria, equipos o cambios sin guardar, alternar requiere confirmación y descarta sólo el estado local.

## Límites

No se incluyen transferencia de propiedad, bajas de colaboradores, revocación de invitaciones, borrado de planteles, clonación ni borradores persistentes.

## Aislamiento

Cada dato de juego sigue ligado a `roster_id`. Las políticas RLS permiten acceso sólo a la Cuenta dueña o miembro; la preferencia de plantel activo valida esa misma pertenencia.

## Plantel compartido que se pierde al recargar (2026-12-04)

**Síntoma:** un amigo abre el link de invitación y ve el plantel compartido. Al recargar, ve un plantel vacío y no tiene forma de volver al compartido.

**Causas (código desplegado y logs del servicio `api`):**

1. La migración a Railway (`b021b24`) dejó afuera `RosterSwitcher` y el uso de `roster_preferences`. La lista de planteles se cargaba, pero no se mostraba en ningún lugar.
2. Al iniciar sin `?invite=`, `ensureRoster` prioriza el plantel propio. En los logs, cada recarga consulta `rosters` y nunca llega a `roster_access`: la cuenta ya tenía un plantel propio y vacío.
3. El login con Google redirige a `VITE_SITE_URL` y pierde `?invite=`. Un invitado sin sesión entraba, se le creaba un "Mi plantel" vacío y tenía que abrir el link otra vez.

**Cambios:**

- `src/lib/rosterStartup.ts` (`resolveStartupRoster`) define el plantel inicial en este orden: el de la invitación (y lo guarda como activo); después, el último elegido en `roster_preferences` si sigue accesible; si no hay ninguno, `ensureRoster`. Si la invitación falla (por ejemplo, porque venció), se muestra el error y se abre el plantel habitual.
- Antes del login con Google, el token de invitación se guarda en `localStorage` (`fulbo-parejo-pending-invite`) y se borra después de usarlo.
- `RosterSwitcher` vuelve, con una sola función: cambiar de plantel, sin crear ni renombrar. Se muestra cuando la cuenta tiene más de un plantel, guarda la elección en `roster_preferences`, abre con el foco en el plantel actual y se cierra con Escape. Si hay convocatoria o equipos armados, pide confirmación antes de cambiar.
- `roster_preferences` ya existe en producción, con su RLS, así que no hace falta migrar la base.

**Verificación:** tests de `resolveStartupRoster`, del token pendiente y del render del selector. También se probó en el navegador de Orca contra un mock local de auth y PostgREST: recarga con el compartido guardado, cambio a "Mi plantel" que se mantiene después de recargar, token pendiente aceptado una sola vez y limpiado, y vistas desktop y de 390 px.

**Limitaciones:** el diálogo no atrapa el foco: Tab puede salir, igual que en los demás modales. Con la emulación táctil del navegador de Orca no responden los clicks en ningún botón, incluidos los que ya existían, así que la prueba de 390 px se hizo sin input táctil y falta probar en un teléfono real. La cuenta del amigo conserva su "Mi plantel" vacío: no se borra nada.
