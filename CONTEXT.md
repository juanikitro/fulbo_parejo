# Fulbo Matchmaking

Herramienta interna para organizar partidos de fútbol entre amigos y aprender a equilibrar los equipos a partir de sus resultados.

## Language

**Jugador**:
Persona que participa de los partidos y tiene una valoración usada para formar equipos.
_Avoid_: Usuario, miembro

**Cuenta**:
Identidad autenticada de una persona que puede ser dueña de varios Planteles y colaborar en otros compartidos.
_Avoid_: Usuario del plantel, perfil

**Plantel**:
Espacio independiente de Jugadores, Partidos, Historial y valoraciones. Tiene una Cuenta dueña y puede tener Cuentas colaboradoras.
_Avoid_: Lista de asistentes, equipo

**Privacidad del Plantel**:
Regla por la que sólo la Cuenta dueña y sus Cuentas con acceso pueden leer sus datos. La Cuenta dueña y el Cuerpo técnico pueden modificar Jugadores y Partidos; sólo la dueña administra accesos y el nombre.
_Avoid_: Acceso público

**Acceso al Plantel**:
Rol que una Cuenta tiene dentro de un Plantel compartido. Puede ser Propietario, Cuerpo técnico o Jugador.
_Avoid_: Permiso global, perfil de cuenta

**Propietario**:
Cuenta que crea el Plantel. Puede administrar todos sus datos, invitar Cuerpo técnico y Jugadores, cambiar roles, revocar accesos y transferir la propiedad a una Cuenta del Cuerpo técnico.
_Avoid_: Administrador global, dueño de la cuenta

**Cuerpo técnico**:
Cuenta con acceso operativo completo a un Plantel: crea y edita Jugadores y Partidos e invita Jugadores. No puede renombrar el Plantel ni administrar roles o propiedad.
_Avoid_: Propietario secundario, lector

**Jugador (acceso)**:
Cuenta invitada a un Plantel compartido que ve el catálogo de Jugadores (nombre, Identidad visual y posición, sin valoraciones) y arma propuestas de Partido. No lee valoraciones, Historial ni accesos.
_Avoid_: Participante editable, colaborador

**Cuenta vinculada**:
Cuenta de Google que el Propietario o el Cuerpo técnico vincula a un Jugador del Plantel con un Enlace de ficha. Sólo ve a ese Jugador: su Figurita, su evolución y los Partidos que jugó, con los nombres de compañeros y rivales. No ve valoraciones ni detalles de otros Jugadores ni administra el Plantel. Es independiente del Acceso al Plantel: vincularse no da acceso y una Cuenta con Jugador (acceso) también puede vincularse. Un Jugador tiene a lo sumo una Cuenta vinculada y una Cuenta, a lo sumo un Jugador por Plantel.
_Avoid_: Usuario del jugador, login del jugador, Jugador (acceso)

**Enlace de ficha**:
Enlace personal de un solo Jugador, válido 3 días, que una persona abre e inicia sesión con Google para quedar como su Cuenta vinculada. Un enlace nuevo reemplaza al pendiente; desvincular lo anula.
_Avoid_: Invitación al plantel

**Mi ficha**:
Pantalla de la Cuenta vinculada con la Figurita, el resumen y los Partidos jugados de su Jugador.
_Avoid_: Perfil, panel del jugador

**Figurita**:
Tarjeta compartible de un Jugador con su Banda de nivel, racha, mejor dupla, evolución, Identidad visual y el nombre del Plantel. Se exporta como imagen.
_Avoid_: Ficha técnica, carta FIFA

**Banda de nivel**:
Rango con nombre de la escala 1-100 en el que cae la Valoración aprendida (por ejemplo, Crack 70–79). La Figurita muestra la banda, nunca el número.
_Avoid_: Media exacta, ranking

**Escala de valoración**:
Toda Valoración vive en una única escala de 1 a 100. Los Planteles de la vieja escala de 10 puntos se convirtieron multiplicando por 10.
_Avoid_: Escala de 10, escala inferida

**Autenticación Google**:
Mecanismo por el que una Cuenta se identifica mediante su identidad de Google, sin credenciales locales propias de la aplicación.
_Avoid_: Login local, usuario y contraseña

**Reinicio de valoración**:
Operación explícita que restablece la Valoración aprendida de un Jugador a partir de su Valoración base, sin borrar el Historial de Partidos.
_Avoid_: Editar rating aprendido, borrar historial

