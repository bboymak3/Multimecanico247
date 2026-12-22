// Inicio y cierre de sesión.
import { json, leerJson, HttpError, ipDe, ahoraIso } from '../lib/http.js';
import { verificarPassword, verificarFicticio } from '../lib/crypto.js';
import { validar } from '../lib/validar.js';
import {
  crearSesion, cerrarSesion, cookieBorrada, cookieVista, leerSesion, revisarLimiteLogin, registrarIntento, inicioPara, auditar,
} from '../lib/auth.js';

// El usuario escribe su email o su celular.
function normalizarIdentidad(valor) {
  const v = String(valor || '').trim();
  if (!v) throw new HttpError(400, 'Escribe tu email o celular.', { campo: 'usuario' });
  if (v.includes('@')) return { tipo: 'email', valor: validar.email(v, 'email') };
  return { tipo: 'telefono', valor: validar.telefono(v, 'celular') };
}

export async function login(request, env) {
  const data = await leerJson(request);
  const ident = normalizarIdentidad(data.usuario);
  const password = typeof data.password === 'string' ? data.password : '';
  if (!password) throw new HttpError(400, 'Escribe tu contraseña.', { campo: 'password' });
  const ip = ipDe(request);

  await revisarLimiteLogin(env, ident.valor, ip);

  const columna = ident.tipo === 'email' ? 'u.email' : 'u.telefono';
  const u = await env.DB.prepare(
    `SELECT u.id, u.negocio_id, u.nombre, u.rol, u.password_hash, u.activo, n.slug, n.estado AS negocio_estado
       FROM gp_usuarios u LEFT JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE ${columna} = ?`
  )
    .bind(ident.valor)
    .first();

  const ok = u ? await verificarPassword(password, u.password_hash) : await verificarFicticio(password);
  if (!ok) {
    await registrarIntento(env, ident.valor, ip, false);
    throw new HttpError(401, 'Email, celular o contraseña incorrectos.');
  }
  if (u.activo !== 1) {
    await registrarIntento(env, ident.valor, ip, false);
    throw new HttpError(403, 'Tu acceso está desactivado. Habla con el dueño del negocio.');
  }
  if (u.rol !== 'superadmin' && u.negocio_estado !== 'activo') {
    throw new HttpError(403, 'Este negocio está suspendido.');
  }

  await registrarIntento(env, ident.valor, ip, true);
  await env.DB.prepare('UPDATE gp_usuarios SET ultimo_login = ? WHERE id = ?').bind(ahoraIso(), u.id).run();
  const cookie = await crearSesion(env, request, u);
  await auditar(env, { negocio_id: u.negocio_id, usuario_id: u.id, accion: 'auth.login', ip });

  return json(
    { ok: true, redirect: inicioPara(u, { slug: u.slug }), usuario: { nombre: u.nombre, rol: u.rol } },
    200,
    { 'Set-Cookie': cookie }
  );
}

export async function logout(request, env) {
  await cerrarSesion(env, request);
  const r = json({ ok: true, redirect: '/login/' }, 200, { 'Set-Cookie': cookieBorrada(request) });
  r.headers.append('Set-Cookie', cookieVista(request, ''));
  return r;
}

export async function yo(request, env) {
  const s = await leerSesion(env, request);
  if (!s) throw new HttpError(401, 'Inicia sesión para continuar.');
  return json({ ok: true, usuario: s.usuario, negocio: s.negocio, inicio: inicioPara(s.usuario, s.negocio || {}), vista: datosVista(s) });
}

// Lo que la pantalla necesita para mostrar la franja "Estás viendo como…".
export function datosVista(s) {
  return s.vista ? { negocio: s.negocio.nombre, expira: s.vista.expira } : null;
}
