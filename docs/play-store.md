# Fulbo Parejo en Google Play (TWA)

## Qué es y por qué

Una **Trusted Web Activity (TWA)** es una app Android mínima que abre la PWA de producción
(`https://fulboparejo.juanikitro.com`) en pantalla completa, usando el Chrome del teléfono.
No hay código de la app duplicado: cada deploy web actualiza también la app de Play.

Elegimos TWA porque la app ya es una PWA completa, evita mantener un segundo código nativo
y Play acepta TWAs. Costo: depende de que el teléfono tenga Chrome (o un navegador compatible);
si la verificación falla, se ve una Custom Tab con barra de URL (ver Troubleshooting).

## Estructura del repo

| Ruta | Contenido |
|---|---|
| `android/` | Proyecto Android generado por Bubblewrap. Fuente de verdad: `android/twa-manifest.json` |
| `infra/android/` | `Dockerfile` (JDK 17, Android SDK, Bubblewrap 1.28.1), `build.sh`, `regenerate.sh` (dentro del contenedor) y `run.sh` (wrapper en el host) |
| `public/.well-known/assetlinks.json` | Digital Asset Links, con la huella SHA-256 del certificado de firma (placeholder hasta el paso 5) |

Versiones fijadas: Bubblewrap `1.28.1`, JDK 17, Android cmdline-tools `11076708`,
platform `android-36`, build-tools `36.1.0`, Node 22. Gradle lo baja el wrapper del proyecto.

## Cómo compilar

Requisitos: Docker y Git Bash (o Linux/macOS). El keystore vive **fuera del repo**.

```bash
KEYSTORE=/ruta/absoluta/upload.jks \
BUBBLEWRAP_KEYSTORE_PASSWORD=... BUBBLEWRAP_KEY_PASSWORD=... KEY_ALIAS=upload \
bash infra/android/run.sh build /ruta/de/salida
```

Genera `app-release-bundle.aab` (se sube a Play) y `app-release-signed.apk` (para instalar
con `adb install` y probar). Las contraseñas se pasan por entorno, no por línea de comandos.

Nota de entorno: en esta máquina Docker no puede montar la ruta del repo ni hacer
`docker cp` desde ella. Por eso `run.sh` trabaja sobre una copia temporal fuera del repo
(`docker create` + `docker cp`) y la borra al terminar. En otros equipos funciona igual.

Para regenerar el proyecto tras editar `twa-manifest.json`:

```bash
bash infra/android/run.sh regenerate
# antes de desplegar el icono maskable: RUN_LOCAL_ICONS=1 bash infra/android/run.sh regenerate
```

`RUN_LOCAL_ICONS=1` sirve los íconos de `public/` desde un servidor local en vez de bajarlos
de producción. Después revisá `git diff android/` y commiteá.

## Atajos y recibir compartidos

`android/twa-manifest.json` declara `shortcuts` (Nuevo partido, Cargar resultado, Plantel) y `shareTarget`,
igual que `public/manifest.webmanifest`. Los atajos del ícono y la opción de compartir una lista
desde WhatsApp solo aparecen en la app de Play después de regenerar el proyecto, subir
`appVersionCode` y subir un bundle nuevo. La web instalada (PWA) los toma al desplegar.
Detalle en `docs/plans/2026-12-11-mobile-p1-launch-intents.md`.

## Colores y orientación (P2)

`android/twa-manifest.json` ahora fija `themeColorDark`, `navigationColorDark` y
`navigationDividerColorDark` en `#08100b` (el fondo oscuro de la web, `--fp-bg` en modo oscuro) y
`orientation` en `portrait`. Son datos del proyecto Android: el modo oscuro del sistema y la
orientación solo cambian en la app de Play después de `regenerate`, subir `appVersionCode` y subir
un bundle nuevo. La web instalada toma el `theme-color` oscuro, `orientation`, `categories` y
`launch_handler` al desplegar. Detalle en `docs/plans/2026-12-11-mobile-p2-polish.md`.

## Versionado

Cada subida a Play necesita un `versionCode` mayor. Editá en `android/twa-manifest.json`
`appVersionCode` (entero, +1) y `appVersion` (por ejemplo `1.0.1`), corré `regenerate` y compilá.
Cambios solo de la web no requieren subir una versión nueva de la app.

## Requisitos de Play ya resueltos en la web