**Identidad visual**:
Combinación de un icono futbolero y un color asignados a un Jugador para reconocerlo rápidamente en el Plantel y en los Equipos.
_Avoid_: Avatar fotográfico, imagen de perfil

**Catálogo visual**:
Conjunto cerrado de iconos futboleros y colores disponibles para la Identidad visual de cada Jugador.
_Avoid_: Upload de avatar, color libre

**Jugador archivado**:
Jugador que deja de estar disponible para nuevas convocatorias, pero mantiene su Historial y sus valoraciones dentro del Plantel.
_Avoid_: Jugador eliminado, borrado

**Recálculo de valoraciones**:
Reconstrucción de las Valoraciones aprendidas recorriendo el Historial corregido en orden, sin perder los Resultados registrados.
_Avoid_: Ajuste manual masivo, borrar aprendizajes

**Precisión de valoración**:
Las valoraciones se muestran con dos decimales, mientras los cálculos internos conservan la mayor precisión viable para evitar pérdidas acumulativas.
_Avoid_: Redondeo a entero, precisión visible como fuente de cálculo

**Inicialización de valoración**:
Al crear un Jugador, su Valoración aprendida comienza igual a su Valoración base.
_Avoid_: Rating aprendido vacío, valor por defecto global

**Mobile-first**:
Prioridad de diseño por la que el flujo de Plantel, convocatoria, armado e ingreso de Resultado debe ser cómodo desde un teléfono antes que desde una pantalla grande.
_Avoid_: Desktop-first, panel administrativo denso

**Conectividad requerida**:
La primera versión necesita conexión a internet para leer y guardar el Plantel, el Historial y las valoraciones en la base de datos; no ofrece sincronización offline.
_Avoid_: Modo offline, sincronización local

**Formación genérica**:
Distribución visual de respaldo para cualquier cantidad par que no tenga un Layout de cancha específico, sin introducir nuevas reglas de Matchmaking.
_Avoid_: Formación personalizada por usuario

**Layout de cancha**:
Representación visual frontend de cada Equipo sobre una cancha según la modalidad del Partido, con jugadores ubicados en posiciones de juego. No contiene lógica de balance ni altera el Matchmaking, el Resultado o la persistencia.
_Avoid_: Nuevo sorteo, simulación táctica

**Prioridad posicional**:
Desempate para asignar posiciones en el Layout de cancha cuando varios Jugadores compiten por una misma Posición preferida; favorece la mayor Valoración operativa.
_Avoid_: Prioridad por antigüedad, posición obligatoria

**Formación fija**:
Distribución predeterminada de posiciones que el Layout de cancha muestra para una modalidad 5, 6, 8 u 11, sin edición ni efecto sobre el Matchmaking. Para otras cantidades pares se usa una formación genérica.
_Avoid_: Formación arrastrable, táctica configurable

**Resumen para WhatsApp**:
Exportación mobile del armado confirmado que combina un texto con los dos Equipos y una imagen del Layout de cancha para compartir mediante la hoja nativa del dispositivo.
_Avoid_: Copiar sólo nombres

**Link del partido**:
Página pública de sólo lectura, sin login, con un armado congelado: nombres, identidad visual y posiciones de los dos Equipos, la Lectura de la cancha y la invitación a armar el partido de otro grupo. Nunca muestra valoraciones, el nombre del Plantel ni datos de Cuentas. Vence y se puede desactivar.
_Avoid_: Plantel público, perfil público

**Lectura de la cancha**:
Resumen vendedor del armado en el Link del partido: veredicto de paridad, pronóstico, duelos clave e identidad de cada Equipo. Se deriva de la propuesta, las posiciones y la química sin publicar ningún número.
_Avoid_: Explicación del matchmaking, ranking

**Cancha y horario**:
Datos opcionales del Partido que se organiza (cancha, día y hora) que encabezan la imagen, el texto compartido y el Link del partido, como "El Globito · 21hs · Jueves 17/12".
_Avoid_: Reserva, agenda

**Exportación JSON**:
Descarga manual del Plantel, Jugadores, Partidos, Resultados y valoraciones en un formato versionado. Es una copia de respaldo y no la fuente principal de persistencia.
_Avoid_: Importación inicial, JSON como base de datos online

