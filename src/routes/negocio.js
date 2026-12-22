// Datos del negocio, su equipo y la regla de asignación. Todo filtrado por el negocio de la sesión.
import { json, leerJson, HttpError, ahoraIso, ipDe } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar } from '../lib/auth.js';
import { porcentajes } from './finanzas.js';

function links(origen, slug) {
  return {
    panel: `${origen}/n/${slug}/`,
    tecnicos: `${origen}/n/${slug}/tecnicos/`,
    orden_express: `${origen}/n/${slug}/orden-express/`,
  };
}

// Regla pedida: 1 técnico activo → asignación automática; 2 o más → manual; 0 → sin asignar.
export async function reglaAsignacion(env, negocioId) {
  const r = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM gp_usuarios WHERE negocio_id = ? AND activo = 1 AND es_tecnico = 1'
  )
    .bind(negocioId)
    .first();
  const n = r?.n || 0;
  return { tecnicos_activos: n, modo: n === 0 ? 'sin_tecnicos' : n === 1 ? 'automatica' : 'manual' };
}

export async function ver(request, env) {
  const s = await exigirSesion(env, request, ['dueno', 'operador']);
  const n = await env.DB.prepare(
    'SELECT id, slug, nombre, rut, telefono, email, direccion, comuna, whatsapp, color_primario, estado, creado_en FROM gp_negocios WHERE id = ?'
  )
    .bind(s.negocio.id)
    .first();
  return json({
    ok: true,
    negocio: n,
    links: links(new URL(request.url).origin, n.slug),
    asignacion: await reglaAsignacion(env, s.negocio.id),
    usuario: s.usuario,
  });
}

export async function actualizar(request, env) {
  const s = await exigirSesion(env, request, ['dueno']);
  const d = await leerJson(request);
  const campos = {
    nombre: validar.texto(d.nombre, 'el nombre del negocio', { min: 2, max: 80 }),
    rut: validar.rut(d.rut, 'el RUT del negocio'),
    telefono: validar.telefono(d.telefono, 'el teléfono del negocio'),
    email: validar.email(d.email, 'el email del negocio', { opcional: true }),
    direccion: validar.texto(d.direccion, 'la dirección', { max: 160, opcional: true }),
    comuna: validar.texto(d.comuna, 'la comuna', { max: 60, opcional: true }),
    whatsapp: validar.telefono(d.whatsapp, 'el WhatsApp del negocio', { opcional: true }),
    color_primario: validar.color(d.color_primario) || '#a80000',
  };
  await env.DB.prepare(
    `UPDATE gp_negocios SET nombre = ?, rut = ?, telefono = ?, email = ?, direccion = ?, comuna = ?, whatsapp = ?, color_primario = ?, actualizado_en = ?
      WHERE id = ?`
  )
    .bind(campos.nombre, campos.rut, campos.telefono, campos.email, campos.direccion, campos.comuna, campos.whatsapp || campos.telefono, campos.color_primario, ahoraIso(), s.negocio.id)
    .run();
  await auditar(env, { negocio_id: s.negocio.id, usuario_id: s.usuario.id, accion: 'negocio.actualizar', ip: ipDe(request) });
  return ver(request, env);
}

export async function listarUsuarios(request, env) {
  const s = await exigirSesion(env, request, ['dueno', 'operador']);
  const { results } = await env.DB.prepare(
    `SELECT id, nombre, telefono, email, rol, es_tecnico, activo, comision_porcentaje, ultimo_login, creado_en
       FROM gp_usuarios WHERE negocio_id = ? ORDER BY rol = 'dueno' DESC, nombre`
  )
    .bind(s.negocio.id)
    .all();
  const pct = await porcentajes(env, s.negocio.id);
  const usuarios = results.map((u) => ({ ...u, comision_efectiva: pct(u.id, u.comision_porcentaje), trabaja_solo: u.id === pct.solo }));
  return json({ ok: true, usuarios, asignacion: await reglaAsignacion(env, s.negocio.id) });
}

export async function actualizarUsuario(request, env, id) {
  const s = await exigirSesion(env, request, ['dueno']);
  const usuarioId = validar.entero(id, 'usuario');
  const d = await leerJson(request);
  const u = await env.DB.prepare('SELECT id, rol, activo, es_tecnico FROM gp_usuarios WHERE id = ? AND negocio_id = ?')
    .bind(usuarioId, s.negocio.id)
    .first();
  if (!u) throw new HttpError(404, 'Usuario no encontrado.');

  const esYo = u.id === s.usuario.id;
  const cambios = {};
  if (d.activo !== undefined) {
    if (esYo) throw new HttpError(400, 'No puedes desactivar tu propio acceso.');
    cambios.activo = d.activo ? 1 : 0;
  }
  if (d.es_tecnico !== undefined) cambios.es_tecnico = d.es_tecnico ? 1 : 0;
  if (d.comision_porcentaje !== undefined) {
    const c = Number(d.comision_porcentaje);
    if (!Number.isFinite(c) || c < 0 || c > 100) throw new HttpError(400, 'La comisión debe estar entre 0 y 100 %.', { campo: 'comision_porcentaje' });
    cambios.comision_porcentaje = Math.round(c * 10) / 10;
  }
  if (d.rol !== undefined) {
    if (esYo || u.rol === 'dueno') throw new HttpError(400, 'El rol del dueño no se puede cambiar.');
    cambios.rol = validar.enumeracion(d.rol, ['tecnico', 'operador'], 'rol');
  }
  if (Object.keys(cambios).length === 0) throw new HttpError(400, 'No hay cambios.');

  const sets = Object.keys(cambios).map((k) => `${k} = ?`); // claves fijas de la lista de arriba
  await env.DB.prepare(`UPDATE gp_usuarios SET ${sets.join(', ')}, actualizado_en = ? WHERE id = ? AND negocio_id = ?`)
    .bind(...Object.values(cambios), ahoraIso(), usuarioId, s.negocio.id)
    .run();

  if (esYo && cambios.es_tecnico !== undefined) {
    await env.DB.prepare(
      `INSERT INTO gp_config (negocio_id, clave, valor, actualizado_en) VALUES (?, 'dueno_cuenta_como_tecnico', ?, ?)
       ON CONFLICT(negocio_id, clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`
    )
      .bind(s.negocio.id, String(cambios.es_tecnico), ahoraIso())
      .run();
  }
  if (cambios.activo === 0) {
    await env.DB.prepare('DELETE FROM gp_sesiones WHERE usuario_id = ?').bind(usuarioId).run();
  }
  await auditar(env, { negocio_id: s.negocio.id, usuario_id: s.usuario.id, accion: 'usuario.actualizar', detalle: { id: usuarioId, ...cambios }, ip: ipDe(request) });
  return listarUsuarios(request, env);
}

// Datos públicos mínimos de un negocio (para la página de Orden Express).
export async function publico(request, env, slug) {
  let s;
  try {
    s = validar.slug(slug);
  } catch {
    throw new HttpError(404, 'Negocio no encontrado.');
  }
  const n = await env.DB.prepare("SELECT nombre, color_primario, COALESCE(whatsapp, telefono) AS whatsapp FROM gp_negocios WHERE slug = ? AND estado = 'activo'").bind(s).first();
  if (!n) throw new HttpError(404, 'Negocio no encontrado.');
  return json({ ok: true, negocio: n });
}
