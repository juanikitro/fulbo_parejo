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

## Recuperación del ciclo de vida del plantel en Railway (T6B)

- El inicio sólo consulta planteles: después de la invitación, recuerda la preferencia si es accesible y, en su ausencia, busca el primer plantel propio o compartido. Un error de lectura ofrece reintentar, no abre el alta. Una cuenta sin planteles confirma un nombre para crear el primero; una cuenta con uno existente no necesita renombrarlo ni pierde su preferencia.
- Desde un plantel propio, el selector permite crear otro o renombrar el actual. Compartir acceso no habilita estas acciones. Los nombres se guardan sin espacios en los extremos, con 2 a 40 caracteres. Se usan la tabla, la restricción de longitud y las políticas RLS existentes del esquema `fulbo_parejo`; renombrar no cambia la propiedad ni los permisos.
- Cambiar de plantel con una convocatoria, equipos o una edición sin guardar abre una confirmación. «Seguir editando» conserva el trabajo. Si se creó otro plantel antes de cancelar el cambio, sigue disponible en el selector; sólo queda sin seleccionar. El cambio confirmado limpia el estado local antes de cargar el siguiente plantel y guarda las preferencias en el mismo orden que las selecciones.
- La creación se envía una vez por confirmación, nunca durante el arranque ni mediante un reintento automático. Antes de confirmar el primer alta se verifica nuevamente que no haya un plantel existente, incluso tras una respuesta anterior ambigua. No se cambia el servidor para bloquear altas simultáneas desde dos dispositivos.

**Verificación:** en el candidato aislado pasaron 58 pruebas, el build de producción y `supabase/tests/roster_lifecycle.sql` en PostgreSQL 17 desechable con Auth simulado y seed de admin sintético. La prueba SQL revierte la transacción y comprueba que sólo el propietario renombra su plantel. En Orca, con Auth y Data API de prueba, se observó el primer guardado sin duplicado al recargar, alta adicional, renombrado, cancelación y confirmación del cambio con convocatoria abierta, y acceso compartido sin alta automática. Se revisaron escritorio y 390 px; Tab conserva el foco dentro del selector y Escape lo devuelve al activador. No se probaron el OAuth real, las políticas desplegadas ni la integración con T4.

### Integración con roles y recordatorio de instalación

Al abrir un plantel, la invitación vigente tiene prioridad sobre el último plantel accesible y luego el fallback; no se inserta un plantel automáticamente. La vista compartida básica conserva el selector cuando hay alternativas, pero no presenta acciones de creación o renombre. Cambiar de plantel descarta el estado previo tras confirmar; en la vista básica se pide confirmación aunque no haya una convocatoria, porque el borrador vive en el componente privado del partido. Sólo un primer guardado explícito confirmado para la cuenta actual activa el recordatorio de instalación; volver, renombrar o alternar planteles no lo activa.
