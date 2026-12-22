// Utilidades compartidas de las pantallas.
export const $ = (sel, raiz = document) => raiz.querySelector(sel);

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export async function api(metodo, ruta, cuerpo) {
  const opciones = { method: metodo, credentials: 'same-origin', headers: {} };
  if (cuerpo !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(cuerpo);
  }
  const r = await fetch(ruta, opciones);
  let data = {};
  try { data = await r.json(); } catch { /* sin cuerpo */ }
  if (r.status === 401 && !ruta.startsWith('/api/v1/auth/login')) {
    location.href = '/login/?next=' + encodeURIComponent(location.pathname);
    throw new Error('Sesión expirada');
  }
  if (!r.ok || data.ok === false) {
    const e = new Error(data.error || 'No se pudo completar. Intenta de nuevo.');
    e.campo = data.campo;
    throw e;
  }
  return data;
}

export function mostrarError(el, err) {
  el.textContent = err && err.message ? err.message : String(err);
  el.className = 'error';
}

export function mostrarOk(el, texto) {
  el.textContent = texto;
  el.className = 'exito';
}

export function fecha(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'medium', timeStyle: 'short' });
}

export async function copiar(texto, boton) {
  try {
    await navigator.clipboard.writeText(texto);
    const original = boton.textContent;
    boton.textContent = 'Copiado';
    setTimeout(() => { boton.textContent = original; }, 1500);
  } catch {
    prompt('Copia este link:', texto);
  }
}

export function datosFormulario(form) {
  const d = {};
  for (const [k, v] of new FormData(form).entries()) d[k] = typeof v === 'string' ? v.trim() : v;
  return d;
}

export async function salir() {
  try { await api('POST', '/api/v1/auth/logout', {}); } finally { location.href = '/login/'; }
}

export const NOMBRE_ROL = { superadmin: 'Administrador general', dueno: 'Dueño', operador: 'Operador', tecnico: 'Técnico' };

// Franja fija cuando el administrador general entró como el dueño: deja claro a quién está viendo y cómo volver.
export function franjaVista(vista) {
  if (!vista || document.querySelector('.franja-vista')) return;
  const hasta = new Date(vista.expira).toLocaleTimeString('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit' });
  const f = document.createElement('div');
  f.className = 'franja-vista';
  f.setAttribute('role', 'status');
  f.innerHTML = `<span>Estás viendo como <b>${esc(vista.negocio)}</b><small>Hasta las ${esc(hasta)}. Lo que cambies queda registrado.</small></span>
    <button type="button">Volver a mi panel</button>`;
  f.querySelector('button').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { await api('POST', '/api/v1/admin/vista/salir', {}); } finally { location.href = '/admin/'; }
  });
  document.body.prepend(f);
  document.body.classList.add('con-franja');
  const salirBtn = document.getElementById('salir');
  if (salirBtn) salirBtn.classList.add('oculto');
}
