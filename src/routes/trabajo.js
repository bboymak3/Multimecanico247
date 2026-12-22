// Trabajo del técnico: fotos del trabajo y cierre de la orden con ítems, notas y pago.
// decidirMonto queda solo para órdenes antiguas con un monto propuesto pendiente.
import { json, leerJson, HttpError, ahoraIso } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { tokenAleatorio } from '../lib/crypto.js';
import { exigirSesion } from '../lib/auth.js';
import { ordenVisible, esPersonal, puedeSubirFotos, evento } from './ordenes.js';
import { tipoReal } from './express.js';

const ETAPAS = ['antes', 'durante', 'despues'];
const NOMBRE_ETAPA = { antes: 'antes', durante: 'durante', despues: 'después' };
const MAX_BYTES_FOTO = 2 * 1024 * 1024;
const MAX_FOTOS_ORDEN = 30;

async function sesionDeNegocio(env, request) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  return s;
}

// Sube una foto a la orden. Una foto por pedido, así el teléfono no tiene que esperar a todas.
export async function subirFoto(request, env, id) {
  const s = await sesionDeNegocio(env, request);
  const o = await ordenVisible(env, s, id);
  if (!puedeSubirFotos(s, o)) throw new HttpError(409, 'Ya no se pueden agregar fotos a esta orden.');
  if (!env.FOTOS) throw new HttpError(503, 'Por ahora no se pueden guardar fotos.');
  if (!(request.headers.get('Content-Type') || '').toLowerCase().startsWith('multipart/form-data')) {
    throw new HttpError(415, 'Formulario no válido.');
  }
  if (Number(request.headers.get('Content-Length') || 0) > MAX_BYTES_FOTO + 64 * 1024) {
    throw new HttpError(413, 'La foto debe pesar menos de 2 MB.');
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, 'Formulario no válido.');
  }
  const etapa = validar.enumeracion(form.get('etapa'), ETAPAS, 'la etapa de la foto');
  const archivo = form.get('foto');
  if (!archivo || typeof archivo === 'string' || !archivo.size) throw new HttpError(400, 'Falta la foto.', { campo: 'foto' });
  if (archivo.size > MAX_BYTES_FOTO) throw new HttpError(413, 'La foto debe pesar menos de 2 MB.');
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const real = tipoReal(bytes);
  if (!real) throw new HttpError(400, 'Solo se aceptan fotos (JPG, PNG o WebP).');

  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM gp_fotos WHERE orden_id = ?').bind(o.id).first();
  if (n.n >= MAX_FOTOS_ORDEN) throw new HttpError(409, `Esta orden ya tiene ${MAX_FOTOS_ORDEN} fotos, que es el máximo.`);

  const nid = Number(s.negocio.id);
  const key = `n/${nid}/o/${o.id}/${tokenAleatorio(12)}.${real[1]}`;
  await env.FOTOS.put(key, bytes, { httpMetadata: { contentType: real[0] } });
  const origen = esPersonal(s) && o.tecnico_id !== s.usuario.id ? 'panel' : 'tecnico';
  try {
    const f = await env.DB.prepare(
      `INSERT INTO gp_fotos (negocio_id, orden_id, r2_key, tipo, etapa, content_type, bytes, origen, subida_por)
       VALUES (?, ?, ?, 'otra', ?, ?, ?, ?, ?) RETURNING id, tipo, etapa, origen, creado_en`
    ).bind(nid, o.id, key, etapa, real[0], bytes.length, origen, s.usuario.id).first();
    await evento(env, nid, o.id, s.usuario.id, 'nota', { detalle: `Subió una foto de ${NOMBRE_ETAPA[etapa]}` }).run();
    return json({ ok: true, foto: f }, 201);
  } catch (e) {
    await env.FOTOS.delete(key).catch(() => {});
    throw e;
  }
}

// Cierre de la orden, como en globalprov2: valor base, ítems adicionales (nombre y precio), fotos,
// notas obligatorias y si el cliente pagó. El total final es la suma y queda como monto final, sin aprobación.
const ESTADOS_CIERRE = ['en_sitio', 'en_progreso', 'completada'];
const METODOS_CIERRE = {
  efectivo: ['efectivo', null], transferencia: ['transferencia', null], tarjeta: ['tarjeta', null],
  mercado_pago: ['otro', 'Mercado Pago'], cheque: ['otro', 'Cheque'],
};
const MOTIVOS_NO_PAGO = {
  sin_efectivo: 'El cliente no tenía efectivo', transferencia_pendiente: 'Pago pendiente por transferencia',
  no_estaba: 'El cliente no se encontraba', otro: 'Otro motivo',
};

