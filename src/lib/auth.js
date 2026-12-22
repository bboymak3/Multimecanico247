// Sesiones, roles y límite de intentos.
import { HttpError, leerCookie, cookieSesion, enDias, haceMinutos, ahoraIso, ipDe } from './http.js';
import { tokenAleatorio, sha256 } from './crypto.js';

export const COOKIE = 'gp_sesion';
// Cookie aparte para "Entrar como el dueño": no reemplaza ni cierra la sesión del administrador.
export const COOKIE_VISTA = 'gp_vista';
export const HORAS_VISTA = 2;

function diasSesion(env) {
  const d = Number(env.SESSION_DAYS || 7);
  return Number.isFinite(d) && d > 0 && d <= 30 ? d : 7;
}

function esSegura(request) {
  return new URL(request.url).protocol === 'https:';
}

export async function crearSesion(env, request, usuario) {
  const token = tokenAleatorio(32);
  const dias = diasSesion(env);
  await env.DB.prepare(
    'INSERT INTO gp_sesiones (token_hash, usuario_id, negocio_id, expira, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(await sha256(token), usuario.id, usuario.negocio_id ?? null, enDias(dias), ipDe(request), (request.headers.get('User-Agent') || '').slice(0, 200))
    .run();
  return cookieSesion(COOKIE, token, { maxAge: dias * 86400, segura: esSegura(request) });
}

// Cookies de sesión renovadas en este pedido; index.js las agrega a la respuesta.
const renovadas = new WeakMap();
export const cookieRenovada = (request) => renovadas.get(request) || null;

export function cookieBorrada(request) {
  return cookieSesion(COOKIE, '', { maxAge: 0, segura: esSegura(request) });
}

// Sesión propia del navegador (cookie gp_sesion): { usuario, negocio, sesionId } o null.
async function sesionPropia(env, request) {
  const token = leerCookie(request, COOKIE);
  if (!token || token.length < 20 || token.length > 100) return null;
  const fila = await env.DB.prepare(
    `SELECT s.id AS sesion_id, s.expira,
            u.id, u.negocio_id, u.nombre, u.telefono, u.email, u.rol, u.es_tecnico, u.activo,
            n.slug AS negocio_slug, n.nombre AS negocio_nombre, n.estado AS negocio_estado
       FROM gp_sesiones s
       JOIN gp_usuarios u ON u.id = s.usuario_id
       LEFT JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE s.token_hash = ? AND s.expira > ?`
  )
    .bind(await sha256(token), ahoraIso())
    .first();
  if (!fila || fila.activo !== 1) return null;
  if (fila.rol !== 'superadmin' && fila.negocio_estado !== 'activo') return null;

  // Renovación deslizante: si quedan menos de la mitad de los días, se extiende.
  const dias = diasSesion(env);
  if (new Date(fila.expira).getTime() - Date.now() < (dias * 86400000) / 2) {
    await env.DB.prepare('UPDATE gp_sesiones SET expira = ? WHERE id = ?').bind(enDias(dias), fila.sesion_id).run();
    // También se renueva la cookie; si no, el navegador la borraría al cumplir sus días aunque la sesión siga viva.
    renovadas.set(request, cookieSesion(COOKIE, token, { maxAge: dias * 86400, segura: esSegura(request) }));
  }

  return {
    sesionId: fila.sesion_id,
    usuario: {
      id: fila.id,
      negocio_id: fila.negocio_id,
      nombre: fila.nombre,
      telefono: fila.telefono,
      email: fila.email,
      rol: fila.rol,
      es_tecnico: fila.es_tecnico === 1,
    },
    negocio: fila.negocio_id ? { id: fila.negocio_id, slug: fila.negocio_slug, nombre: fila.negocio_nombre } : null,
  };
}

// Pantallas y API del administrador general: ahí siempre manda su propia sesión, aunque esté viendo un negocio.
function esRutaAdmin(request) {
  const ruta = new URL(request.url).pathname;
  return ruta === '/' || ruta === '/admin' || ruta.startsWith('/admin/') || ruta.startsWith('/api/v1/admin/')
    || ruta.startsWith('/login') || ruta === '/api/v1/auth/login';
}

// Vista "como el dueño": solo vale con la sesión viva del mismo superadmin que la abrió, sin vencer ni terminar.
async function sesionVista(env, token, superadminId) {
  if (!token || token.length < 20 || token.length > 100) return null;
  const f = await env.DB.prepare(
    `SELECT v.id AS vista_id, v.expira AS vista_expira,
            u.id, u.negocio_id, u.nombre, u.telefono, u.email, u.rol, u.es_tecnico,
            n.slug AS negocio_slug, n.nombre AS negocio_nombre
       FROM gp_vista_dueno v
       JOIN gp_usuarios u ON u.id = v.usuario_id AND u.negocio_id = v.negocio_id
       JOIN gp_negocios n ON n.id = v.negocio_id
      WHERE v.token_hash = ? AND v.superadmin_id = ? AND v.terminado_en IS NULL AND v.expira > ?`
  )
    .bind(await sha256(token), superadminId, ahoraIso())
    .first();
  if (!f) return null;
  return {
    sesionId: null,
    usuario: { id: f.id, negocio_id: f.negocio_id, nombre: f.nombre, telefono: f.telefono, email: f.email, rol: f.rol, es_tecnico: f.es_tecnico === 1 },
    negocio: { id: f.negocio_id, slug: f.negocio_slug, nombre: f.negocio_nombre },
    vista: { id: f.vista_id, superadmin_id: superadminId, expira: f.vista_expira },
  };
}

// Devuelve { usuario, negocio, sesionId, vista? } o null. El negocio sale de la sesión, nunca del navegador.
// Si el superadmin entró como el dueño de un negocio, fuera de sus pantallas de admin se lo trata como ese dueño.
export async function leerSesion(env, request) {
  const propia = await sesionPropia(env, request);
  if (!propia || propia.usuario.rol !== 'superadmin' || esRutaAdmin(request)) return propia;
  const token = leerCookie(request, COOKIE_VISTA);
  if (!token) return propia;
  return (await sesionVista(env, token, propia.usuario.id)) || propia;
}

export function cookieVista(request, token, horas = HORAS_VISTA) {
  return cookieSesion(COOKIE_VISTA, token, { maxAge: token ? horas * 3600 : 0, segura: esSegura(request) });
}

// Termina la vista del navegador y cualquier otra abierta por el mismo superadmin.
export async function terminarVistas(env, superadminId) {
  await env.DB.prepare('UPDATE gp_vista_dueno SET terminado_en = ? WHERE superadmin_id = ? AND terminado_en IS NULL')
    .bind(ahoraIso(), superadminId).run();
}

export async function exigirSesion(env, request, rolesPermitidos) {
  const s = await leerSesion(env, request);
  if (!s) throw new HttpError(401, 'Inicia sesión para continuar.');
  if (rolesPermitidos && !rolesPermitidos.includes(s.usuario.rol)) {
    throw new HttpError(403, 'No tienes permiso para esta acción.');
  }
  // Todo lo que el administrador cambia mientras ve un negocio como el dueño queda registrado.
  if (s.vista && request.method !== 'GET' && request.method !== 'HEAD') {
    await auditar(env, {
      negocio_id: s.negocio.id, usuario_id: s.vista.superadmin_id, accion: 'vista.accion',
      detalle: { vista: s.vista.id, metodo: request.method, ruta: new URL(request.url).pathname }, ip: ipDe(request),
    });
  }
  return s;
}

export async function cerrarSesion(env, request) {
  const propia = await sesionPropia(env, request);
  if (propia && propia.usuario.rol === 'superadmin') await terminarVistas(env, propia.usuario.id);
  const token = leerCookie(request, COOKIE);
  if (token) await env.DB.prepare('DELETE FROM gp_sesiones WHERE token_hash = ?').bind(await sha256(token)).run();
}

// Límite de intentos: 5 fallos por cuenta o 20 por IP en 15 minutos.
export async function revisarLimiteLogin(env, clave, ip) {
  const desde = haceMinutos(15);
  const r = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM gp_intentos_login WHERE clave = ? AND exito = 0 AND creado_en > ?) AS por_clave,
       (SELECT COUNT(*) FROM gp_intentos_login WHERE ip = ? AND exito = 0 AND creado_en > ?) AS por_ip`
  )
    .bind(clave, desde, ip, desde)
    .first();
  if ((r?.por_clave || 0) >= 5 || (r?.por_ip || 0) >= 20) {
    throw new HttpError(429, 'Demasiados intentos. Espera 15 minutos e intenta de nuevo.');
  }
}

export async function registrarIntento(env, clave, ip, exito) {
  await env.DB.prepare('INSERT INTO gp_intentos_login (clave, ip, exito) VALUES (?, ?, ?)').bind(clave, ip, exito ? 1 : 0).run();
}

// Límite genérico por IP para registros (10 por hora).
export async function revisarLimiteRegistro(env, ip) {
  const r = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM gp_auditoria WHERE accion LIKE 'registro.%' AND ip = ? AND creado_en > ?"
  )
    .bind(ip, haceMinutos(60))
    .first();
  if ((r?.n || 0) >= 10) throw new HttpError(429, 'Demasiados registros desde esta conexión. Intenta más tarde.');
}

export async function auditar(env, { negocio_id = null, usuario_id = null, accion, detalle = null, ip = null }) {
  await env.DB.prepare('INSERT INTO gp_auditoria (negocio_id, usuario_id, accion, detalle, ip) VALUES (?, ?, ?, ?, ?)')
    .bind(negocio_id, usuario_id, accion, detalle ? JSON.stringify(detalle).slice(0, 2000) : null, ip)
    .run();
}

// Ruta de inicio según el rol, para redirigir después del login.
export function inicioPara(usuario, negocio) {
  if (usuario.rol === 'superadmin') return '/admin/';
  if (usuario.rol === 'tecnico') return `/n/${negocio.slug}/tecnicos/`;
  return `/n/${negocio.slug}/`;
}
