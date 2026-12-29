// Solicitudes Express globales, del lado de los técnicos.
// - Listar las solicitudes abiertas (todos los negocios ven las mismas; gana el primero que acepta).
// - Aceptar: una sola transacción decide el ganador; nunca quedan dos órdenes para la misma solicitud.
// - Suscripciones push de cada usuario (varios teléfonos por usuario).
// Antes de aceptar, el técnico solo ve la comuna y el vehículo: la dirección y el
// celular del cliente quedan en la orden que se crea para el ganador.
import { json, HttpError, ahoraIso, leerJson } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion } from '../lib/auth.js';
import { insertarOrden, tecnicoUnico } from './ordenes.js';
import { obtenerOCrearCliente, PERSONAL } from './clientes.js';
import { notificarTomada, clavesVapid } from '../lib/push.js';

// Vence las solicitudes que nadie aceptó a tiempo. Se llama al consultarlas
// (app de técnicos, seguimiento del cliente, aceptar y el cron): sin depender de
// un cron propio, la lista y el seguimiento siempre ven el estado real.
export async function expirarVencidas(env) {
  const ahora = ahoraIso();
  const r = await env.DB.prepare(
    "UPDATE gp_solicitudes SET estado = 'expirada' WHERE estado IN ('recibida', 'notificada') AND expira_en < ?"
  ).bind(ahora).run();
  if (!r.meta.changes) return 0;
  await env.DB.prepare(
    "INSERT INTO gp_solicitud_eventos (solicitud_id, evento, detalle) SELECT id, 'expirada', 'Ningún técnico la aceptó a tiempo' FROM gp_solicitudes WHERE estado = 'expirada' AND id NOT IN (SELECT solicitud_id FROM gp_solicitud_eventos WHERE evento = 'expirada')"
  ).run();
  return r.meta.changes;
}

// Solo usuarios de un negocio activo que trabajan en terreno (técnicos) o lo administran
// (dueño u operador). El administrador general no tiene negocio, así que no participa.
const NEGOCIOS_SIN_SOLICITUDES_APP = new Set(['tapizado-de-volantes']);

function exigirTrabajador(s) {
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  if (NEGOCIOS_SIN_SOLICITUDES_APP.has(String(s.negocio.slug || '').toLowerCase())) {
    throw new HttpError(403, 'Este negocio no participa en solicitudes de la app.');
  }
  if (!s.usuario.es_tecnico && !PERSONAL.includes(s.usuario.rol)) {
    throw new HttpError(403, 'No tienes permiso para esta acción.');
  }
}

// GET /api/v1/tecnicos/solicitudes — abiertas para aceptar. Sin dirección ni celular.
export async function listar(request, env) {
  const s = await exigirSesion(env, request);
  exigirTrabajador(s);
  await expirarVencidas(env);
  const r = await env.DB.prepare(`
    SELECT s.id, s.codigo, s.patente, s.marca, s.modelo, s.anio, s.comuna, s.tipo_servicio,
           s.problema, s.urgencia, s.creado_en, s.expira_en,
           (SELECT COUNT(*) FROM gp_push_subs WHERE usuario_id = ?) AS mis_dispositivos
      FROM gp_solicitudes s
     WHERE s.estado IN ('recibida', 'notificada')
     ORDER BY s.urgencia DESC, s.id DESC LIMIT 50`
  ).bind(s.usuario.id).all();
  return json({ ok: true, solicitudes: r.results });
}

