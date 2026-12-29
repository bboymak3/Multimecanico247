// Órdenes de trabajo: creación con numeración por negocio, regla de asignación, estados e historial.
import { json, leerJson, HttpError, ahoraIso } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion } from '../lib/auth.js';
import { PERSONAL, datosCliente, datosVehiculo, clienteDelNegocio, obtenerOCrearCliente, obtenerOCrearVehiculo } from './clientes.js';
import { reglaAsignacion } from './negocio.js';
import { mensajesOrden } from '../lib/mensajes.js';
import { terminos, filtroOrdenes } from '../lib/busqueda.js';
import { tokenAleatorio } from '../lib/crypto.js';
import { tipoServicio } from '../lib/servicio.js';

export const ESTADOS = ['recibida', 'asignada', 'en_camino', 'en_sitio', 'en_progreso', 'completada', 'cerrada', 'cancelada'];
// Estados que se usan: Sin asignar (recibida), Asignada, Completada (cerrada) y Cancelada.
// Los estados antiguos se respetan sin cambiar datos: en camino, en el lugar y en progreso cuentan como Asignada,
// y completada cuenta como Completada.
export const ASIGNADAS = ['asignada', 'en_camino', 'en_sitio', 'en_progreso'];
export const COMPLETADAS = ['cerrada', 'completada'];
export const ABIERTAS = ['recibida', ...ASIGNADAS];
const GRUPOS = { abiertas: ABIERTAS, sin_asignar: ['recibida'], recibida: ['recibida'], asignada: ASIGNADAS, cerrada: COMPLETADAS, completada: COMPLETADAS, cancelada: ['cancelada'] };

// Condición SQL para filtrar por estado (o.estado). "todas" o vacío no filtra; sinCanceladas excluye las canceladas.
export function condicionEstado(filtro, { sinCanceladas = false } = {}) {
  if (!filtro || filtro === 'todas') return sinCanceladas && !filtro ? { sql: "o.estado <> 'cancelada'", args: [] } : null;
  const lista = GRUPOS[filtro] || [validar.enumeracion(filtro, ESTADOS, 'el estado')];
  return { sql: `o.estado IN (${lista.map(() => '?').join(',')})`, args: lista };
}

// El dueño o un operador solo cancela; asignar y quitar el técnico van por su propio botón,
// y completar la orden va por el formulario de cierre (técnico o personal).
const PUEDE_CANCELAR = [...ABIERTAS, 'completada'];

// Se puede cambiar el técnico mientras la orden no esté completada; quitarlo deja la orden sin asignar.
const PUEDE_QUITAR_TECNICO = ASIGNADAS;
const PUEDE_CAMBIAR_TECNICO = ABIERTAS;
export const PUEDE_COMPLETAR = [...ASIGNADAS, 'completada'];

export const esPersonal = (s) => PERSONAL.includes(s.usuario.rol);

export function puedeSubirFotos(s, o) {
  if (esPersonal(s)) return !['cerrada', 'cancelada'].includes(o.estado);
  return o.tecnico_id === s.usuario.id && PUEDE_COMPLETAR.includes(o.estado);
}

// Único cambio de estado manual: el personal cancela. El técnico no cambia estados; solo completa la orden.
export function siguientesPara(s, orden) {
  return esPersonal(s) && PUEDE_CANCELAR.includes(orden.estado) ? ['cancelada'] : [];
}

async function tecnicoValido(env, negocioId, id) {
  const t = await env.DB.prepare(
    'SELECT id, nombre FROM gp_usuarios WHERE id = ? AND negocio_id = ? AND activo = 1 AND es_tecnico = 1'
  )
    .bind(id, negocioId)
    .first();
  if (!t) throw new HttpError(400, 'Ese técnico no está activo en tu negocio.', { campo: 'tecnico_id' });
  return t;
}