| Requisito | Dónde | Cómo funciona |
|---|---|---|
| Borrar la cuenta desde la app | Botón **Cuenta** del encabezado → **Borrar cuenta** (`src/views/AccountDialog.tsx`) | Muestra qué pasa con cada plantel y pide escribir `BORRAR`. Llama a `fulbo_parejo.delete_my_account` |
| Regla de planteles al borrar | `supabase/migrations/20261211300000_account_deletion.sql` | Cada plantel propio pasa al miembro técnico más antiguo; si nadie más lo administra, se borra con sus partidos. Se quita el acceso a planteles ajenos y se borra el usuario de `auth.users` (cascada: sesiones, accesos, preferencias, invitaciones) |
| URL web de borrado | `/borrar-cuenta` (`src/views/LegalPages.tsx`) | Pasos, qué se borra, aviso de respaldos y alternativa por correo a `hola@mayofy.dev` |
| Política de privacidad | `/privacidad` | Contacto y fecha en constantes de `LegalPages.tsx` |
| Ícono adaptable | `public/pwa-icon-maskable-*.png` en el manifest | El escudo queda dentro del círculo seguro del 80% |
| Digital Asset Links | `public/.well-known/assetlinks.json` | Caddy lo sirve como `application/json`; un archivo faltante en `/.well-known` da 404, no la SPA |

**Antes de subir la app**, desplegá a producción la migración `20261211300000_account_deletion.sql`
(con el migrador habitual, ver `docs/railway-stability.md`) y la web. Sin la migración, el botón de
borrado falla. Es una operación de producción: hacela vos con tu flujo normal.

Pruebas: `supabase/tests/account_deletion.sql` y `account_deletion_edges.sql` (PostgreSQL 17 con la
cadena de migraciones), más las de Vitest. Límite conocido: si dos personas que se comparten
planteles borran su cuenta en el mismo instante, una de las dos recibe "Intentá de nuevo" y no se
modifica nada.

## Estado en Play Console (2026-12-11)

| Paso | Estado |
|---|---|
| App creada (`com.juanikitro.fulboparejo`, cuenta personal) | Hecho |
| Play App Signing + huellas en `assetlinks.json` | Hecho: app signing `84:A8:…:C4:86` y upload `0A:98:…:EF:7C`; `assetlinks:check` devuelve `"linked": true` |
| Internal testing, versión 1 (1.0.0), lista `devs` | Publicada para testers internos |
| Declaraciones (privacidad, anuncios, Advertising ID, clasificación, público 18+, Data safety, gobierno, finanzas, salud) | Completas |
| Sign in details | Instrucciones del modo invitado con "full access" marcado. Play no guarda instrucciones sin esa casilla. Riesgo: la revisión puede pedir una cuenta de prueba |
| Ficha es-419, categoría Sports, contacto | Completas. Ícono y feature graphic declarados como generados con IA |
| Closed testing - Alpha (todos los países, lista `devs`, versión 1.0.0) | 15 cambios enviados a revisión de Google |
| Producción | Bloqueada hasta tener 12 testers con opt-in durante 14 días |

Para pasar a producción: sumá emails a la lista `devs` (o usá un Google Group) hasta tener 12
personas que acepten el link de la prueba cerrada, esperá 14 días y tocá **Apply for production**
en el Dashboard.

## Pasos del dueño (en orden)

1. **Cuenta de desarrollador de Google Play.** Personal u organización. Según la ayuda oficial
   hay una tarifa única de US$25 y las cuentas personales creadas después del 13/11/2023 deben
   hacer una prueba cerrada con al menos 12 testers, inscriptos 14 días seguidos, antes de pedir
   acceso a producción. (Verificado el 2026-12-11 en
   <https://support.google.com/googleplay/android-developer/answer/6112435> y
   <https://support.google.com/googleplay/android-developer/answer/14151465>; los requisitos
   cambian, revisalos antes de pagar. Diferencias personal/organización: no verificadas aquí.)
2. **Keystore de subida.** Crealo una vez y guardalo en un lugar seguro con backup
   (password manager + copia offline); no va al repo:
   `keytool -genkeypair -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
3. **Crear la app** en Play Console con package `com.juanikitro.fulboparejo`
   (no se puede cambiar después). Idioma por defecto: es-AR.
4. **Play App Signing**: aceptá la inscripción al crear la app. Google firma con su propia clave
   y tu keystore pasa a ser la clave de **subida**.
5. **Huellas en assetlinks.** En Play Console, Test and release > App integrity > App signing,
   copiá el SHA-256 del *App signing key certificate* (y el de la *upload key certificate*).
   Escribilos con `node infra/android/assetlinks.mjs <sha256-app-signing> <sha256-upload>`
   (acepta el formato de Play Console o de keytool, valida y genera `public/.well-known/assetlinks.json`)
   y **desplegá la web antes de publicar**.
   Para ver la huella de tu keystore:
   `keytool -list -v -keystore upload.jks -alias upload` (línea `SHA256:`).
6. **Verificar** el vínculo con el tester de Google:
   `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://fulboparejo.juanikitro.com&relation=delegate_permission/common.handle_all_urls`
   (debe listar `com.juanikitro.fulboparejo` con las huellas) o con la herramienta
   <https://developers.google.com/digital-asset-links/tools/generator>.
7. **Subir el `.aab`** a *Internal testing* (probar en un teléfono real), y después a
   *Closed testing* con la lista de testers (ver requisito del paso 1).
