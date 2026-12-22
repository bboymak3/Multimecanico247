// Invitaciones de un solo uso.
//  - El administrador general invita a técnicos para que registren su negocio.
//  - El dueño invita a técnicos u operadores para sumarlos a su negocio.
import { json, leerJson, HttpError, enDias, ahoraIso, ipDe } from '../lib/http.js';
import { tokenAleatorio, sha256 } from '../lib/crypto.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar } from '../lib/auth.js';

function estadoInvitacion(i, ahora) {
  if (i.revocada_en) return 'revocada';
  if (i.usada_en) return 'usada';
  if (i.expira <= ahora) return 'vencida';
  return 'pendiente';
}

async function crear(env, request, { tipo, negocio_id = null, rol = null, nota, dias, creado_por }) {
  const token = tokenAleatorio(24);
  const expira = enDias(dias);
  const r = await env.DB.prepare(
    'INSERT INTO gp_invitaciones (token_hash, tipo, negocio_id, rol, nota, creado_por, expira) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(await sha256(token), tipo, negocio_id, rol, nota, creado_por, expira)
    .run();
  const link = `${new URL(request.url).origin}/registro/?inv=${token}`;
  await auditar(env, { negocio_id, usuario_id: creado_por, accion: `invitacion.crear.${tipo}`, detalle: { id: r.meta.last_row_id, rol }, ip: ipDe(request) });
  // El link completo se muestra una sola vez; en la base solo queda su hash.
  return { id: r.meta.last_row_id, link, expira };
}

function leerDias(v) {
  const d = v === undefined ? 7 : Number(v);
  if (!Number.isInteger(d) || d < 1 || d > 30) throw new HttpError(400, 'La invitación puede durar de 1 a 30 días.', { campo: 'dias' });
  return d;
}

// ---- Administrador general ----

export async function adminCrear(request, env) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const data = await leerJson(request);
  const nota = validar.texto(data.nota, 'nota', { max: 120, opcional: true });
  const inv = await crear(env, request, { tipo: 'negocio', nota, dias: leerDias(data.dias), creado_por: s.usuario.id });
  return json({ ok: true, invitacion: inv }, 201);
}

export async function adminListar(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.nota, i.expira, i.usada_en, i.revocada_en, i.creado_en, n.nombre AS negocio_creado
       FROM gp_invitaciones i
       LEFT JOIN gp_usuarios u ON u.id = i.usada_por
       LEFT JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE i.tipo = 'negocio'
      ORDER BY i.id DESC LIMIT 100`
  ).all();
  const ahora = ahoraIso();
  return json({ ok: true, invitaciones: results.map((i) => ({ ...i, estado: estadoInvitacion(i, ahora) })) });
}

export async function adminRevocar(request, env, id) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const r = await env.DB.prepare(
    "UPDATE gp_invitaciones SET revocada_en = ? WHERE id = ? AND tipo = 'negocio' AND usada_en IS NULL AND revocada_en IS NULL"
  )
    .bind(ahoraIso(), validar.entero(id, 'invitación'))
    .run();
  if (r.meta.changes !== 1) throw new HttpError(404, 'La invitación no existe o ya no está pendiente.');
  await auditar(env, { usuario_id: s.usuario.id, accion: 'invitacion.revocar', detalle: { id }, ip: ipDe(request) });
  return json({ ok: true });
}

// ---- Dueño del negocio ----

export async function negocioCrear(request, env) {
  const s = await exigirSesion(env, request, ['dueno']);
  const data = await leerJson(request);
  const rol = validar.enumeracion(data.rol, ['tecnico', 'operador'], 'rol');
  const nota = validar.texto(data.nota, 'nota', { max: 120, opcional: true });
  const inv = await crear(env, request, {
    tipo: 'usuario', negocio_id: s.negocio.id, rol, nota, dias: leerDias(data.dias), creado_por: s.usuario.id,
  });
  return json({ ok: true, invitacion: inv }, 201);
}

export async function negocioListar(request, env) {
  const s = await exigirSesion(env, request, ['dueno']);
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.rol, i.nota, i.expira, i.usada_en, i.revocada_en, i.creado_en, u.nombre AS usada_por_nombre
       FROM gp_invitaciones i LEFT JOIN gp_usuarios u ON u.id = i.usada_por
      WHERE i.tipo = 'usuario' AND i.negocio_id = ?
      ORDER BY i.id DESC LIMIT 100`
  )
    .bind(s.negocio.id)
    .all();
  const ahora = ahoraIso();
  return json({ ok: true, invitaciones: results.map((i) => ({ ...i, estado: estadoInvitacion(i, ahora) })) });
}

export async function negocioRevocar(request, env, id) {
  const s = await exigirSesion(env, request, ['dueno']);
  const r = await env.DB.prepare(
    "UPDATE gp_invitaciones SET revocada_en = ? WHERE id = ? AND negocio_id = ? AND tipo = 'usuario' AND usada_en IS NULL AND revocada_en IS NULL"
  )
    .bind(ahoraIso(), validar.entero(id, 'invitación'), s.negocio.id)
    .run();
  if (r.meta.changes !== 1) throw new HttpError(404, 'La invitación no existe o ya no está pendiente.');
  await auditar(env, { negocio_id: s.negocio.id, usuario_id: s.usuario.id, accion: 'invitacion.revocar', detalle: { id }, ip: ipDe(request) });
  return json({ ok: true });
}

// Busca una invitación vigente por su token (usado por el registro).
export async function buscarVigente(env, token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 64) return null;
  return env.DB.prepare(
    `SELECT i.*, n.nombre AS negocio_nombre, n.estado AS negocio_estado
       FROM gp_invitaciones i LEFT JOIN gp_negocios n ON n.id = i.negocio_id
      WHERE i.token_hash = ? AND i.usada_en IS NULL AND i.revocada_en IS NULL AND i.expira > ?`
  )
    .bind(await sha256(token), ahoraIso())
    .first();
}