// Regla de asignación: con un solo técnico activo, la orden se le asigna sola.
export async function tecnicoUnico(env, negocioId) {
  const r = await env.DB.prepare(
    'SELECT id, nombre FROM gp_usuarios WHERE negocio_id = ? AND activo = 1 AND es_tecnico = 1 LIMIT 2'
  )
    .bind(negocioId)
    .all();
  return r.results.length === 1 ? r.results[0] : null;
}

const SELECT_ORDEN = `
  SELECT o.id, o.negocio_id, o.token_seguimiento, o.numero, o.estado, o.origen, o.problema, o.direccion, o.comuna, o.fecha_programada, o.monto_estimado,
         o.notas, o.tecnico_id, o.cliente_id, o.vehiculo_id, o.creado_en, o.actualizado_en, o.cerrada_en,
         (SELECT COUNT(*) FROM gp_fotos f WHERE f.orden_id = o.id) AS n_fotos,
         o.cierre_notas, o.estado_pago, o.metodo_pago, o.monto_cobrado, o.monto_final,
         o.completada_en, o.monto_repuestos, o.monto_domicilio, o.monto_base, o.pago_detalle,
         o.tipo_servicio, o.lat, o.lng, o.ubicacion_origen, o.ubicacion_en,
         (SELECT lo.liquidacion_id FROM gp_liquidacion_ordenes lo WHERE lo.orden_id = o.id AND lo.activa = 1) AS liquidacion_id,
         (SELECT se.codigo FROM gp_solicitudes_express se WHERE se.orden_id = o.id LIMIT 1) AS solicitud_codigo,
         c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
         v.patente, v.marca, v.modelo, v.anio,
         u.nombre AS tecnico_nombre, u.telefono AS tecnico_telefono
    FROM gp_ordenes o
    JOIN gp_clientes c ON c.id = o.cliente_id
    LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
    LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id`;

// Carga una orden del negocio de la sesión. El técnico solo ve las suyas.
export async function ordenVisible(env, s, id) {
  const o = await env.DB.prepare(`${SELECT_ORDEN} WHERE o.id = ? AND o.negocio_id = ?`)
    .bind(validar.entero(id, 'la orden'), s.negocio.id)
    .first();
  if (!o || (!esPersonal(s) && o.tecnico_id !== s.usuario.id)) throw new HttpError(404, 'Orden no encontrada.');
  return o;
}

export function evento(env, negocioId, ordenId, usuarioId, tipo, { de = null, a = null, detalle = null } = {}) {
  return env.DB.prepare(
    'INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(negocioId, ordenId, usuarioId, tipo, de, a, detalle);
}

// Crea la orden con el siguiente número del negocio, su link de seguimiento y su historial, en una sola transacción.
export async function insertarOrden(env, {
  negocioId, clienteId, vehiculoId, tecnico, origen, problema, direccion, comuna, fecha,
  montoEstimado = null, notas = null, creadoPor = null, detalleCreada = null, detalleAsignada = null,
  tipo = null, ubicacion = null,
}) {
  const nid = Number(negocioId);
  const token = tokenAleatorio(18);
  const idNueva = `(SELECT id FROM gp_ordenes WHERE negocio_id = ${nid} AND numero = (SELECT ultimo_numero FROM gp_contadores WHERE negocio_id = ${nid}))`;
  const lote = [
    // Reserva atómica del siguiente número del negocio.
    env.DB.prepare(
      `INSERT INTO gp_contadores (negocio_id, ultimo_numero) VALUES (?, 1)
       ON CONFLICT(negocio_id) DO UPDATE SET ultimo_numero = ultimo_numero + 1`
    ).bind(nid),
    env.DB.prepare(
      `INSERT INTO gp_ordenes (negocio_id, numero, cliente_id, vehiculo_id, tecnico_id, estado, origen, problema, direccion, comuna,
                               fecha_programada, monto_estimado, notas, creado_por, token_seguimiento, tipo_servicio,
                               lat, lng, ubicacion_origen, ubicacion_en)
       VALUES (?, (SELECT ultimo_numero FROM gp_contadores WHERE negocio_id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING id, numero, estado`
    ).bind(nid, nid, clienteId, vehiculoId, tecnico ? tecnico.id : null, tecnico ? 'asignada' : 'recibida', origen, problema,
      direccion, comuna, fecha, montoEstimado, notas, creadoPor, token, tipo,
      ubicacion ? ubicacion.lat : null, ubicacion ? ubicacion.lng : null, ubicacion ? 'cliente' : null, ubicacion ? ahoraIso() : null),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, a_estado, detalle) VALUES (?, ${idNueva}, ?, 'creada', 'recibida', ?)`
    ).bind(nid, creadoPor, detalleCreada),
  ];
  if (tecnico) {
    lote.push(env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle)
       VALUES (?, ${idNueva}, ?, 'asignada', 'recibida', 'asignada', ?)`
    ).bind(nid, creadoPor, detalleAsignada || `Asignada sola a ${tecnico.nombre} (único técnico activo)`));
  }
  const res = await env.DB.batch(lote);
  return { ...res[1].results[0], token_seguimiento: token };
}

