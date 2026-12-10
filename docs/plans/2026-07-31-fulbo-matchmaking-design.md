# Fulbo Matchmaking — Diseño aprobado

## Objetivo

Aplicación pública mobile-first para que cada cuenta organice un plantel privado de fútbol, arme dos equipos equilibrados y aprenda de los resultados de los partidos.

## Arquitectura

- SPA React/Vite servida por CDN en Vercel.
- Supabase para PostgreSQL y autenticación con Google.
- Una Cuenta posee un único Plantel privado.
- RLS protege todas las filas por cuenta propietaria.
- El armado se calcula localmente con el Plantel cargado; el backend persiste el armado confirmado, los resultados y los recálculos.
- No hay soporte offline inicial.
- JSON es un formato de exportación versionado, no la persistencia principal.

## Modelo de dominio

- Un Jugador tiene nombre, valoración base obligatoria de 1 a 10, posición preferida opcional, icono y color de un catálogo, estado activo/archivado y Semilla Elo.
- Las posiciones son Arquero, Defensor, Mediocampista y Delantero.
- La valoración aprendida se inicia igual a la base y se muestra con dos decimales.
- La valoración operativa para el armado pondera 40% la base y 60% la aprendida.
- Cambiar la valoración base no borra la aprendida ni cambia la Semilla Elo.
- Un Partido conserva los equipos realmente confirmados, incluso tras intercambios manuales.
- Un Resultado puede tener ganador, empate y diferencia de goles opcional.
- Corregir un resultado reconstruye las valoraciones aprendidas recorriendo el historial desde las Semillas Elo.

## Matchmaking

- Forma dos equipos del mismo tamaño usando los Convocados de una fecha.
- Acepta cualquier cantidad par. Con cantidad impar, deja un Convocado no asignado priorizando el equilibrio de fuerza.
- Si hay dos o más arqueros disponibles, asigna exactamente uno por equipo.
- Si hay un único arquero, el equipo sin arquero recibe una compensación de fuerza.
- Las posiciones de campo aplican una penalización suave contra distribuciones extremas, sin sobreponerse al equilibrio de fuerza.
- El aprendizaje usa Elo simplificado: premia las sorpresas y modula moderadamente el ajuste por diferencia de goles cuando existe.

## Interfaz

- Navegación inferior mobile-first: Plantel, Nuevo partido e Historial.
- Flujo: seleccionar convocados, generar equipos, intercambiar jugadores, confirmar, registrar resultado.
- El armado muestra fuerza/media por equipo, diferencia, arqueros y explicación de posiciones.
- La cancha es una vista exclusivamente frontend: no participa del balance ni se edita.
- Layouts específicos para 5, 6, 8 y 11 jugadores por equipo; formación genérica para otras cantidades pares.
- Estilo: arcade deportivo moderno. Cancha con grilla nítida, fichas de jugador, marcador de estilo arcade y tipografía de datos legible; no pixel art borroso ni estética infantil.
- Iconos y colores de jugador provienen de un catálogo fijo; fotos de perfil quedan fuera de alcance.

## Exportaciones

- Descarga de JSON versionado con Plantel, Jugadores, Partidos, Resultados y valoraciones.
- En mobile, compartir el armado confirmado mediante la hoja nativa con texto `Equipo 1 vs Equipo 2` e imagen de la cancha; descarga/copiar como fallback.
- No habrá importación JSON en la primera versión.

## Convocatoria con invitados temporales

Desde **Nuevo partido**, se puede agregar un invitado por nombre, incluirlo o excluirlo y quitarlo. Su referencia opaca vive en memoria, no en el plantel ni en almacenamiento del navegador. Cambiar la convocatoria invalida el armado y el resultado pendiente; cambiar de sesión o plantel descarta el borrador.

El editor de invitados conserva a la vista los borradores existentes y mantiene cerrado el formulario para agregar otro hasta activar **Añadir invitado**. La convocatoria permite fijar jugadores desde un modo opcional: la opción permanece visible aunque no haya convocados, y las asignaciones incorporan al jugador a la selección y se conservan al generar el armado. Solo el Propietario y el Cuerpo técnico ven estos controles.

En alta de Jugador, la media inicial comienza en 50 y cada apertura nueva preselecciona un icono aleatorio; editar un Jugador conserva su icono. Las posiciones primaria y secundaria usan el mismo selector horizontal, con la posición primaria excluida del secundario. En la ficha, el reinicio de media aprendida se presenta compacto junto a su explicación.

| Límite | Comportamiento |
| --- | --- |
| Armado | El planificador recibe convocados del plantel e invitados por separado. Devuelve referencias; el adaptador rechaza IDs ajenos, repetidos o perdidos y verifica que los dos equipos tengan el mismo tamaño. |
| Pizarra y exportación | El armado mixto identifica a los invitados y a la persona sin asignar, sin proyectar medias ni movimientos. El PNG recupera la marca, el nombre del plantel y los movimientos históricos para armados solo de plantel. El texto de respaldo de esos armados conserva su formato. |
| Resultado oficial | Un armado con invitados no se registra, aunque el invitado haya quedado sin asignar. El guard también se aplica antes de llamar al repositorio: no se filtran invitados para simular un partido oficial ni se genera historial, Elo o química con ellos. |

La integración conecta `App.planGuestMatch` al mismo optimizador de posiciones y química que usa el partido de plantel. Toma la media operativa promedio de los convocados activos del plantel como peso interno neutral para el invitado; sin convocados del plantel, el optimizador usa su valor neutral de respaldo. El optimizador sólo aplica química histórica entre jugadores del plantel y el planificador devuelve IDs, no pesos, diferencias ni indicios de aprendizaje. El partido de plantel mantiene la explicación del armado y la ficha de jugador combina medias, historial y química cuando la cuenta tiene capacidad de gestión.

**Alcance de integración:** la habilitación por capacidad de gestión evita agregar información visible a las cuentas básicas, pero no sustituye el aislamiento del servidor. Para cerrar la privacidad falta integrar el catálogo sin medias y el armado privado de la fase B. Los borradores y respuestas pendientes de un plantel anterior no se reutilizan al cambiar de cuenta o plantel.

**Verificación local:** `npm test` incluye ahora las pruebas `.test.tsx` del editor, la ficha y el panel de química. Las pruebas del flujo mixto cubren el peso en escala 0–100, la salida sin medias y el rechazo de resultado con invitado sin asignar. En PostgreSQL 17 aislado, `supabase/tests/rating_timeline.sql` comprueba que omitir o borrar una posición secundaria no reemplaza el aprendizaje. Desktop, mobile, teclado y compartir PNG quedan para la fase B con permisos y recorrido completos.

## Estados y validación

- Estados: plantel vacío, pocos convocados, posición ausente, falta de dos arqueros, carga, error de guardado, resultado incompleto y partido corregido.
- Pruebas de algoritmo: par/impar, arqueros, penalización posicional, intercambios, Elo, empates, diferencia de goles y reproducción desde la Semilla Elo.
- Pruebas de seguridad: aislamiento RLS entre cuentas.
- Pruebas de experiencia: flujo mobile completo, exportación JSON y compartir/descargar el resumen.

## Riesgos conocidos

- Límites y latencia ocasional de planes gratuitos de Vercel/Supabase.
- Las cuotas y APIs actuales deben verificarse en documentación oficial antes de implementar la integración.
- No exponer claves de servicio en el cliente; toda tabla pública debe usar RLS con ownership por cuenta.
