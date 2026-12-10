# Estabilidad y recuperación en Railway

**Prioridad:** restaurar la regularidad del backup y eliminar el arranque en frío en la ruta de login y datos. Son problemas distintos. No usar réplicas, aumentar recursos ni cambiar de región como primera respuesta.

## Qué se observó el 10 de diciembre de 2026

| Señal | Evidencia y alcance |
| --- | --- |
| Backup diario | Los logs muestran éxito del 5 al 7 de diciembre y fallo de `pg_dump` el 3, 4 y del 8 al 10. El día 10 el export falló a las 06:02:58.201 UTC y Railway registró el arranque de PostgreSQL a las 06:02:58.377 UTC. El orden y los éxitos con la misma revisión apuntan a una carrera al despertar; no prueban la causa de todos los fallos. |
| App | El 9 de diciembre, una muestra acotada de logs de la API mostró nueve 502 en auth y cinco 503 en datos. El proxy registró conexiones rechazadas o con timeout antes de que auth arrancara; PostgREST registró desconexiones de PostgreSQL y reconstrucción de su caché de esquema. `SLEEPING` es distinto de `CRASHED`. |
| Capacidad | En los siete días muestreados, el mayor pico de CPU de `web/api/auth/rest/postgres` fue inferior a 0,01 vCPU y el de RAM fue 0,133 GB (PostgreSQL). Su volumen de 1 GB reportó unos 0,179 GB usados. No hay señal de saturación en esa muestra; no equivale a descartar picos breves. |
| Recuperación | Railway informó cero snapshots del volumen y ninguna programación activa. El último backup lógico con checksum y descifrado confirmados en los logs fue el 7 de diciembre. Ese evento no prueba que el archivo siga presente hoy ni que pueda restaurarse. No se inspeccionaron datos ni el contenido del bucket. |

## Backup: qué cambia y cómo verificarlo

El job espera hasta 60 segundos a que PostgreSQL acepte conexiones antes de empezar el dump cuando apunta al host privado de Railway. Si la espera falla, el job termina antes de exportar, subir o borrar objetos. `BACKUP_DATABASE_WAIT` separa la fase de arranque de `BACKUP_DATABASE_EXPORT`. No se reintentan escrituras ni se cambia el cifrado, la verificación posterior a la subida ni la política de retención.

Para verificar la imagen y ejecutar la regresión sin servicios reales, desde la raíz del repositorio (comando verificado en PowerShell 7.7):

```powershell
$image = docker build --quiet --file infra/railway/Dockerfile.backup .
if ($LASTEXITCODE -ne 0) { throw "Falló el build de backup" }
tar -C infra/railway -cf - archive_contract.py backup.py restore.py test_backup.py test_restore.py | docker run --rm -i --network none --entrypoint sh $image -ec 'mkdir /work; tar -xf - -C /work; cd /work; pg_isready --version; python3 -B -m unittest discover -v'
```

En un despliegue autorizado, comprueba el primer cron de las 06:00 UTC y los dos siguientes. Busca `ENCRYPTED_BACKUP_ROUNDTRIP_OK` con marca de tiempo nueva; si no aparece en 26 horas, avisa. No uses únicamente el estado del último deployment. Una verificación de restauración debe ejecutarse por separado, contra un entorno desechable y con permiso para los datos utilizados.

### Línea de tiempo de medias: respaldo y rollback

El respaldo y el restaurador usan el mismo clasificador del TOC. Aceptan el esquema anterior sin cambios o la generación completa con eventos y secuencia de medias, esquema privado y funciones y grants requeridos. Si los controles antes o después de `pg_dump` detectan cualquiera de los cambios, el respaldo exige la generación completa. Si falta parte de una migración, reintenta después de aplicar ambas: no se sube el archivo incompleto ni se elimina la última copia recuperable.

El restaurador comprueba el TOC antes de escribir. Recupera sólo `auth` y `fulbo_parejo` para una copia anterior a los cambios, y agrega `match_proposal_private` únicamente si el archivo trae las dos migraciones completas. Si la línea de tiempo o el contrato privado están incompletos, o si el destino contiene datos o esos esquemas, no inicia la restauración. Con Auth y los demás escritores detenidos, verifica el inventario RLS completo y los grants privados dentro de la transacción, y compara las filas de eventos y `last_value/is_called` antes de abrir tráfico.

