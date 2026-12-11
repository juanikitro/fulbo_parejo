import type { ReactNode } from 'react'
import './legal.css'

export const PRIVACY_CONTACT_EMAIL = 'hola@mayofy.dev'
export const PRIVACY_LAST_UPDATED = '11 de diciembre de 2026'

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return <div className="legal-page">
    <main className="legal-shell">
      <a className="legal-back" href="/">← Volver a Fulbo Parejo</a>
      <h1>{title}</h1>
      <p className="legal-updated">Última actualización: {PRIVACY_LAST_UPDATED}</p>
      {children}
      <nav className="legal-footer" aria-label="Documentos">
        <a href="/privacidad">Política de privacidad</a>
        <a href="/borrar-cuenta">Borrar cuenta</a>
        <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a>
      </nav>
    </main>
  </div>
}

export function PrivacyPage() {
  return <LegalLayout title="Política de privacidad">
    <p>Fulbo Parejo es una aplicación para armar equipos de fútbol parejos entre amigos. Esta página explica qué datos usa, dónde los guarda y cómo podés borrarlos.</p>

    <h2>Qué datos usamos</h2>
    <ul>
      <li><strong>Tu cuenta de Google.</strong> Iniciás sesión con Google. Nuestro servicio de autenticación (Supabase Auth) recibe tu correo electrónico, tu nombre y los datos básicos de tu perfil, y los guarda para identificar tu cuenta. La aplicación muestra tu nombre a los otros miembros de un plantel que compartís con ellos.</li>
      <li><strong>Lo que cargás vos.</strong> Planteles, jugadores, puntajes, posiciones, partidos, resultados, invitados de un partido e invitaciones a un plantel.</li>
    </ul>

    <h2>Para qué los usamos</h2>
    <p>Solo para que la aplicación funcione: iniciar sesión, guardar tus planteles y partidos, calcular los puntajes y armar los equipos. No vendemos tus datos ni los usamos para publicidad.</p>

    <h2>Quién los ve</h2>
    <p>Los datos de un plantel los ven sus miembros: quien lo creó y las personas a las que invitó, según su rol. Lo que no está en un plantel compartido es privado de tu cuenta. El panel de administración de la aplicación, de acceso restringido, puede ver cuentas y su actividad para operar el servicio.</p>

    <h2>Dónde se guardan</h2>
    <p>Los datos se guardan en una instancia propia de Supabase con base de datos PostgreSQL, alojada en Railway. Una copia de respaldo diaria, cifrada, se guarda en un almacenamiento privado; las copias programadas conservan solo la última copia verificada.</p>

    <h2>Almacenamiento en tu dispositivo</h2>
    <p>La aplicación usa el almacenamiento local del navegador para mantener tu sesión iniciada y recordar preferencias como el tema claro u oscuro, el último plantel abierto y si ya viste el aviso de instalación. No usamos cookies de seguimiento.</p>

    <h2>Analítica, publicidad y terceros</h2>
    <p>La aplicación no incluye herramientas de analítica, publicidad ni seguimiento de terceros. El inicio de sesión lo procesa Google según su propia política de privacidad.</p>

    <h2>Cómo borrar tu cuenta y tus datos</h2>
    <p>Podés borrar tu cuenta desde la aplicación. Los pasos y lo que se elimina están en <a href="/borrar-cuenta">Borrar cuenta</a>.</p>

    <h2>Contacto</h2>
    <p>Para consultas sobre tus datos escribinos a <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a>.</p>
  </LegalLayout>
}

export function DeleteAccountPage() {
  return <LegalLayout title="Borrar cuenta y datos">
    <p>Podés borrar tu cuenta de Fulbo Parejo y los datos asociados cuando quieras, desde la propia aplicación.</p>

    <h2>Cómo hacerlo</h2>
    <ol>
      <li>Abrí la aplicación e iniciá sesión con tu cuenta de Google.</li>
      <li>Tocá el botón de tu cuenta en el encabezado.</li>
      <li>Elegí <strong>Borrar cuenta</strong> y confirmá. Antes de confirmar vas a ver qué pasará con cada uno de tus planteles.</li>
    </ol>
    <a className="legal-cta" href="/">Abrir la aplicación</a>

    <h2>Qué se borra</h2>
    <ul>
      <li>Tu cuenta y tus datos de acceso.</li>
      <li>Los planteles que creaste, con sus jugadores, puntajes, partidos e invitaciones. Si otro miembro del cuerpo técnico administra el plantel, el plantel se conserva y la titularidad pasa al miembro del cuerpo técnico más antiguo.</li>
      <li>Tu acceso a los planteles que otras personas compartieron con vos. Esos planteles siguen existiendo para sus miembros.</li>
    </ul>

    <h2>Importante</h2>
    <p>El borrado es inmediato y no se puede deshacer. Las copias de respaldo cifradas se rotan a diario y solo se conserva la última copia verificada, por lo que los datos borrados dejan de estar en los respaldos cuando se reemplaza esa copia.</p>

    <h2>Otra opción: pedirlo por correo</h2>
    <p>Si no podés entrar a la aplicación, escribí a <a href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>{PRIVACY_CONTACT_EMAIL}</a> desde el correo de tu cuenta de Google y pedí el borrado.</p>

    <p>Más información en la <a href="/privacidad">política de privacidad</a>.</p>
  </LegalLayout>
}