export async function crear(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  const negocioId = s.negocio.id;
  const d = await leerJson(request);

  const problema = validar.texto(d.problema, 'el problema o servicio', { min: 3, max: 2000 });
  const campos = {
    direccion: validar.texto(d.direccion, 'la dirección', { max: 160, opcional: true }),
    comuna: validar.texto(d.comuna, 'la comuna', { max: 60, opcional: true }),
    fecha_programada: validar.fechaHora(d.fecha_programada, 'la fecha programada'),
    monto_estimado: validar.monto(d.monto_estimado, 'el monto estimado'),
    notas: validar.texto(d.notas, 'las notas', { max: 2000, opcional: true }),
    tipo_servicio: tipoServicio(d.tipo_servicio),
  };
  const tecnicoPedido = validar.idOpcional(d.tecnico_id, 'tecnico_id');

  // Se valida todo antes de escribir nada.
  const clienteId = validar.idOpcional(d.cliente_id, 'cliente_id');
  const vehiculoId = validar.idOpcional(d.vehiculo_id, 'vehiculo_id');
  const hayVehiculo = !vehiculoId && d.vehiculo && String(d.vehiculo.patente || '').trim() !== '';
  const datosV = hayVehiculo ? datosVehiculo(d.vehiculo) : null;

  // El cliente se identifica primero por la patente: si el vehículo ya existe en el negocio,
  // la orden es de su dueño, salvo que se escriba el celular de otra persona (cambio de dueño).
  let porPatente = null;
  let datosC = null;
  if (!clienteId) {
    const telDado = d.cliente && String(d.cliente.telefono || '').trim() !== '' ? validar.telefono(d.cliente.telefono, 'el celular del cliente') : null;
    const existente = datosV
      ? await env.DB.prepare(
        'SELECT v.cliente_id, c.telefono FROM gp_vehiculos v JOIN gp_clientes c ON c.id = v.cliente_id WHERE v.negocio_id = ? AND v.patente = ?'
      ).bind(negocioId, datosV.patente).first()
      : null;
    if (existente && (!telDado || telDado === existente.telefono)) porPatente = existente.cliente_id;
    else datosC = datosCliente(d.cliente || {}, { nombreOpcional: true });
  }

  const tecnico = tecnicoPedido ? await tecnicoValido(env, negocioId, tecnicoPedido) : await tecnicoUnico(env, negocioId);

  const cliente = clienteId || porPatente
    ? { ...(await clienteDelNegocio(env, negocioId, clienteId || porPatente)), nuevo: false }
    : await obtenerOCrearCliente(env, negocioId, datosC);

  let vehiculo = null;
  if (vehiculoId) {
    vehiculo = await env.DB.prepare('SELECT id FROM gp_vehiculos WHERE id = ? AND negocio_id = ?').bind(vehiculoId, negocioId).first();
    if (!vehiculo) throw new HttpError(400, 'Ese vehículo no es de tu negocio.', { campo: 'vehiculo_id' });
  } else if (datosV) {
    vehiculo = await obtenerOCrearVehiculo(env, negocioId, cliente.id, datosV);
  }

  const orden = await insertarOrden(env, {
    negocioId, clienteId: cliente.id, vehiculoId: vehiculo ? vehiculo.id : null, tecnico, origen: 'panel', problema,
    direccion: campos.direccion || cliente.direccion || null, comuna: campos.comuna || cliente.comuna || null,
    fecha: campos.fecha_programada, montoEstimado: campos.monto_estimado, notas: campos.notas, creadoPor: s.usuario.id,
    tipo: campos.tipo_servicio,
    detalleAsignada: tecnicoPedido ? `Asignada a ${tecnico.nombre}` : null,
  });
  return json({ ok: true, orden: { ...orden, tecnico_nombre: tecnico ? tecnico.nombre : null, cliente_nuevo: !!cliente.nuevo, cliente_por_patente: !!porPatente, cliente_nombre: cliente.nombre } }, 201);
}