Para la generación nueva, prepara previamente un destino vacío compatible, con las dependencias de PostgreSQL y el rol dedicado `fulbo_match_proposal` con `NOLOGIN` y sin membresías, herencia ni privilegios elevados. Si ya tiene `LOGIN`, el restaurador se detiene antes de escribir. El restaurador no crea roles, activa credenciales ni expone el esquema privado a PostgREST. La activación de la credencial y del servicio se evalúa por separado, después de verificar la restauración. No uses una copia anterior a la migración para revertir una base con actividad nueva: perderías eventos, y el cliente anterior ya no puede escribir las medias directamente. Conserva ambas copias verificadas y valida el procedimiento operativo completo y el plan de reversión antes de abrir tráfico.

## Migraciones: activar primero el servicio privado y después Web

El servicio `migrations` aplica las migraciones antes de arrancar y responde sólo en la red privada. Web usa la huella de las migraciones incluida en su imagen: espera hasta 250 segundos una respuesta HTTP 200 con esa huella exacta antes de iniciar Caddy. Mantener esta espera en el arranque de Web, fuera de su fase pre-deploy, evita que ocupe un slot de build mientras espera al migrador. Railway marca Web como listo por `/` recién después de que Caddy arranca. No se despliegan ni reinician PostgreSQL, Auth, REST, API ni Admin por este cambio.

**Activación escalonada.** Un merge no activa el gate: el comando de arranque predeterminado de la imagen conserva Caddy. No activar el config de Web antes de comprobar el servicio migrador.

1. **Establecer el historial.** Con autorización para la base correspondiente, cotejar las 25 migraciones de la línea base contra el esquema y la evidencia de ejecuciones, registrar la adopción sin ejecutar su SQL y verificar que no queden pendientes para esa primera revisión. Si falta evidencia o hay deriva, detener la activación. No borrar el ledger ni repetir SQL histórico para hacer pasar el gate.
2. **Arrancar sólo el migrador.** Crear `migrations` en el mismo proyecto y entorno, sin dominio público, TCP proxy ni volumen. Usar la misma revisión de código de la línea base aprobada, raíz `/` y Railway Config File `/infra/railway/railway.migrations.json`. Configurar `PORT=8080` y acceso privado al PostgreSQL seleccionado sólo en ese servicio. Con la configuración actual, usar `PGHOST=postgres.railway.internal`, `PGUSER=postgres`, `PGDATABASE=${{postgres.PGDATABASE}}` y `PGPASSWORD=${{postgres.POSTGRES_PASSWORD}}` como referencias de servicio (sin copiar valores). Esta credencial es privilegiada, no un rol de mínimo privilegio; el aislamiento es por servicio. No compartirla con Web ni registrar valores.
3. **Probar la ruta antes de activar Web.** Confirmar que el pre-deploy fue un no-op respecto del SQL histórico, que el deployment exacto quedó activo y que desde un consumidor autorizado de esa misma red `/healthz` devuelve 200 y `/ready/<huella>` devuelve la huella calculada para esa revisión. Una huella diferente debe devolver 404. `/healthz` también comprueba el ledger; el 503 de ambos endpoints indica que ese runtime no pudo demostrar la igualdad o conectar. Confirmar la ruta al menos una vez después de que el migrador haya dormido, sin añadir un monitor de alta frecuencia.
4. **Activar sólo entonces el gate de Web.** En el servicio Web establecer `MIGRATIONS_PRIVATE_HOST=${{migrations.RAILWAY_PRIVATE_DOMAIN}}` (sólo hostname, no secreto) y Railway Config File `/infra/railway/railway.web.json`. Conservar origen, región, dominio y variables de frontend existentes. Comparar los watch paths efectivos con ambos JSON: el migrador sigue SQL, runner, baseline y sus archivos de imagen/config; Web incluye además las entradas de su imagen y frontend. Confirmar que la política de checks del origen evita promover revisiones no validadas o coordinar el despliegue manualmente. Comprobar el log `Migration release verified`, el healthcheck de Web y un flujo de login/lectura de prueba de la revisión nueva.