export async function cerrarTrabajo(request, env, id) {
  const s = await sesionDeNegocio(env, request);
  const o = await ordenVisible(env, s, id);
  if (!esPersonal(s) && o.tecnico_id !== s.usuario.id) throw new HttpError(404, 'Orden no encontrada.');
  if (!ESTADOS_CIERRE.includes(o.estado)) throw new HttpError(409, 'Esta orden no se puede cerrar en su estado actual.');
  if (o.liquidacion_id) throw new HttpError(409, 'Esta orden ya se liquidó al técnico.');
  const d = await leerJson(request);
  const notas = validar.texto(d.notas, 'las notas de cierre', { min: 3, max: 2000 });
  const base = validar.monto(d.monto_base, 'el valor base') ?? 0;
  if (d.items !== undefined && !Array.isArray(d.items)) throw new HttpError(400, 'Los ítems no son válidos.');
  const items = (d.items || []).slice(0, 50).map((it) => ({
    concepto: validar.texto(it && it.concepto, 'el nombre del ítem', { max: 80 }),
    monto: validar.monto(it && it.monto, 'el precio del ítem') ?? 0,
  }));
  if (typeof d.pagado !== 'boolean') throw new HttpError(400, 'Indica si el cliente pagó.', { campo: 'pagado' });
  let metodo = null;
  let detallePago = null;
  if (d.pagado) {
    const m = METODOS_CIERRE[d.metodo_pago];
    if (!m) throw new HttpError(400, 'Elige cómo pagó el cliente.', { campo: 'metodo_pago' });
    [metodo, detallePago] = m;
  } else {
    detallePago = MOTIVOS_NO_PAGO[d.motivo_no_pago];
    if (!detallePago) throw new HttpError(400, 'Elige por qué no pagó.', { campo: 'motivo_no_pago' });
  }
  const total = base + items.reduce((a, it) => a + it.monto, 0);
  if (total <= 0) throw new HttpError(400, 'El total final debe ser mayor que cero.', { campo: 'monto_base' });

  const ahora = ahoraIso();
  const nid = s.negocio.id;
  const pagoTexto = d.pagado ? `Pagado (${detallePago || metodo})` : `No pagó: ${detallePago}`;
  const detalle = `Orden cerrada. Total $${total.toLocaleString('es-CL')}${items.length ? ` (${items.length} ítems adicionales)` : ''}. ${pagoTexto}. Notas: ${notas}`;
  const lote = [
    env.DB.prepare(
      `UPDATE gp_ordenes SET estado = 'cerrada', cierre_notas = ?, estado_pago = ?, metodo_pago = ?, pago_detalle = ?,
              monto_cobrado = ?, monto_base = ?, monto_final = ?, monto_propuesto = NULL, propuesta_estado = NULL,
              completada_en = COALESCE(completada_en, ?), completada_por = COALESCE(completada_por, ?), cerrada_en = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ? AND estado = ?`
    ).bind(notas, d.pagado ? 'pagado' : 'pendiente', metodo, detallePago, d.pagado ? total : 0, base, total,
      ahora, s.usuario.id, ahora, ahora, o.id, nid, o.estado),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle)
       SELECT ?, ?, ?, 'estado', ?, 'cerrada', ? WHERE changes() > 0`
    ).bind(nid, o.id, s.usuario.id, o.estado, detalle),
    // Los ítems solo se guardan si este cierre fue el que cambió la orden.
    ...items.map((it) => env.DB.prepare(
      `INSERT INTO gp_orden_items (negocio_id, orden_id, concepto, monto, creado_por)
       SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM gp_ordenes WHERE id = ? AND estado = 'cerrada' AND cerrada_en = ?)`
    ).bind(nid, o.id, it.concepto, it.monto, s.usuario.id, o.id, ahora)),
  ];
  const res = await env.DB.batch(lote);
  if (!res[0].meta.changes) throw new HttpError(409, 'La orden cambió mientras tanto. Recarga e intenta de nuevo.');
  return json({ ok: true, estado: 'cerrada', monto_final: total });
}

// El dueño o un operador aprueba o rechaza el monto que propuso el técnico.
export async function decidirMonto(request, env, id) {
  const s = await exigirSesion(env, request, ['dueno', 'operador']);
  const o = await ordenVisible(env, s, id);
  if (o.propuesta_estado !== 'pendiente') throw new HttpError(409, 'No hay un monto pendiente de aprobar.');
  const d = await leerJson(request);
  const decision = validar.enumeracion(d.decision, ['aprobar', 'rechazar'], 'la decisión');
  const aprobada = decision === 'aprobar';
  const final = aprobada ? o.monto_propuesto : o.monto_estimado;
  const detalle = aprobada
    ? `Aprobó el monto propuesto: $${o.monto_propuesto.toLocaleString('es-CL')}`
    : `Rechazó el monto propuesto ($${o.monto_propuesto.toLocaleString('es-CL')})${o.monto_estimado !== null ? `; queda el estimado de $${o.monto_estimado.toLocaleString('es-CL')}` : ''}`;
  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE gp_ordenes SET propuesta_estado = ?, monto_final = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ? AND propuesta_estado = 'pendiente'`
    ).bind(aprobada ? 'aprobada' : 'rechazada', final, ahoraIso(), o.id, s.negocio.id),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, detalle) SELECT ?, ?, ?, 'edicion', ? WHERE changes() > 0`
    ).bind(s.negocio.id, o.id, s.usuario.id, detalle),
  ]);
  if (!res[0].meta.changes) throw new HttpError(409, 'La orden cambió mientras tanto. Recarga e intenta de nuevo.');
  return json({ ok: true, monto_final: final });
}
