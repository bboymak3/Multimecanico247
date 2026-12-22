// Panel del administrador general: lista de negocios y suspensión.
import { json, leerJson, HttpError, ahoraIso, ipDe } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar } from '../lib/auth.js';

export async function listarNegocios(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const { results } = await env.DB.prepare(
    `SELECT n.id, n.slug, n.nombre, n.telefono, n.comuna, n.estado, n.creado_en,
            (SELECT COUNT(*) FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.activo = 1) AS usuarios_activos,
            (SELECT COUNT(*) FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.activo = 1 AND u.es_tecnico = 1) AS tecnicos_activos,
            (SELECT u.nombre FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.rol = 'dueno' ORDER BY u.id LIMIT 1) AS dueno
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