**Semilla Elo**:
Valoración aprendida inicial e inmutable de un Jugador, igual a su Valoración base al incorporarlo. El Recálculo de valoraciones reproduce el Historial desde esta semilla.
_Avoid_: Último rating guardado como origen, reset implícito

**Presentación de valoración**:
Forma visible de mostrar la Valoración base y la aprendida con un decimal, aunque el cálculo interno conserve mayor precisión.
_Avoid_: Redondeo persistido

**Valoración base**:
Puntaje numérico libre asignado por la persona organizadora a cada Jugador. Nunca se modifica por los resultados.
_Avoid_: Rating inicial, puntaje definitivo

**Valoración aprendida**:
Estimación numérica que se ajusta gradualmente a partir del Historial y se conserva aunque cambie la Valoración base. Se muestra junto con la base y participa en la Valoración operativa.
_Avoid_: Rating manual, promedio fijo

**Ajuste Elo**:
Actualización gradual de la Valoración aprendida que compara el resultado observado con la expectativa calculada a partir de las fuerzas de los Equipos.
_Avoid_: Subida fija, promedio de resultados

**Diferencia de goles**:
Cantidad de goles por la que un Equipo supera al otro; es opcional en un Resultado y modula moderadamente el Ajuste Elo cuando está disponible.
_Avoid_: Marcador completo

**Penalización posicional**:
Ajuste suave que desincentiva distribuciones extremas de Posiciones preferidas sin imponerse al equilibrio de la Valoración operativa.
_Avoid_: Restricción táctica, formación obligatoria

**Valoración operativa**:
Puntaje combinado de la Valoración base y la Valoración aprendida que el Matchmaking utiliza para comparar Jugadores; inicialmente pondera 40% la base y 60% la aprendida.
_Avoid_: Rating final, puntaje actual

**Partido**:
Encuentro registrado entre dos equipos formados a partir de jugadores disponibles.
_Avoid_: Fecha, evento

**Equipo**:
Uno de los dos grupos del mismo tamaño que disputan un partido; ese tamaño se define al armarlo.
_Avoid_: Lado, grupo

**Posición preferida**:
Rol de juego que un Jugador prefiere ocupar: PO, DFI, DFC, DFD, MC, MD, MI, DC, EI o ED. Guía secundariamente el Matchmaking por línea y puesto específico, sin prevalecer sobre el equilibrio de fuerza.
_Avoid_: Puesto fijo, formación obligatoria

**Portero**:
Jugador cuya Posición preferida es PO y custodia el arco. Si hay al menos dos disponibles, cada Equipo debe tener exactamente uno.
_Avoid_: Arquero, goalkeeper

**Compensación por arquero**:
Ventaja adicional de fuerza asignada al Equipo que no recibe el único Arquero disponible para equilibrar su desventaja deportiva.
_Avoid_: Penalización de arquero

**Matchmaking**:
Proceso de dividir a los jugadores disponibles en equipos con fuerza estimada similar.
_Avoid_: Sorteo, armado manual

**Historial**:
Conjunto persistido de jugadores y partidos registrados que permite ajustar las valoraciones.
_Avoid_: Datos de sesión, memoria temporal

**Resultado**:
Registro del Equipo ganador, o de un empate, y opcionalmente de la diferencia de goles. Alimenta el ajuste de la Valoración aprendida.
_Avoid_: Marcador completo, tanteador

**Convocado**:
Jugador disponible para participar en un Partido concreto. La cantidad de Convocados determina el tamaño de los dos Equipos.
_Avoid_: Asistente, jugador del padrón

**No asignado**:
Convocado que queda fuera de los dos Equipos cuando la cantidad total de Convocados es impar.
_Avoid_: Suplente automático, descartado

**Criterio de descarte**:
Elección del No asignado que minimiza la diferencia de fuerza entre los dos Equipos, por encima de cualquier criterio de rotación.
_Avoid_: Rotación obligatoria

**Explicación del armado**:
Resumen que acompaña al Matchmaking con la fuerza de cada Equipo y las comprobaciones de arqueros y Posiciones preferidas relevantes.
_Avoid_: Debug, detalle técnico

**Intercambio manual**:
Cambio explícito de jugadores entre los dos Equipos después de un Matchmaking, que debe recalcular su explicación antes de confirmarse.
_Avoid_: Edición silenciosa, override
