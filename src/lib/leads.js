/**
 * Envía un lead al sistema externo (ej. makeseo.app/rastreo) si LEADS_WEBHOOK_URL está configurado.
 * No bloquea el flujo principal: si falla, solo registra en consola.
 */
export async function enviarLead(env, payload) {
  const url = (env.LEADS_WEBHOOK_URL || '').trim();
  if (!url) return { enviado: false, motivo: 'sin_configurar' };
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(env.LEADS_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.LEADS_WEBHOOK_TOKEN}` } : {}),
      },
      body: JSON.stringify({ ...payload, enviado_en: new Date().toISOString() }),
    });
    return { enviado: r.ok, status: r.status };
  } catch (err) {
    console.error('lead webhook error', err);
    return { enviado: false, motivo: 'error_red' };
  }
}

function partirNombre(nombre) {
  const limpio = String(nombre || '').trim().replace(/\s+/g, ' ');
  if (!limpio) return { nombre: '', apellido: '' };
  const partes = limpio.split(' ');
  if (partes.length === 1) return { nombre: partes[0], apellido: '-' };
  return { nombre: partes[0], apellido: partes.slice(1).join(' ') };
}

/**
 * Registra el cliente en el directorio ensantiago.mecanico247.com (5% / registro de clientes).
 * Best-effort: no bloquea ni rompe la orden si falla o faltan datos.
 */
export async function registrarClienteDirectorio(env, datos) {
  const base = (env.DIRECTORIO_API_URL || 'https://mecanico247.pages.dev').trim().replace(/\/$/, '');
  const patente = String(datos.patente || '').trim();
  const telefono = String(datos.telefono || '').trim();
  const nombreCompleto = String(datos.nombre || '').trim();
  if (!patente || !telefono || !nombreCompleto) return { enviado: false, motivo: 'datos_incompletos' };
  const { nombre, apellido } = partirNombre(nombreCompleto);
  try {
    const r = await fetch(`${base}/api/clientes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        patente,
        nombre,
        apellido,
        telefono,
        // Solo si el cliente lo aceptó de forma explícita; los formularios de hoy no lo preguntan.
        acepta_promos: datos.acepta_promos === true,
        sitio_web: '',
      }),
    });
    const d = await r.json().catch(() => ({}));
    return { enviado: r.ok, status: r.status, ya_registrado: !!d.ya_registrado, codigo: d.codigo || null };
  } catch (err) {
    console.error('directorio cliente error', err);
    return { enviado: false, motivo: 'error_red' };
  }
}

/** Dispara ambos registros (webhook externo + directorio) sin bloquear. */
export function registrarLeadCompleto(env, payload) {
  const tareas = [enviarLead(env, payload), registrarClienteDirectorio(env, payload)];
  return Promise.allSettled(tareas).then((r) => r.map((x) => (x.status === 'fulfilled' ? x.value : { enviado: false, motivo: 'error' })));
}