export async function listar(request, env) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  const p = new URL(request.url).searchParams;
  const filtro = p.get('estado') || 'abiertas';
  const t = terminos(p.get('q'));
  const soloMias = !esPersonal(s) || p.get('mias') === '1';

  const where = ['o.negocio_id = ?'];
  const args = [s.negocio.id];
  const ce = condicionEstado(filtro);
  if (ce) where.push(ce.sql), args.push(...ce.args);
  if (soloMias) where.push('o.tecnico_id = ?'), args.push(s.usuario.id);
  else if (p.get('tecnico_id')) where.push('o.tecnico_id = ?'), args.push(validar.entero(p.get('tecnico_id'), 'el técnico'));
  if (t.q) {
    const f = filtroOrdenes(t);
    where.push(f.sql), args.push(...f.args);
  }
  const filas = await env.DB.prepare(`${SELECT_ORDEN} WHERE ${where.join(' AND ')} ORDER BY o.id DESC LIMIT 200`)
    .bind(...args)
    .all();
  return json({ ok: true, ordenes: filas.results });
}

// Conteo por estado para la bandeja del panel.
export async function resumen(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  const r = await env.DB.prepare('SELECT estado, COUNT(*) AS n FROM gp_ordenes WHERE negocio_id = ? GROUP BY estado')
    .bind(s.negocio.id)
    .all();
  const conteo = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
  for (const f of r.results) conteo[f.estado] = f.n;
  const suma = (lista) => lista.reduce((a, e) => a + (conteo[e] || 0), 0);
  const grupos = { sin_asignar: conteo.recibida, asignadas: suma(ASIGNADAS), completadas: suma(COMPLETADAS), canceladas: conteo.cancelada };
  return json({ ok: true, conteo, grupos, asignacion: await reglaAsignacion(env, s.negocio.id) });
}

