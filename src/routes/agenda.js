// Calendario (órdenes con fecha programada y eventos propios) y mapa de órdenes.
// Cada negocio ve solo lo suyo; el técnico, solo sus órdenes y los eventos suyos o de todo el equipo.
// El administrador general lo ve todo, solo para mirar, con filtro por negocio.
import { json, leerJson, HttpError, ahoraIso } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion } from '../lib/auth.js';
import { PERSONAL } from './clientes.js';
import { ESTADOS, ABIERTAS, esPersonal } from './ordenes.js';
import { TIPOS_SERVICIO } from '../lib/servicio.js';

const TIPOS_EVENTO = [...TIPOS_SERVICIO.filter((t) => t !== 'otro'), 'bloqueo', 'otro'];
const MAX_DIAS = 100;

const dia = (v, campo) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '') || Number.isNaN(Date.parse(v))) throw new HttpError(400, `${campo} no es válida.`, { campo });
  return v;
};

// Rango de días pedido (por defecto, el mes actual de Chile), de hasta 100 días.
function rango(p) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
  const desde = p.get('desde') ? dia(p.get('desde'), 'la fecha desde') : hoy.slice(0, 8) + '01';
  const hasta = p.get('hasta') ? dia(p.get('hasta'), 'la fecha hasta') : new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7), 0)).toISOString().slice(0, 10);
  if (hasta < desde) throw new HttpError(400, 'La fecha hasta debe ser posterior a la fecha desde.', { campo: 'hasta' });
  if ((Date.parse(hasta) - Date.parse(desde)) / 86400000 > MAX_DIAS) throw new HttpError(400, `Elige un rango de hasta ${MAX_DIAS} días.`, { campo: 'hasta' });
  return { desde, hasta };
}

// Órdenes para el calendario (con fecha programada) o para el mapa (por fecha programada o de creación).
async function buscarOrdenes(env, { negocioId, tecnicoId, estado, tipo, desde, hasta, paraMapa }) {
  const where = [];
  const args = [];
  if (negocioId) where.push('o.negocio_id = ?'), args.push(negocioId);
  if (tecnicoId) where.push('o.tecnico_id = ?'), args.push(tecnicoId);
  if (estado === 'abiertas') where.push(`o.estado IN (${ABIERTAS.map(() => '?').join(',')})`), args.push(...ABIERTAS);
  else if (estado && estado !== 'todas') where.push('o.estado = ?'), args.push(validar.enumeracion(estado, ESTADOS, 'el estado'));
  else where.push("o.estado <> 'cancelada'");
  if (tipo) where.push('o.tipo_servicio = ?'), args.push(validar.enumeracion(tipo, TIPOS_SERVICIO, 'el tipo de servicio'));
  const fecha = paraMapa ? "substr(COALESCE(o.fecha_programada, datetime(o.creado_en, '-3 hours')), 1, 10)" : 'substr(o.fecha_programada, 1, 10)';
  where.push(`${fecha} BETWEEN ? AND ?`), args.push(desde, hasta);
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.numero, o.estado, o.tipo_servicio, o.fecha_programada, o.creado_en, o.direccion, o.comuna, o.lat, o.lng,
            o.ubicacion_origen, o.negocio_id, n.nombre AS negocio_nombre, c.nombre AS cliente_nombre,
            v.patente, v.marca, v.modelo, o.tecnico_id, u.nombre AS tecnico_nombre
       FROM gp_ordenes o
       JOIN gp_negocios n ON n.id = o.negocio_id
       JOIN gp_clientes c ON c.id = o.cliente_id
       LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
       LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id
      WHERE ${where.join(' AND ')}
      ORDER BY ${fecha}, o.fecha_programada, o.id LIMIT 1000`
  ).bind(...args).all();
  return results;
}

async function buscarEventos(env, { negocioId, tecnicoId, soloDe, desde, hasta }) {
  const where = ['substr(a.inicio, 1, 10) <= ?', 'substr(COALESCE(a.fin, a.inicio), 1, 10) >= ?'];
  const args = [hasta, desde];
  if (negocioId) where.push('a.negocio_id = ?'), args.push(negocioId);
  if (tecnicoId) where.push('(a.tecnico_id = ? OR a.tecnico_id IS NULL)'), args.push(tecnicoId);
  if (soloDe) where.push('(a.tecnico_id = ? OR a.tecnico_id IS NULL)'), args.push(soloDe);
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.titulo, a.tipo, a.inicio, a.fin, a.notas, a.tecnico_id, u.nombre AS tecnico_nombre, a.negocio_id, n.nombre AS negocio_nombre
       FROM gp_agenda a JOIN gp_negocios n ON n.id = a.negocio_id LEFT JOIN gp_usuarios u ON u.id = a.tecnico_id
      WHERE ${where.join(' AND ')} ORDER BY a.inicio, a.id LIMIT 1000`
  ).bind(...args).all();
  return results;
}

function filtros(p) {
  return {
    ...rango(p),
    tecnicoId: p.get('tecnico_id') ? validar.entero(p.get('tecnico_id'), 'el técnico') : null,
    estado: p.get('estado') || null,
    tipo: p.get('tipo') || null,
  };
}

