# Reintentos al cargar el plantel

## Objetivo

Evitar que una falla transitoria al cargar el plantel termine de inmediato en el aviso de error.

## Diseño aprobado

Las lecturas que cargan los planteles disponibles, la selección activa, jugadores, historial, offsets, química y rol usarán un helper común. Cada una tendrá hasta cinco reintentos adicionales (seis intentos en total), separados por un segundo. La interfaz mantendrá su indicador de carga y sólo conservará el mensaje de error actual cuando falle el último intento.

Aceptar una invitación conserva un único intento: no se reintenta una escritura cuyo resultado pueda haber sido aplicado pese a un corte de red.

## Validación

El helper se prueba de forma aislada para confirmar el número de intentos, las pausas y la propagación del último error.

## Acceso a un plantel compartido sin plantel propio

Al iniciar, la aplicación busca primero un plantel propio. Si no lo encuentra, selecciona el acceso compartido más antiguo de la cuenta desde `roster_access`, con los permisos existentes. La vista antigua `roster_members` no admite lecturas de usuarios autenticados: devolvía 403 antes de que se cargaran los jugadores y el historial. Los reintentos no resuelven ese error de permisos.

La prueba de regresión reproduce la denegación de la vista antigua y comprueba que se selecciona el plantel compartido sin crear otro. Tras el despliegue, una cuenta colaboradora sin plantel propio debe poder volver a entrar sin enlace de invitación y ver el plantel con su rol actual.

## Corte intermitente en Railway (2026-12-04)

**Síntoma:** al entrar o recargar, a veces aparece "No se pudo cargar tu plantel"; al recargar unos segundos después, carga.

**Causa (logs del servicio `api`):** `rest`, `auth` y `postgres` tienen *sleep when inactive*. La primera lectura tras despertar recibe `503 PGRST002` (caché de esquema de PostgREST aún cargando) o `502` (auth todavía arrancando). `postgrest-js` reintenta los 503 de GET, pero agrega el header `X-Retry-Count`. Caddy (`infra/railway/Caddyfile.api`) no lo permitía en `Access-Control-Allow-Headers`, así que el navegador bloqueaba el reintento en el preflight: en los logs aparece el `OPTIONS` pero nunca el `GET`, y la app mostraba el error.

Además, el helper de reintentos de este diseño se había perdido en la migración a Railway (`b021b24`).

**Cambios:**

- Caddy permite `x-retry-count`. `src/lib/apiCors.test.ts` verifica que la lista de headers permitidos incluya todos los que envía el cliente Supabase.
- `src/lib/retry.ts` vuelve con pausas crecientes (1, 2, 3, 4 y 5 s; unos 15 s en total) y reintenta solo errores transitorios (`isTransientError`): fallas de red, gateway 5xx, `AuthRetryableFetchError` y `PGRST000`-`PGRST003`. Los errores de permisos o validación (por ejemplo `42501`) fallan de inmediato.
- `App.tsx` usa ese helper para `getUser`, `ensureRoster`, `loadAccessibleRosters` y la carga del plantel. Un error de `getUser` ya no termina la carga sin aviso. Aceptar una invitación sigue teniendo un solo intento.

**Verificación:** tests unitarios (`retry.test.ts`, `apiCors.test.ts`), build, `caddy validate` y un preflight real contra Caddy en Docker que devuelve `x-retry-count` como header permitido.

**Limitación:** el arranque en frío sigue existiendo. La primera carga después de un rato sin uso puede tardar unos segundos más, pero ya no debería fallar. Para eliminar esa espera habría que desactivar el sleep, lo que aumenta el costo de Railway.
