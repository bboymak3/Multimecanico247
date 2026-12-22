// Panel del administrador general: lista de negocios y suspensión.
import { json, leerJson, HttpError, ahoraIso, ipDe } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar } from '../lib/auth.js';
import { terminos, filtroOrdenes, filtroClientes } from '../lib/busqueda.js';
import { ESTADOS, ABIERTAS } from './ordenes.js';

export async function listarNegocios(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const { results } = await env.DB.prepare(
    `SELECT n.id, n.slug, n.nombre, n.telefono, n.comuna, n.estado, n.creado_en,
            (SELECT COUNT(*) FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.activo = 1) AS usuarios_activos,
            (SELECT COUNT(*) FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.activo = 1 AND u.es_tecnico = 1) AS tecnicos_activos,
            (SELECT u.nombre FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.rol = 'dueno' ORDER BY u.id LIMIT 1) AS dueno,
            (SELECT u.telefono FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.rol = 'dueno' ORDER BY u.id LIMIT 1) AS dueno_telefono,
            (SELECT u.email FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.rol = 'dueno' ORDER BY u.id LIMIT 1) AS dueno_email
       FROM gp_negocios n ORDER BY n.id DESC LIMIT 500`
  ).all();
  return json({ ok: true, negocios: results });
}

export async function cambiarEstado(request, env, id) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const negocioId = validar.entero(id, 'negocio');
  const d = await leerJson(request);
  const estado = validar.enumeracion(d.estado, ['activo', 'suspendido'], 'estado');
  const r = await env.DB.prepare('UPDATE gp_negocios SET estado = ?, actualizado_en = ? WHERE id = ?').bind(estado, ahoraIso(), negocioId).run();
  if (r.meta.changes !== 1) throw new HttpError(404, 'Negocio no encontrado.');
  if (estado === 'suspendido') {
    await env.DB.prepare('DELETE FROM gp_sesiones WHERE negocio_id = ?').bind(negocioId).run();
  }
  await auditar(env, { negocio_id: negocioId, usuario_id: s.usuario.id, accion: `negocio.${estado}`, ip: ipDe(request) });
  return json({ ok: true });
}

// ---------- Vista general de solo lectura: órdenes, clientes y técnicos de todos los negocios ----------

const enteroOpcional = (v, campo) => (v ? validar.entero(v, campo) : null);

export async function listarTecnicos(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.nombre, u.activo, u.negocio_id, n.nombre AS negocio_nombre
       FROM gp_usuarios u JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE u.es_tecnico = 1 ORDER BY n.nombre, u.nombre LIMIT 1000`
  ).all();
  return json({ ok: true, tecnicos: results });
}

export async function listarOrdenes(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const p = new URL(request.url).searchParams;
  const negocioId = enteroOpcional(p.get('negocio_id'), 'el negocio');
  const tecnicoId = enteroOpcional(p.get('tecnico_id'), 'el técnico');
  const estado = p.get('estado') || 'todas';
  const where = ['1 = 1'];
  const args = [];
  if (negocioId) where.push('o.negocio_id = ?'), args.push(negocioId);
  if (tecnicoId) where.push('o.tecnico_id = ?'), args.push(tecnicoId);
  if (estado === 'abiertas') where.push(`o.estado IN (${ABIERTAS.map(() => '?').join(',')})`), args.push(...ABIERTAS);
  else if (estado !== 'todas') where.push('o.estado = ?'), args.push(validar.enumeracion(estado, ESTADOS, 'el estado'));
  const t = terminos(p.get('q'));
  if (t.q) {
    const f = filtroOrdenes(t);
    where.push(f.sql), args.push(...f.args);
  }
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.numero, o.estado, o.origen, o.creado_en, o.completada_en, o.monto_estimado, o.monto_final, o.estado_pago,
            o.negocio_id, n.nombre AS negocio_nombre, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
            v.patente, v.marca, v.modelo, v.anio, u.nombre AS tecnico_nombre
       FROM gp_ordenes o
       JOIN gp_negocios n ON n.id = o.negocio_id
       JOIN gp_clientes c ON c.id = o.cliente_id
       LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
       LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id
      WHERE ${where.join(' AND ')}
      ORDER BY o.id DESC LIMIT 300`
  ).bind(...args).all();
  return json({ ok: true, ordenes: results });
}

export async function listarClientes(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const p = new URL(request.url).searchParams;
  const negocioId = enteroOpcional(p.get('negocio_id'), 'el negocio');
  const f = filtroClientes(terminos(p.get('q')));
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.nombre, c.telefono, c.comuna, c.negocio_id, n.nombre AS negocio_nombre,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.cliente_id = c.id) AS ordenes,
            (SELECT group_concat(v.patente, ', ') FROM gp_vehiculos v WHERE v.cliente_id = c.id) AS patentes
       FROM gp_clientes c JOIN gp_negocios n ON n.id = c.negocio_id
      WHERE (? IS NULL OR c.negocio_id = ?) AND ${f.sql}
      ORDER BY c.id DESC LIMIT 300`
  ).bind(negocioId, negocioId, ...f.args).all();
  return json({ ok: true, clientes: results });
}
