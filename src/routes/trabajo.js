// Trabajo del técnico: fotos de antes, durante y después, cierre con notas y pago,
// y la decisión del dueño u operador sobre el monto que propone el técnico.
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
const PAGOS = ['pagado', 'parcial', 'pendiente'];
const METODOS = ['efectivo', 'transferencia', 'tarjeta', 'otro'];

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

// Cierre del trabajo: exige notas y estado del pago; al técnico, además, al menos una foto de después.
export async function cerrarTrabajo(request, env, id) {
  const s = await sesionDeNegocio(env, request);
  const o = await ordenVisible(env, s, id);
  if (o.estado !== 'en_progreso') throw new HttpError(409, 'Solo se puede cerrar el trabajo de una orden en progreso.');
  if (!esPersonal(s) && o.tecnico_id !== s.usuario.id) throw new HttpError(404, 'Orden no encontrada.');
  const d = await leerJson(request);
  const notas = validar.texto(d.notas, 'qué se hizo en el trabajo', { min: 3, max: 2000 });
  const pago = validar.enumeracion(d.estado_pago, PAGOS, 'el estado del pago');
  const metodo = pago === 'pendiente' ? null : validar.enumeracion(d.metodo_pago, METODOS, 'cómo pagó el cliente');
  const cobrado = validar.monto(d.monto_cobrado, 'el monto cobrado');
  if (pago !== 'pendiente' && cobrado === null) throw new HttpError(400, 'Escribe cuánto pagó el cliente.', { campo: 'monto_cobrado' });
  const propuesto = validar.monto(d.monto_propuesto, 'el monto final');

  // El técnico debe dejar al menos una foto de cómo quedó; el dueño u operador puede cerrar sin foto.
  if (!esPersonal(s)) {
    const fotosDespues = await env.DB.prepare("SELECT COUNT(*) AS n FROM gp_fotos WHERE orden_id = ? AND etapa = 'despues'").bind(o.id).first();
    if (!fotosDespues.n) throw new HttpError(400, 'Sube al menos una foto de cómo quedó el trabajo (después).', { campo: 'foto' });
  }

  // Si el técnico propone otro monto, queda pendiente hasta que el dueño o un operador lo apruebe.
  const cambiaMonto = propuesto !== null && propuesto !== o.monto_estimado;
  const decideSolo = esPersonal(s);
  const propuestaEstado = cambiaMonto ? (decideSolo ? 'aprobada' : 'pendiente') : null;
  const montoFinal = cambiaMonto ? (decideSolo ? propuesto : null) : o.monto_estimado;
  const ahora = ahoraIso();
  const pagoTexto = { pagado: 'pagado', parcial: 'pago parcial', pendiente: 'pago pendiente' }[pago];
  const detalle = [`Trabajo cerrado: ${notas}`, `${pagoTexto}${metodo ? ` (${metodo})` : ''}${cobrado !== null ? `, cobró $${cobrado.toLocaleString('es-CL')}` : ''}`,
    cambiaMonto ? `monto ${decideSolo ? 'final' : 'propuesto'} $${propuesto.toLocaleString('es-CL')}` : null].filter(Boolean).join('. ');

  const res = await env.DB.batch([
    env.DB.prepare(
      `UPDATE gp_ordenes SET estado = 'completada', cierre_notas = ?, estado_pago = ?, metodo_pago = ?, monto_cobrado = ?,
              monto_propuesto = ?, propuesta_estado = ?, monto_final = ?, completada_en = ?, completada_por = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ? AND estado = 'en_progreso'`
    ).bind(notas, pago, metodo, cobrado, cambiaMonto ? propuesto : null, propuestaEstado, montoFinal, ahora, s.usuario.id, ahora, o.id, s.negocio.id),
    env.DB.prepare(
      `INSERT INTO gp_orden_eventos (negocio_id, orden_id, usuario_id, tipo, de_estado, a_estado, detalle)
       SELECT ?, ?, ?, 'estado', 'en_progreso', 'completada', ? WHERE changes() > 0`
    ).bind(s.negocio.id, o.id, s.usuario.id, detalle),
  ]);
  if (!res[0].meta.changes) throw new HttpError(409, 'La orden cambió mientras tanto. Recarga e intenta de nuevo.');
  return json({ ok: true, estado: 'completada', propuesta_estado: propuestaEstado });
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
