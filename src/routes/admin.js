// Panel del administrador general: lista de negocios y suspensión.
import { json, leerJson, HttpError, ahoraIso, ipDe, leerCookie } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion, auditar, terminarVistas, cookieVista, COOKIE_VISTA, HORAS_VISTA } from '../lib/auth.js';
import { tokenAleatorio, sha256 } from '../lib/crypto.js';
import { hoyChile } from '../lib/fechas.js';
import { terminos, filtroOrdenes, filtroClientes } from '../lib/busqueda.js';
import { condicionEstado, ABIERTAS, COMPLETADAS } from './ordenes.js';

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
  const ce = condicionEstado(estado);
  if (ce) where.push(ce.sql), args.push(...ce.args);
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

// ---------- Tablero de todos los negocios ----------
export async function tablero(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const h = hoyChile();
  const ab = ABIERTAS.map(() => '?').join(',');
  const co = COMPLETADAS.map(() => '?').join(',');
  const { results: negocios } = await env.DB.prepare(
    `SELECT n.id, n.slug, n.nombre, n.comuna, n.estado,
            (SELECT u.nombre FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.rol = 'dueno' ORDER BY u.id LIMIT 1) AS dueno,
            (SELECT COUNT(*) FROM gp_usuarios u WHERE u.negocio_id = n.id AND u.activo = 1 AND u.es_tecnico = 1) AS tecnicos_activos,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.negocio_id = n.id AND o.estado IN (${ab})) AS abiertas,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.negocio_id = n.id AND o.estado = 'recibida') AS sin_asignar,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.negocio_id = n.id AND o.estado <> 'cancelada'
                AND substr(datetime(o.creado_en, ?), 1, 10) = ?) AS hoy,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.negocio_id = n.id AND o.estado IN (${co})
                AND substr(datetime(o.completada_en, ?), 1, 7) = ?) AS completadas_mes,
            (SELECT COALESCE(SUM(o.monto_final), 0) FROM gp_ordenes o WHERE o.negocio_id = n.id AND o.estado IN (${co})
                AND substr(datetime(o.completada_en, ?), 1, 7) = ?) AS ingresos_mes,
            (SELECT MAX(e.creado_en) FROM gp_orden_eventos e WHERE e.negocio_id = n.id) AS ultima_actividad
       FROM gp_negocios n ORDER BY n.nombre LIMIT 500`
  ).bind(...ABIERTAS, h.off, h.fecha, ...COMPLETADAS, h.off, h.mes, ...COMPLETADAS, h.off, h.mes).all();

  const { results: actividad } = await env.DB.prepare(
    `SELECT e.id, e.tipo, e.de_estado, e.a_estado, e.detalle, e.creado_en, o.id AS orden_id, o.numero,
            n.nombre AS negocio_nombre, u.nombre AS usuario_nombre
       FROM gp_orden_eventos e
       JOIN gp_ordenes o ON o.id = e.orden_id
       JOIN gp_negocios n ON n.id = o.negocio_id
       LEFT JOIN gp_usuarios u ON u.id = e.usuario_id
      ORDER BY e.id DESC LIMIT 12`
  ).all();

  const { results: entradas } = await env.DB.prepare(
    `SELECT v.id, v.creado_en, v.terminado_en, v.expira, n.nombre AS negocio_nombre, u.nombre AS dueno_nombre, a.nombre AS admin_nombre,
            (SELECT COUNT(*) FROM gp_auditoria x WHERE x.accion = 'vista.accion' AND x.negocio_id = v.negocio_id
                AND x.usuario_id = v.superadmin_id AND x.creado_en >= v.creado_en
                AND x.creado_en <= COALESCE(v.terminado_en, v.expira)) AS cambios
       FROM gp_vista_dueno v
       JOIN gp_negocios n ON n.id = v.negocio_id
       JOIN gp_usuarios u ON u.id = v.usuario_id
       JOIN gp_usuarios a ON a.id = v.superadmin_id
      ORDER BY v.id DESC LIMIT 10`
  ).all();

  const total = (k) => negocios.reduce((a, n) => a + Number(n[k] || 0), 0);
  return json({
    ok: true,
    fecha: h.fecha,
    mes: h.mes,
    totales: {
      negocios: negocios.length,
      activos: negocios.filter((n) => n.estado === 'activo').length,
      abiertas: total('abiertas'),
      sin_asignar: total('sin_asignar'),
      hoy: total('hoy'),
      completadas_mes: total('completadas_mes'),
      ingresos_mes: total('ingresos_mes'),
    },
    negocios,
    actividad,
    entradas,
  });
}

// ---------- Entrar como el dueño ----------
// El superadmin abre el panel de un negocio con los permisos de su dueño, sin su contraseña.
// Va en una cookie aparte (su propia sesión sigue igual), vence en 2 horas y cada entrada y cada cambio quedan registrados.
export async function entrarComoDueno(request, env, id) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const negocioId = validar.entero(id, 'negocio');
  const d = await env.DB.prepare(
    `SELECT u.id, u.nombre, n.slug, n.nombre AS negocio_nombre
       FROM gp_usuarios u JOIN gp_negocios n ON n.id = u.negocio_id
      WHERE u.negocio_id = ? AND u.rol = 'dueno' ORDER BY u.activo DESC, u.id LIMIT 1`
  ).bind(negocioId).first();
  if (!d) throw new HttpError(404, 'Ese negocio no tiene un dueño para entrar como él.');

  await terminarVistas(env, s.usuario.id);
  const token = tokenAleatorio(32);
  const expira = new Date(Date.now() + HORAS_VISTA * 3600000).toISOString();
  const r = await env.DB.prepare(
    'INSERT INTO gp_vista_dueno (token_hash, superadmin_id, negocio_id, usuario_id, expira, ip) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(await sha256(token), s.usuario.id, negocioId, d.id, expira, ipDe(request)).run();
  await auditar(env, {
    negocio_id: negocioId, usuario_id: s.usuario.id, accion: 'vista.entrar',
    detalle: { vista: r.meta.last_row_id, dueno: d.nombre }, ip: ipDe(request),
  });
  return json({ ok: true, redirect: `/n/${d.slug}/`, expira }, 200, { 'Set-Cookie': cookieVista(request, token) });
}

export async function salirDeVista(request, env) {
  const s = await exigirSesion(env, request, ['superadmin']);
  const token = leerCookie(request, COOKIE_VISTA);
  if (token) {
    const v = await env.DB.prepare('SELECT id, negocio_id FROM gp_vista_dueno WHERE token_hash = ? AND superadmin_id = ? AND terminado_en IS NULL')
      .bind(await sha256(token), s.usuario.id).first();
    if (v) await auditar(env, { negocio_id: v.negocio_id, usuario_id: s.usuario.id, accion: 'vista.salir', detalle: { vista: v.id }, ip: ipDe(request) });
  }
  await terminarVistas(env, s.usuario.id);
  return json({ ok: true, redirect: '/admin/' }, 200, { 'Set-Cookie': cookieVista(request, '') });
}