export async function ver(request, env, id) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  const o = await ordenVisible(env, s, id);
  const ev = await env.DB.prepare(
    `SELECT e.id, e.tipo, e.de_estado, e.a_estado, e.detalle, e.creado_en, u.nombre AS usuario_nombre
       FROM gp_orden_eventos e LEFT JOIN gp_usuarios u ON u.id = e.usuario_id
      WHERE e.orden_id = ? AND e.negocio_id = ? ORDER BY e.id`
  )
    .bind(o.id, s.negocio.id)
    .all();
  const items = (await env.DB.prepare(
    'SELECT id, concepto, monto FROM gp_orden_items WHERE orden_id = ? AND negocio_id = ? ORDER BY id'
  ).bind(o.id, s.negocio.id).all()).results;
  const fotos = (await env.DB.prepare(
    'SELECT id, tipo, etapa, origen, creado_en FROM gp_fotos WHERE orden_id = ? AND negocio_id = ? ORDER BY id'
  ).bind(o.id, s.negocio.id).all()).results;
  const mensajes = mensajesOrden(o, { negocio: s.negocio, origen: new URL(request.url).origin, personal: esPersonal(s), usuarioId: s.usuario.id });
  let tecnicos = [];
  if (esPersonal(s)) {
    tecnicos = (await env.DB.prepare(
      'SELECT id, nombre FROM gp_usuarios WHERE negocio_id = ? AND activo = 1 AND es_tecnico = 1 ORDER BY nombre'
    ).bind(s.negocio.id).all()).results;
  }
  return json({
    ok: true,
    orden: o,
    eventos: ev.results,
    fotos,
    items,
    siguientes: siguientesPara(s, o),
    puede_asignar: esPersonal(s) && PUEDE_CAMBIAR_TECNICO.includes(o.estado),
    puede_quitar_tecnico: esPersonal(s) && PUEDE_QUITAR_TECNICO.includes(o.estado),
    puede_editar: esPersonal(s) && !['cerrada', 'cancelada'].includes(o.estado),
    puede_editar_dinero: esPersonal(s) && o.estado !== 'cancelada' && !o.liquidacion_id,
    puede_cerrar_trabajo: PUEDE_COMPLETAR.includes(o.estado) && !!o.tecnico_id && (esPersonal(s) || o.tecnico_id === s.usuario.id) && !o.liquidacion_id,
    puede_subir_fotos: puedeSubirFotos(s, o),
    es_personal: esPersonal(s),
    soy_el_tecnico: o.tecnico_id === s.usuario.id,
    mensajes,
    tecnicos,
  });
}

export async function actualizar(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const o = await ordenVisible(env, s, id);
  if (o.estado === 'cancelada') throw new HttpError(409, 'Esta orden está cancelada.');
  const d = await leerJson(request);
  const DINERO = ['monto_repuestos', 'monto_domicilio'];
  const pide = (k) => Object.prototype.hasOwnProperty.call(d, k);
  // En una orden cerrada solo se puede ajustar el detalle del dinero (repuestos y domicilio).
  if (o.estado === 'cerrada' && Object.keys(d).some((k) => !DINERO.includes(k))) {
    throw new HttpError(409, 'Esta orden ya está cerrada. Solo puedes ajustar repuestos y domicilio.');
  }
  if (o.liquidacion_id && DINERO.some((k) => pide(k) && (validar.monto(d[k]) ?? null) !== (o[k] ?? null))) {
    throw new HttpError(409, 'Esta orden ya se liquidó al técnico. Anula la liquidación para cambiar sus montos.');
  }
  // Solo se cambian los campos que vienen; el resto queda como estaba.
  const reglas = {
    monto_repuestos: (v) => validar.monto(v, 'los repuestos'),
    monto_domicilio: (v) => validar.monto(v, 'el domicilio'),
    problema: (v) => validar.texto(v, 'el problema o servicio', { min: 3, max: 2000 }),
    direccion: (v) => validar.texto(v, 'la dirección', { max: 160, opcional: true }),
    comuna: (v) => validar.texto(v, 'la comuna', { max: 60, opcional: true }),
    fecha_programada: (v) => validar.fechaHora(v, 'la fecha programada'),
    monto_estimado: (v) => validar.monto(v, 'el monto estimado'),
    notas: (v) => validar.texto(v, 'las notas', { max: 2000, opcional: true }),
    tipo_servicio: (v) => tipoServicio(v),
  };
  const c = {};
  for (const [k, f] of Object.entries(reglas)) c[k] = Object.prototype.hasOwnProperty.call(d, k) ? f(d[k]) : o[k];
  const cambios = Object.keys(c).filter((k) => (c[k] ?? null) !== (o[k] ?? null));
  if (!cambios.length) return json({ ok: true, cambios: [] });
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE gp_ordenes SET problema = ?, direccion = ?, comuna = ?, fecha_programada = ?, monto_estimado = ?, notas = ?,
              monto_repuestos = ?, monto_domicilio = ?, tipo_servicio = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ?`
    ).bind(c.problema, c.direccion, c.comuna, c.fecha_programada, c.monto_estimado, c.notas, c.monto_repuestos, c.monto_domicilio,
      c.tipo_servicio, ahoraIso(), o.id, s.negocio.id),
    evento(env, s.negocio.id, o.id, s.usuario.id, 'edicion', { detalle: `Cambió: ${cambios.join(', ')}` }),
  ]);
  return json({ ok: true, cambios });
}

export async function cambiarEstado(request, env, id) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  const o = await ordenVisible(env, s, id);
  const d = await leerJson(request);
  const a = validar.enumeracion(d.estado, ESTADOS, 'el estado');
  const nota = validar.texto(d.nota, 'la nota', { max: 1000, opcional: true });
  if (!siguientesPara(s, o).includes(a)) {
    throw new HttpError(409, 'Ese cambio de estado no está permitido desde el estado actual.', { campo: 'estado' });
  }
  if (a === 'cancelada' && !nota) throw new HttpError(400, 'Escribe el motivo de la cancelación.', { campo: 'nota' });
  // Los estados se avanzan aquí; el cierre (con total, notas y pago) va por el formulario de cierre.
  const ahora = ahoraIso();
  const res = await env.DB.batch([
    env.DB.prepare(
      'UPDATE gp_ordenes SET estado = ?, actualizado_en = ?, cerrada_en = ? WHERE id = ? AND negocio_id = ? AND estado = ?'
    ).bind(a, ahora, a === 'cancelada' ? ahora : null, o.id, s.negocio.id, o.estado),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle)
       SELECT ?, ?, ?, 'estado', ?, ?, ? WHERE changes() > 0`
    ).bind(s.negocio.id, o.id, s.usuario.id, o.estado, a, nota),
  ]);
  if (!res[0].meta.changes) throw new HttpError(409, 'La orden cambió mientras tanto. Recarga e intenta de nuevo.');
  return json({ ok: true, estado: a });
}