**Qué cubre el gate.** El runtime hace un `verify` de solo lectura, acotado y sin cachear un resultado anterior. Un 200 del migrador no demuestra que Auth, REST o API consuman el nuevo contrato; planificar cambios compatibles con los consumidores activos (*expand/contract*) o coordinar también su promoción. Mantener una sola revisión de release en tránsito: si cambia el ledger, un contenedor Web anterior que vuelva a arrancar puede rechazar la huella antigua, aunque un Caddy ya en ejecución no se vuelva a comprobar. No reiniciar Web ni volver a una revisión antigua sin revisar primero la compatibilidad de esquema. Revertir una imagen no revierte migraciones; ante un gate fallido, inspeccionar manifest, config, despliegues y DB y corregir hacia adelante sin quitar el gate ni ejecutar un rollback de datos improvisado.

**Costo y recuperación.** Se propone una sola réplica liviana con Serverless para el migrador. El tráfico privado puede despertarlo, pero los arranques en frío consumen parte del timeout, y el nuevo servicio y sus consultas pueden sumar costo; no hay costo observado hasta medir el entorno. La restauración lógica actual no selecciona el esquema `fulbo_release`. Aunque el archivo completo pueda contener el ledger, un destino restaurado por ese flujo no lo tendrá y debe quedar cerrado. Antes de reabrir, recuperar el ledger de la misma generación del esquema y verificar su procedencia y huella, o preparar una conciliación específica con autorización y evidencia de equivalencia. No ejecutar `apply` contra un restore sin ledger esperando que lo repare.

**Verificación local.** La prueba `test_migrations_ready.py` usa un runner de fixture y valida el contrato de HTTP y el arranque de Web. CI construye las dos imágenes sin variables de base de datos ni despliegue. La activación, ruta privada en Railway, créditos consumidos y uso real de la app necesitan observación por separado.

Referencias: [configuración por servicio](https://docs.railway.com/config-as-code), [pre-deploy](https://docs.railway.com/deployments/pre-deploy-command), [red privada](https://docs.railway.com/networking/private-networking), [healthchecks](https://docs.railway.com/deployments/healthchecks).

## Orden recomendado de cambios

1. **Backup primero.** Validar el contenedor exacto antes de publicar. En producción, observar el cron y conservar la última copia que ya funciona. Si el fallo persiste, revisar la nueva fase que informa el job, no imprimir el stderr de PostgreSQL ni reducir la validación del backup.
2. **Mantener despierta la ruta crítica.** Planificar la ventana para cambiar `postgres`, `auth`, `rest` y `api`. Railway aplica Serverless al crear el contenedor; el cambio requiere nuevos despliegues y el volumen de PostgreSQL impide solapar sus dos instancias. Capturar la configuración anterior, prever una interrupción breve y comprobar login de prueba, lectura de Plantel y errores 5xx. Mantener `admin-metrics` como está; medir la primera carga de `web` antes de cambiarlo.
3. **Separar readiness de disponibilidad.** `/healthz` de Caddy solo valida el proxy y Railway usa el healthcheck durante el despliegue, no como monitor continuo. Configurar alertas por 502/503, salud de la ruta pública y antigüedad del último backup. Un monitor frecuente puede mantener despierto un servicio Serverless; medirlo y no usar pings como sustituto del cambio explícito.
4. **Probar recuperación antes de cambiar la retención.** Comparar restauración lógica aislada y snapshots del volumen. Una única copia diaria verificada protege menos ante corrupción detectada tarde; no cambiar esa política ni activar snapshots sin acordar retención, objetivo de recuperación y costo. Mantener separado el pin de origen de PostgreSQL de cualquier cambio de rama o imagen.
5. **Medir siete días después del cambio.** Comparar 5xx por ruta, latencia de la primera solicitud después de inactividad, ejecuciones válidas de backup y consumo. Revisar que CI valide los Dockerfiles que Railway realmente usa antes de activar cualquier gate de despliegue. No comprar más capacidad sin evidencia.

El intercambio de mantener servicios activos es consumo de RAM en reposo y menos errores de arranque. Como referencia, sostener durante todo un mes los picos de RAM observados de los cuatro servicios (en total, 0,33 GB) equivaldría a unos USD 3,30 de RAM al precio publicado. No es costo adicional medido ni un tope; excluye CPU, tráfico, almacenamiento y créditos del plan.

Referencias: [Serverless](https://docs.railway.com/deployments/serverless), [healthchecks](https://docs.railway.com/deployments/healthchecks), [snapshots de volúmenes](https://docs.railway.com/volumes/backups), [precios](https://docs.railway.com/pricing).
