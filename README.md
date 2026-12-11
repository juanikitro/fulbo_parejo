# Fulbo Matchmaking

Organizador mobile-first de equipos equilibrados con medias bayesianas que aprenden de cada partido.

## Mobile first

La app se diseña y verifica primero en celular (PWA instalada y TWA de Android). Reglas, auditoría y backlog de mejoras mobile: [docs/mobile-first.md](docs/mobile-first.md).

## Desarrollo local

1. Copiá `.env.example` como `.env.local` y cargá la URL y la clave publicable de Supabase.
2. En Supabase, configurá Google OAuth con `http://localhost:5173` como URL de redirección para desarrollo y tu dominio de Vercel para producción.
3. Habilitá explícitamente el esquema `public` en Data API para el proyecto y aplicá la migración de `supabase/migrations/`.
4. Ejecutá `npm run dev`.

### Modo demo (sin login)

Sin `VITE_SUPABASE_URL` ni `VITE_SUPABASE_PUBLISHABLE_KEY`, `npm run dev` abre directamente un **Plantel demo** sin pantalla de login. Sirve para probar el armado de equipos, la cancha y la edición de jugadores.

- Los datos salen de `src/data/demoPlayers.ts` (12 jugadores, varios con posición secundaria; Santi tiene arquero como secundaria) y los cambios se guardan sólo en el `localStorage` del navegador (`fulbo-parejo:demo-players`). Borrar esa clave restaura el plantel inicial.
- Guardar resultados, editar el historial, invitar o compartir el plantel y crear otros planteles responden "No disponible en modo demo".
- La ficha de cada jugador usa 8 partidos de ejemplo (`src/data/demoMatches.ts`) para la evolución, la química y la figurita. Santi está vinculado a la cuenta demo: el ícono de ficha del encabezado (o `#/mi-ficha`) abre **Mi ficha**, lo que vería ese jugador. Generar o desvincular enlaces responde "No disponible en modo demo".
- La implementación está en `src/lib/demoRepository.ts`; `src/lib/repository.ts` delega en ella cuando Supabase no está configurado. Producción siempre tiene Supabase configurado, así que nunca entra en este modo.
- No usa ni expone claves de servicio.

### Probar sin cuenta (producción)

Con Supabase configurado, la portada ofrece **Armar mi plantel sin cuenta**: el visitante arma un **Plantel de prueba** local (vacío, con carga rápida de nombres o un plantel de ejemplo), arma equipos y ve la cancha sin login. Google se pide sólo al guardar un resultado, compartir el plantel o crear más planteles; al entrar, el plantel de prueba se migra a la cuenta sin duplicados. Diseño, seguridad, verificación y límites: [docs/plans/2026-12-11-try-without-login-design.md](docs/plans/2026-12-11-try-without-login-design.md).

- Datos en `localStorage`: `fulbo-parejo:guest-roster` (jugadores), `fulbo-parejo:guest-mode` (seguir en modo prueba al recargar) y `fulbo-parejo:guest-import` (diario de la migración en curso). Son distintos de la clave del modo demo.
- El modo prueba no llama a Supabase: `setGuestRepository()` en `src/lib/repository.ts` desvía todo al repositorio local de `src/lib/guestMode.ts`.

## Validación

```powershell
npm run test
npm run build
```

Antes de desplegar, revisá las políticas RLS de la migración y verificá las cuotas actuales del proveedor.

## Despliegue de producción

Producción corre en Railway. GitHub Actions valida tests y build; no despliega ni aplica migraciones. Railway construye los servicios vinculados a GitHub cuando cambia su código. Las migraciones de producción son operaciones explícitas y deben ser retrocompatibles.

Notificaciones push (Web Push): arquitectura, despliegue del servicio `push-sender` y oportunidades de uso en [docs/push-notifications.md](docs/push-notifications.md).

Consulta el [runbook de estabilidad de Railway](docs/railway-stability.md) para diagnosticar cortes, verificar backups y planificar cambios de disponibilidad.

## Mejoras futuras

Ideas de crecimiento y monetización estacionadas, sin planificar: [docs/future-improvements.md](docs/future-improvements.md).
