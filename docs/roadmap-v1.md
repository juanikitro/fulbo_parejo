# Qué falta para cerrar Fulbo Parejo v1

Fulbo Parejo ya resuelve bien el trabajo del **organizador**: plantel, convocatoria, armado equilibrado, cancha, resumen para WhatsApp, resultado y valoraciones que aprenden. Para cerrarlo como producto falta el resto del ciclo de un partido semanal: **cuándo se juega, quién viene y qué gana el jugador por usar la app**. Este documento ordena esas brechas y las deudas operativas detectadas el 11 de diciembre de 2026. Capitalización y marketing quedan fuera de alcance.

## Resumen

| Prioridad | Brecha | Tipo |
|---|---|---|
| 1 | Partido programado (fecha, hora, cancha, recurrencia) | Producto |
| 2 | Confirmación de asistencia por cada jugador | Producto |
| 3 | Vincular Cuenta con Jugador | Producto |
| 4 | Recordatorios y notificaciones | Producto |
| 5 | Alta rápida de plantel y primer uso | Producto |
| — | Backup, arranque en frío, alertas, legal, observabilidad | Operación |

## Producto

### Evidencia

Búsquedas en `src/` y `supabase/migrations/` (11 de diciembre de 2026):

- No hay fecha/hora/cancha programadas: `scheduled_at`, `starts_at`, `venue` solo aparecen en `LandingPage.tsx`.
- No hay asistencia autogestionada: sin coincidencias para RSVP o asistencia. El Convocado lo marca el organizador.
- No hay vínculo Cuenta ↔ Jugador. El rol **Jugador (acceso)** es de solo lectura (`CONTEXT.md`).
- No hay notificaciones. La PWA tiene un service worker (`public/sw.js`), pero no usa push.
- No hay importación masiva de jugadores.

### 1. Partido programado

Hoy un Partido existe recién cuando se arma. Falta poder crear "jueves 21 h, cancha X, 5 vs 5" **antes** de saber quién viene, con recurrencia semanal opcional. Es el ancla de las brechas 2 y 4.

### 2. Confirmación de asistencia

Es el mayor trabajo manual del organizador: juntar el "voy / no voy" en WhatsApp. Propuesta: un link por partido donde cada jugador responde **voy / no voy / quizás**; la convocatoria se precarga con los "voy", con lista de espera y cupo según la modalidad. El organizador mantiene la última palabra.

- Decisión abierta: ¿responder exige login con Google o alcanza un link con token por jugador? El login suma fricción; el token simplifica pero se puede reenviar.

### 3. Vincular Cuenta con Jugador

Sin vínculo, una Cuenta "Jugador" no sabe cuál de los jugadores es. Con vínculo puede tener **mis partidos, mis estadísticas, mi química** y confirmar su propia asistencia. Es lo que convierte al jugador en usuario y no solo en un dato.

- Decisión abierta: ¿qué ve un jugador de su propia valoración? Mostrar números puede generar conflicto en el grupo; ocultarlos le quita interés.

### 4. Recordatorios

Recordatorios para confirmar asistencia, aviso de equipos armados y aviso al organizador para cargar el resultado. Hoy ya existe la señal "partidos sin resultado" en el panel de administración, pero el organizador no recibe ningún aviso.

- Estado: ya existe el backend de push (suscripciones, cola, servicio emisor) con un aviso, "Resultado cargado". Detalle y oportunidades: [push-notifications.md](push-notifications.md).
- Opciones: push de la PWA (gratis, con soporte limitado en iOS) o un texto listo para WhatsApp (sin infraestructura). Conviene empezar por WhatsApp, que ya se usa para el resumen.

### 5. Alta rápida y primer uso

Crear un plantel nuevo exige cargar a los jugadores uno por uno. Propuesta: pegar la lista del grupo de WhatsApp (un nombre por línea) y usar la evaluación por comparación (`ratingAssessment`) como paso guiado del primer uso.

### Fuera del núcleo (evaluar después)

- División del costo de la cancha y quién pagó.
- Votación de figura del partido como señal adicional de rendimiento.

## Operación

Detalle y procedimientos en el [runbook de estabilidad de Railway](railway-stability.md). Estado al 10 de diciembre de 2026, sin verificar en vivo después de esa fecha.

| Tema | Situación | Qué cierra el punto |
|---|---|---|
| Backup | `pg_dump` falló el 3, 4 y del 8 al 10 de dic.; 0 snapshots; nunca se probó una restauración | 3 crons seguidos con `ENCRYPTED_BACKUP_ROUNDTRIP_OK` y una restauración en un entorno desechable |
| Arranque en frío | 502/503 en auth y datos porque los servicios duermen | `postgres`, `auth`, `rest` y `api` siempre activos; medir 5xx durante 7 días |
| Migraciones | El gate está implementado pero no activado | Los 4 pasos de activación del runbook |
| Alertas | No hay alertas por 5xx, ruta pública caída ni backup viejo | Alertas configuradas y probadas |
| Observabilidad | No hay registro de errores del cliente (sin Sentry ni similar) | Errores del frontend visibles, sin datos personales |
| Legal | No hay política de privacidad ni términos; tampoco eliminación de cuenta | Páginas publicadas y un flujo para borrar la cuenta y sus datos (Ley 25.326; requisito de la pantalla de consentimiento de Google OAuth) |
| Calidad | Hay tests unitarios y CI (tests + build); no hay E2E | Un E2E del recorrido login → plantel → armado → resultado |

### Para verificar

- `docs/plans/2026-07-31-fulbo-matchmaking-design.md:69` menciona como pendiente la "fase B" de privacidad (catálogo sin medias y armado privado). Existe `match_proposal_private`, así que probablemente esté hecha; falta confirmarlo.

## Criterio de "v1 cerrada"

- [ ] Un organizador programa el partido semanal y comparte un link.
- [ ] Cada jugador confirma asistencia desde ese link y la convocatoria se precarga.
- [ ] Un jugador con cuenta ve sus partidos y estadísticas.
- [ ] El organizador recibe un recordatorio para cargar el resultado.
- [ ] El backup es verificado y restaurable, y hay alertas activas.
- [ ] Hay política de privacidad, términos y eliminación de cuenta.