8. **Ficha de la tienda**: descripción corta y larga, ícono 512x512, feature graphic 1024x500,
   capturas de teléfono (mínimo 2).
9. **URLs obligatorias**: política de privacidad `https://fulboparejo.juanikitro.com/privacidad`;
   borrado de cuenta `https://fulboparejo.juanikitro.com/borrar-cuenta`.
10. **Data safety**, **clasificación de contenido** y **público objetivo** (ver abajo).

## Ficha de la tienda (listo para pegar)

Imágenes en `android/store-listing/` (las capturas salen del modo demo, viewport 400x800):

| Campo de Play | Archivo |
|---|---|
| Ícono 512x512 | `android/store_icon.png` |
| Feature graphic 1024x500 | `android/store-listing/feature-graphic.png` |
| Capturas de teléfono | `android/store-listing/phone-1-convocatoria.png`, `phone-2-seleccion.png`, `phone-3-equipos.png` |

- **Nombre**: `Fulbo Parejo`
- **Descripción corta** (máx. 80): `Armá equipos parejos para tu fulbito en segundos, según el nivel de cada uno.`
- **Descripción completa**:

  ```text
  Fulbo Parejo arma equipos equilibrados para tu partido de fútbol con amigos.

  Cargá tu plantel una vez, marcá quiénes vinieron y la app reparte los jugadores
  en dos equipos con un nivel lo más parejo posible, respetando porteros y posiciones.

  • Plantel con posiciones y nivel de cada jugador.
  • Convocatoria rápida: tocá quién vino y armá los equipos.
  • Fijá jugadores en un equipo antes de armar.
  • Invitados para el partido del día.
  • Historial de partidos y ajuste del nivel según los resultados.
  • Compartí el plantel con otros organizadores.

  Sin publicidad. Podés borrar tu cuenta y tus datos desde la app.
  ```

- **Categoría**: Deportes. **Email de contacto**: `hola@mayofy.dev`.
  **Sitio web**: `https://fulboparejo.juanikitro.com`.

## Data safety (respuestas sugeridas)

Derivado de `src/` (revisado: login Google vía Supabase en `src/lib/supabase.ts`, `localStorage`
para tema/sesión, sin SDK de analytics, publicidad, crash reporting ni geolocalización).
Confirmá cada punto antes de enviar el formulario.

- **Recolecta datos**: sí.
  - *Info personal*: nombre, email y foto de perfil de la cuenta de Google (finalidad: gestión de la cuenta, funcionalidad de la app).
  - *Contenido del usuario*: planteles, jugadores, partidos y ratings que carga el usuario (funcionalidad).
- **Comparte datos con terceros**: no (el backend es propio, Supabase autoalojado; los proveedores de infraestructura no cuentan como "compartir").
- **Cifrado en tránsito**: sí (HTTPS).
- **Borrado de datos**: el usuario puede pedirlo; la app tiene borrado de cuenta y la URL pública de arriba.
- **Publicidad**: no. **Analytics**: no (confirmar si se agrega alguno). **Ubicación, contactos, fotos/cámara**: no.
- **Datos obligatorios u opcionales**: la cuenta de Google es obligatoria para guardar planteles.
- **Clasificación de contenido**: cuestionario IARC; la app no tiene violencia, apuestas ni contenido generado por usuarios visible públicamente.
- **Público objetivo**: 18+ es lo más simple (login con Google, sin contenido para niños).

## Login con Google dentro de la TWA

El login es OAuth por redirección (`signInWithOAuth`, redirect al mismo origen). En una TWA la
navegación ocurre dentro de la actividad respaldada por Chrome, comparte cookies y sesión con
Chrome y vuelve al origen al terminar. Google bloquea OAuth en WebViews embebidos, pero una TWA
no es un WebView, por lo que no aplica. Esto es lo documentado del modelo TWA
(<https://developer.chrome.com/docs/android/trusted-web-activity/quick-start>); **no está
probado end to end en un dispositivo**: probalo en *Internal testing* antes de avanzar. Si el
flujo sale del dominio (accounts.google.com, api-fulboparejo...), la TWA lo permite y la barra
de URL puede verse brevemente fuera del origen; al volver al origen verificado desaparece.

## Troubleshooting

- **Se ve la barra de URL dentro de la app**: la verificación de Digital Asset Links falló y
  Chrome cayó a Custom Tab. Causa habitual: la huella en `assetlinks.json` no coincide con la
  clave que firmó la app instalada (la de Play App Signing para instalaciones desde Play; la de
  tu keystore para el APK de sideload). Revisá el paso 5 y 6, que el archivo esté desplegado y
  que el package sea exacto. Chrome cachea el resultado: reinstalá la app para reintentar.
- **`bubblewrap` pide confirmaciones**: `twa-manifest.json` cambió sin regenerar; corré `regenerate`.
- **Play rechaza el `.aab`**: casi siempre falta subir `appVersionCode`.
