// Utilidades HTTP: respuestas JSON, errores, cookies y cabeceras de seguridad.

export class HttpError extends Error {
  constructor(status, mensaje, extra = {}) {
    super(mensaje);
    this.status = status;
    this.extra = extra;
  }
}

const SEGURIDAD = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
};

export const CSP =
  "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org; style-src 'self'; script-src 'self'; " +
  "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SEGURIDAD,
      ...headers,
    },
  });
}

export function errorJson(err) {
  if (err instanceof HttpError) {
    return json({ ok: false, error: err.message, ...err.extra }, err.status);
  }
  // Nunca se devuelve el mensaje interno al navegador.
  console.error('Error interno:', err && err.stack ? err.stack : err);
  return json({ ok: false, error: 'Error interno. Intenta de nuevo.' }, 500);
}

export function conSeguridad(response, { html = false } = {}) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(SEGURIDAD)) r.headers.set(k, v);
  if (html) {
    r.headers.set('Content-Security-Policy', CSP);
    r.headers.set('Cache-Control', 'no-store');
  }
  return r;
}

export async function leerJson(request, maxBytes = 64 * 1024) {
  const tipo = request.headers.get('Content-Type') || '';
  if (!tipo.toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Se esperaba JSON.');
  }
  const largo = Number(request.headers.get('Content-Length') || 0);
  if (largo > maxBytes) throw new HttpError(413, 'Solicitud demasiado grande.');
  const texto = await request.text();
  if (texto.length > maxBytes) throw new HttpError(413, 'Solicitud demasiado grande.');
  try {
    const data = JSON.parse(texto || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('no es objeto');
    return data;
  } catch {
    throw new HttpError(400, 'JSON inválido.');
  }
}

export function leerCookie(request, nombre) {
  const raw = request.headers.get('Cookie') || '';
  for (const parte of raw.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nombre) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

export function cookieSesion(nombre, valor, { maxAge, segura }) {
  const partes = [`${nombre}=${encodeURIComponent(valor)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (segura) partes.push('Secure');
  return partes.join('; ');
}

export function ipDe(request) {
  return request.headers.get('CF-Connecting-IP') || 'local';
}

// Protección CSRF: toda escritura debe venir del mismo origen.
export function exigirMismoOrigen(request) {
  const m = request.method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return;
  const origen = request.headers.get('Origin');
  const host = new URL(request.url).origin;
  if (!origen || origen !== host) throw new HttpError(403, 'Origen no permitido.');
}

export function ahoraIso() {
  return new Date().toISOString();
}

export function enDias(dias) {
  return new Date(Date.now() + dias * 86400000).toISOString();
}

export function haceMinutos(min) {
  return new Date(Date.now() - min * 60000).toISOString();
}
