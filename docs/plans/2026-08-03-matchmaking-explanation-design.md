# Explicación del armado de equipos

## Objetivo

Mostrar el detalle de la propuesta al presionar el delta de medias entre los equipos. El control debe verse clickeable y el popup explica sólo hechos verificables; no modifica el algoritmo, sus pesos ni sus desempates.

## Decisiones

- El delta de medias es un botón accesible que abre un popup compacto con la diferencia de media operativa y el estado de arqueros.
- Las líneas registradas se resumen sólo cuando existen posiciones no arquero. Sólo se dice que actuaron como ajuste suave si comparar el mismo armado sin esa penalidad cambia el resultado.
- La química aparece sólo si hay pares con cuatro o más partidos compartidos y esos pares, por sí solos, reproducen el resultado final que cambia frente al cálculo sin química.
- En convocatorias impares se identifica al jugador sin asignar. La frase de "mejor preservó el equilibrio" sólo se usa si la diferencia de medias final es mínima frente a todas las alternativas; en otro caso se describe la evaluación sin sobreafirmar.
- El popup reutiliza el patrón de diálogo existente, se cierra por botón o clic fuera y respeta reduced motion.

## Validación

Pruebas unitarias para arqueros, posiciones ausentes, convocatoria impar y química insuficiente; `npm run test`, `npm run build` y revisión en viewport móvil y de escritorio.

## Recuperación en Railway

El botón Δ abre un diálogo nativo con salida por cierre o Escape. Δ es la
diferencia entre **sumas de medias operativas**, no una media nueva. Solo
se atribuye una decisión a las posiciones o a la química si las ejecuciones
alternativas cambian el reparto: la comparación ignora colores y orden de
jugadores, pero incluye la identidad no asignada.

Se oculta la atribución automática si hubo un cambio manual, incluso si se
volvió al mismo reparto. Para una convocatoria impar se identifica al jugador
no asignado sin afirmar optimalidad global. Se mantienen los pesos de química
y los umbrales existentes; el cálculo de evidencia se habilita al pasar el
tercer argumento y no cambia la salida de los llamadores anteriores.

Las pruebas del dominio verifican química decisiva, evidencia insuficiente,
reparto no decisivo, cambios manuales y convocatoria impar. El diálogo
requiere revisión de teclado y pantallas en la integración T5.
