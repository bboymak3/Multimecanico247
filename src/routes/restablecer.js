// Cambio de contraseña con un link de un solo uso que crea el administrador general.
// En la base solo queda el hash del link; la contraseña nueva la elige la persona y se guarda cifrada.
import { json, leerJson, HttpError, ahoraIso, ipDe } from '../lib/http.js';
import { tokenAleatorio, sha256, hashPassword } from '../lib/crypto.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar } from '../lib/auth.js';

const HORAS_VIGENCIA = 2;
const INVALIDO = 'Este link para cambiar la contraseña no es válido, ya se usó o venció. Pide uno nuevo.';

// El administrador general crea el link para el dueño de un negocio. Anula los links anteriores sin usar.
export async function crearParaDueno(request, env, id) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const negocioId = validar.entero(id, 'el negocio');
  const dueno = await env.DB.prepare(
    `SELECT u.id, u.nombre, u.telefono, u.email, n.nombre AS negocio_nombre
       FROM gp_usuarios u JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE u.negocio_id = ? AND u.rol = 'dueno' ORDER BY u.id LIMIT 1`
  ).bind(negocioId).first();
  if (!dueno) throw new HttpError(404, 'Ese negocio no tiene dueño registrado.');
  const token = tokenAleatorio(24);
  const ahora = ahoraIso();
  const expira = new Date(Date.now() + HORAS_VIGENCIA * 3600000).toISOString();
  await env.DB.batch([
    env.DB.prepare('UPDATE gp_restablecer SET usado_en = ? WHERE usuario_id = ? AND usado_en IS NULL').bind(ahora, dueno.id),
    env.DB.prepare('INSERT INTO gp_restablecer (usuario_id, token_hash, expira, creado_por) VALUES (?, ?, ?, ?)')
      .bind(dueno.id, await sha256(token), expira, s.usuario.id),
  ]);
  await auditar(env, { negocio_id: negocioId, usuario_id: s.usuario.id, accion: 'restablecer.crear', detalle: { para: dueno.id }, ip: ipDe(request) });
  return json({
    ok: true,
    link: `${new URL(request.url).origin}/restablecer/?t=${token}`,
    expira,
    dueno: { nombre: dueno.nombre, telefono: dueno.telefono, email: dueno.email },
  }, 201);
}

async function vigente(env, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 64) return null;
  return env.DB.prepare(
    `SELECT r.id, r.usuario_id, u.nombre, n.nombre AS negocio_nombre
       FROM gp_restablecer r JOIN gp_usuarios u ON u.id = r.usuario_id LEFT JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE r.token_hash = ? AND r.usado_en IS NULL AND r.expira > ? AND u.activo = 1`
  ).bind(await sha256(token), ahoraIso()).first();
}

// Lo que ve la página antes de elegir la contraseña: solo el primer nombre y el negocio.
export async function ver(request, env) {
  const r = await vigente(env, new URL(request.url).searchParams.get('t'));
  if (!r) throw new HttpError(404, INVALIDO);
  return json({ ok: true, nombre: String(r.nombre).split(' ')[0], negocio: r.negocio_nombre || null });
}

export async function cambiar(request, env) {
  const d = await leerJson(request);
  const password = validar.password(d.password);
  const r = await vigente(env, d.t);
  if (!r) throw new HttpError(404, INVALIDO);
  const ahora = ahoraIso();
  const hash = await hashPassword(password);
  // El link se marca usado en el mismo paso: si se envía dos veces, solo cuenta la primera.
  const res = await env.DB.batch([
    env.DB.prepare('UPDATE gp_restablecer SET usado_en = ? WHERE id = ? AND usado_en IS NULL AND expira > ?').bind(ahora, r.id, ahora),
    env.DB.prepare(
      `UPDATE gp_usuarios SET password_hash = ?, actualizado_en = ?
        WHERE id = ? AND EXISTS (SELECT 1 FROM gp_restablecer WHERE id = ? AND usado_en = ?)`
    ).bind(hash, ahora, r.usuario_id, r.id, ahora),
    // Se cierran todas sus sesiones abiertas.
    env.DB.prepare('DELETE FROM gp_sesiones WHERE usuario_id = ? AND EXISTS (SELECT 1 FROM gp_restablecer WHERE id = ? AND usado_en = ?)')
      .bind(r.usuario_id, r.id, ahora),
  ]);
  if (!res[0].meta.changes) throw new HttpError(404, INVALIDO);
  await auditar(env, { usuario_id: r.usuario_id, accion: 'restablecer.usar', ip: ipDe(request) });
  return json({ ok: true, redirect: '/login/' });
}