// POST /api/v1/tecnicos/solicitudes/:id/aceptar — el primero que acepta se queda con la orden.
export async function aceptar(request, env, id) {
  const s = await exigirSesion(env, request);
  exigirTrabajador(s);
  const sid = validar.entero(id, 'la solicitud');
  await expirarVencidas(env);

  const s0 = await env.DB.prepare('SELECT * FROM gp_solicitudes WHERE id = ?').bind(sid).first();
  if (!s0 || ['aceptada'].includes(s0.estado)) {
    throw new HttpError(409, 'Otro técnico ya tomó esta solicitud.');
  }
  if (!['recibida', 'notificada'].includes(s0.estado)) {
    throw new HttpError(409, 'Esta solicitud ya no está disponible.');
  }

  // La carrera se decide aquí: solo un UPDATE condicional gana, aunque varios acepten a la vez.
  const res = await env.DB.prepare(
    `UPDATE gp_solicitudes SET estado = 'aceptada', negocio_id = ?, usuario_id = ?, aceptada_en = ?
      WHERE id = ? AND estado IN ('recibida', 'notificada')`
  ).bind(s.negocio.id, s.usuario.id, ahoraIso(), sid).run();
  if (!res.meta.changes) throw new HttpError(409, 'Otro técnico ya tomó esta solicitud.');

  // A partir de aquí la solicitud es del técnico que ganó. Si algo falla al crear la orden,
  // la solicitud vuelve a estar disponible.
  try {
    const telefono = s0.telefono;
    const cliente = await obtenerOCrearCliente(env, s.negocio.id, {
      nombre: s0.nombre || `Cliente ${telefono.slice(-4)}`,
      telefono,
      email: s0.email, rut: null, direccion: s0.direccion, comuna: s0.comuna, notas: null,
    });

    let vehiculo = await env.DB.prepare('SELECT id, cliente_id FROM gp_vehiculos WHERE negocio_id = ? AND patente = ?')
      .bind(s.negocio.id, s0.patente).first();
    if (!vehiculo) {
      vehiculo = await env.DB.prepare(
        'INSERT INTO gp_vehiculos (negocio_id, cliente_id, patente, marca, modelo, anio) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, cliente_id'
      ).bind(s.negocio.id, cliente.id, s0.patente, s0.marca, s0.modelo, s0.anio).first();
    }

    // El técnico que acepta se queda con la orden. Si la acepta el dueño u operador,
    // se aplica la regla del negocio: un solo técnico activo se asigna solo; si hay más, queda sin asignar.
    const tecnico = s.usuario.es_tecnico
      ? { id: s.usuario.id, nombre: s.usuario.nombre }
      : await tecnicoUnico(env, s.negocio.id);

    const origen = new URL(request.url).origin;
    const orden = await insertarOrden(env, {
      negocioId: s.negocio.id, clienteId: cliente.id, vehiculoId: vehiculo.id, tecnico,
      origen: 'express',
      problema: [s0.tipo_servicio, s0.problema].filter(Boolean).join(': ') || 'Sin descripción del cliente',
      direccion: s0.direccion, comuna: s0.comuna, fecha: null, tipo: s0.urgencia ? 'urgencia' : 'domicilio',
      ubicacion: s0.lat != null && s0.lng != null ? { lat: s0.lat, lng: s0.lng } : null,
      creadoPor: s.usuario.id,
      detalleCreada: ['Solicitud global del directorio', s0.urgencia ? 'marcada como URGENTE por el cliente' : null,
        s0.codigo ? `código ${s0.codigo}` : null].filter(Boolean).join('. '),
    });

    await env.DB.batch([
      env.DB.prepare('UPDATE gp_solicitudes SET orden_id = ? WHERE id = ?').bind(orden.id, sid),
      env.DB.prepare("INSERT INTO gp_solicitud_eventos (solicitud_id, evento, usuario_id, detalle) VALUES (?, 'aceptada', ?, ?)")
        .bind(sid, s.usuario.id, `Orden #${orden.numero} de ${s.negocio.nombre}`),
      env.DB.prepare("INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, a_estado, detalle) VALUES (?, ?, ?, 'nota', ?, ?)")
        .bind(s.negocio.id, orden.id, s.usuario.id, 'asignada', `Nace de la solicitud global ${s0.codigo} del directorio`),
    ]);

    // Aviso al resto: la solicitud ya tiene dueño, para que nadie intente en vano.
    notificarTomada(env, s0, s.usuario.id, s.negocio.nombre)
      .catch((e) => console.error('No se pudo avisar a los demás:', e && e.message));

    return json({
      ok: true,
      codigo: s0.codigo,
      orden: {
        numero: orden.numero,
        app: s.usuario.rol === 'tecnico'
          ? `/n/${s.negocio.slug}/tecnicos/?orden=${orden.id}`
          : `/n/${s.negocio.slug}/?vista=trabajo&orden=${orden.id}`,
        seguimiento: `${origen}/n/${s.negocio.slug}/seguimiento/${orden.token_seguimiento}/`,
        seguimiento_cliente: `${origen}/seguimiento/?codigo=${encodeURIComponent(s0.codigo)}`,
        cliente: cliente.nombre,
        telefono,
        direccion: s0.direccion,
        comuna: s0.comuna,
      },
    }, 201);
  } catch (e) {
    // Algo falló al crear la orden: se devuelve la solicitud para que otro pueda tomarla.
    await env.DB.prepare("UPDATE gp_solicitudes SET estado = 'notificada', negocio_id = NULL, usuario_id = NULL WHERE id = ? AND estado = 'aceptada' AND orden_id IS NULL")
      .bind(sid).run();
    throw e;
  }
}

// ── Notificaciones push del usuario ───────────────────────────

// GET /api/v1/tecnicos/push/clave — la llave pública VAPID para suscribir el navegador.
export async function clavePush(request, env) {
  const s = await exigirSesion(env, request);
  exigirTrabajador(s);
  const c = await clavesVapid(env);
  return json({ ok: true, vapid: c.publica });
}

// POST /api/v1/tecnicos/push/suscribir — guarda el dispositivo de este usuario.
export async function suscribir(request, env) {
  const s = await exigirSesion(env, request);
  exigirTrabajador(s);
  const d = await leerJson(request, 16 * 1024);
  const sub = d.subscription || d;
  if (!sub || typeof sub !== 'object' || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) {
    throw new HttpError(400, 'Suscripción no válida.');
  }
  if (!String(sub.endpoint).startsWith('https://')) throw new HttpError(400, 'Suscripción no válida.');
  await env.DB.prepare(
    `INSERT INTO gp_push_subs (usuario_id, endpoint, p256dh, auth) VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth`
  ).bind(s.usuario.id, sub.endpoint, sub.keys.p256dh, sub.keys.auth).run();
  return json({ ok: true }, 201);
}

// POST /api/v1/tecnicos/push/borrar — quita un dispositivo de este usuario.
export async function borrarPush(request, env) {
  const s = await exigirSesion(env, request);
  exigirTrabajador(s);
  const d = await leerJson(request, 16 * 1024);
  const endpoint = d.endpoint || (d.subscription && d.subscription.endpoint);
  if (!endpoint) throw new HttpError(400, 'Falta el dispositivo.');
  await env.DB.prepare('DELETE FROM gp_push_subs WHERE usuario_id = ? AND endpoint = ?')
    .bind(s.usuario.id, endpoint).run();
  return json({ ok: true });
}