async function sesionNegocio(env, request) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  return s;
}

// ---------- Calendario y mapa del negocio ----------
export async function calendario(request, env) {
  const s = await sesionNegocio(env, request);
  const f = filtros(new URL(request.url).searchParams);
  const personal = esPersonal(s);
  const tecnicoId = personal ? f.tecnicoId : s.usuario.id;
  const [ordenes, eventos] = await Promise.all([
    buscarOrdenes(env, { ...f, negocioId: s.negocio.id, tecnicoId }),
    f.tipo || (f.estado && f.estado !== 'todas') ? [] : buscarEventos(env, { negocioId: s.negocio.id, tecnicoId: personal ? f.tecnicoId : null, soloDe: personal ? null : s.usuario.id, desde: f.desde, hasta: f.hasta }),
  ]);
  return json({ ok: true, desde: f.desde, hasta: f.hasta, ordenes, eventos, puede_editar: personal });
}

export async function mapa(request, env) {
  const s = await sesionNegocio(env, request);
  const f = filtros(new URL(request.url).searchParams);
  const ordenes = await buscarOrdenes(env, { ...f, negocioId: s.negocio.id, tecnicoId: esPersonal(s) ? f.tecnicoId : s.usuario.id, paraMapa: true });
  return json({ ok: true, desde: f.desde, hasta: f.hasta, ordenes });
}

// ---------- Administrador general (solo lectura) ----------
export async function adminCalendario(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const p = new URL(request.url).searchParams;
  const f = filtros(p);
  const negocioId = p.get('negocio_id') ? validar.entero(p.get('negocio_id'), 'el negocio') : null;
  const [ordenes, eventos] = await Promise.all([
    buscarOrdenes(env, { ...f, negocioId }),
    f.tipo || (f.estado && f.estado !== 'todas') ? [] : buscarEventos(env, { negocioId, tecnicoId: f.tecnicoId, desde: f.desde, hasta: f.hasta }),
  ]);
  return json({ ok: true, desde: f.desde, hasta: f.hasta, ordenes, eventos, puede_editar: false });
}

export async function adminMapa(request, env) {
  await exigirSesion(env, request, ['superadmin']);
  const p = new URL(request.url).searchParams;
  const f = filtros(p);
  const negocioId = p.get('negocio_id') ? validar.entero(p.get('negocio_id'), 'el negocio') : null;
  return json({ ok: true, desde: f.desde, hasta: f.hasta, ordenes: await buscarOrdenes(env, { ...f, negocioId, paraMapa: true }) });
}

// ---------- Eventos propios (dueño u operador) ----------
async function datosEvento(env, negocioId, d) {
  const inicio = validar.fechaHora(d.inicio, 'el inicio');
  if (!inicio) throw new HttpError(400, 'Falta la fecha de inicio.', { campo: 'inicio' });
  const fin = validar.fechaHora(d.fin, 'el término');
  if (fin && fin < inicio) throw new HttpError(400, 'El término debe ser después del inicio.', { campo: 'fin' });
  const tecnicoId = validar.idOpcional(d.tecnico_id, 'tecnico_id');
  if (tecnicoId) {
    const t = await env.DB.prepare('SELECT id FROM gp_usuarios WHERE id = ? AND negocio_id = ? AND es_tecnico = 1').bind(tecnicoId, negocioId).first();
    if (!t) throw new HttpError(400, 'Ese técnico no es de tu negocio.', { campo: 'tecnico_id' });
  }
  return {
    titulo: validar.texto(d.titulo, 'el título', { min: 2, max: 120 }),
    tipo: validar.enumeracion(d.tipo || 'otro', TIPOS_EVENTO, 'el tipo'),
    inicio, fin, tecnicoId,
    notas: validar.texto(d.notas, 'las notas', { max: 1000, opcional: true }),
  };
}

export async function crearEvento(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  const e = await datosEvento(env, s.negocio.id, await leerJson(request));
  const r = await env.DB.prepare(
    'INSERT INTO gp_agenda (negocio_id, tecnico_id, titulo, tipo, inicio, fin, notas, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id'
  ).bind(s.negocio.id, e.tecnicoId, e.titulo, e.tipo, e.inicio, e.fin, e.notas, s.usuario.id).first();
  return json({ ok: true, evento: { id: r.id } }, 201);
}

export async function actualizarEvento(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const e = await datosEvento(env, s.negocio.id, await leerJson(request));
  const r = await env.DB.prepare(
    'UPDATE gp_agenda SET tecnico_id = ?, titulo = ?, tipo = ?, inicio = ?, fin = ?, notas = ?, actualizado_en = ? WHERE id = ? AND negocio_id = ?'
  ).bind(e.tecnicoId, e.titulo, e.tipo, e.inicio, e.fin, e.notas, ahoraIso(), validar.entero(id, 'el evento'), s.negocio.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Evento no encontrado.');
  return json({ ok: true });
}

export async function borrarEvento(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const r = await env.DB.prepare('DELETE FROM gp_agenda WHERE id = ? AND negocio_id = ?').bind(validar.entero(id, 'el evento'), s.negocio.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Evento no encontrado.');
  return json({ ok: true });
}