export async function asignar(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const o = await ordenVisible(env, s, id);
  const d = await leerJson(request);
  const tecnicoId = validar.idOpcional(d.tecnico_id, 'tecnico_id');
  const ahora = ahoraIso();
  let nuevoEstado;
  let detalle;
  if (tecnicoId) {
    if (!PUEDE_CAMBIAR_TECNICO.includes(o.estado)) throw new HttpError(409, 'Ya no se puede cambiar el técnico de esta orden.');
    if (tecnicoId === o.tecnico_id) return json({ ok: true, estado: o.estado });
    const t = await tecnicoValido(env, s.negocio.id, tecnicoId);
    nuevoEstado = 'asignada';
    detalle = o.tecnico_nombre ? `Cambió de ${o.tecnico_nombre} a ${t.nombre}` : `Asignada a ${t.nombre}`;
  } else {
    if (!o.tecnico_id) return json({ ok: true, estado: o.estado });
    if (!PUEDE_QUITAR_TECNICO.includes(o.estado)) throw new HttpError(409, 'Esta orden ya no tiene un técnico que quitar.');
    nuevoEstado = 'recibida';
    detalle = `Se quitó a ${o.tecnico_nombre}`;
  }
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE gp_ordenes SET tecnico_id = ?, estado = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ? AND estado = ? AND tecnico_id IS ?`
    ).bind(tecnicoId, nuevoEstado, ahora, o.id, s.negocio.id, o.estado, o.tecnico_id),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle)
       SELECT ?, ?, ?, 'asignada', ?, ?, ? WHERE changes() > 0`
    ).bind(s.negocio.id, o.id, s.usuario.id, o.estado, nuevoEstado, detalle),
  ]);
  if (!res[0].meta.changes) throw new HttpError(409, 'La orden cambió mientras tanto. Recarga e intenta de nuevo.');
  return json({ ok: true, estado: nuevoEstado });
}

export async function agregarNota(request, env, id) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  const o = await ordenVisible(env, s, id);
  const d = await leerJson(request);
  const texto = validar.texto(d.texto, 'la nota', { min: 1, max: 1000 });
  await evento(env, s.negocio.id, o.id, s.usuario.id, 'nota', { detalle: texto }).run();
  return json({ ok: true }, 201);
}
