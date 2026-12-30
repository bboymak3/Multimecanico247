// API pública de las Solicitudes Express globales.
// El formulario vive en el directorio mecanico247.pages.dev (y en /solicitud/ de este worker);
// por eso estas rutas aceptan peticiones de otros orígenes, pero solo de una lista cerrada
// de dominios propios. No hay sesión: todo se valida aquí y la respuesta no expone
// datos personales del cliente ni de los técnicos.
import { json, HttpError, ipDe, ahoraIso, leerJson } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { coordenadas } from '../lib/servicio.js';
import { notificarNuevaSolicitud } from '../lib/push.js';
import { expirarVencidas } from './solicitudes.js';
import { registrarLeadCompleto } from '../lib/leads.js';
import { enFondo } from '../lib/fondo.js';
import { sha256 } from '../lib/crypto.js';

const LIMITE_IP_HORA = 10;
const LIMITE_TEL_HORA = 3;
const MINUTOS_EXPIRACION = 10;
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I para leerlo sin confusiones

// Orígenes con permiso para llamar a la API pública: el propio worker y los sitios del directorio.
export function origenesPermitidos(env) {
  const propios = new Set(['https://app.mecanico247.com', 'https://multimecanico247.activo.workers.dev']);
  for (const o of String(env.PUBLICO_ORIGENES || '').split(',')) {
    const s = o.trim();
    if (s) propios.add(s);
  }
  propios.add('https://mecanico247.pages.dev');
  propios.add('https://ensantiago.mecanico247.com');
  propios.add('https://mecanico247.en-santiago.com');
  return propios;
}

function cabecerasCors(request, env) {
  const origen = request.headers.get('Origin');
  if (!origen || !origenesPermitidos(env).has(origen)) return null;
  return {
    'Access-Control-Allow-Origin': origen,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

// Respuesta al OPTIONS previo (preflight) del navegador.
export function preflight(request, env) {
  const cors = cabecerasCors(request, env);
  return new Response(null, { status: cors ? 204 : 403, headers: cors || {} });
}

// Las escrituras públicas solo se aceptan desde los orígenes de la lista.
function exigirOrigenPublico(request, env) {
  const origen = request.headers.get('Origin');
  if (origen && origenesPermitidos(env).has(origen)) return;
  // Mismo origen (formulario del worker) también vale.
  if (origen === new URL(request.url).origin) return;
  if (!origen) return; // llamadas sin navegador (curl, pruebas): siguen sujetas a los límites por IP
  throw new HttpError(403, 'Origen no permitido.');
}

async function revisarLimites(env, ip, telefono) {
  const desde = new Date(Date.now() - 3600000).toISOString();
  const r = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM gp_solicitud_intentos WHERE ip = ? AND creado_en > ?) AS por_ip,
            (SELECT COUNT(*) FROM gp_solicitud_intentos WHERE telefono = ? AND creado_en > ?) AS por_tel`
  ).bind(ip, desde, telefono, desde).first();
  if (r.por_ip >= LIMITE_IP_HORA || r.por_tel >= LIMITE_TEL_HORA) {
    throw new HttpError(429, 'Ya recibimos varios pedidos tuyos en la última hora. Si es urgente, intenta más tarde.');
  }
}

function nuevoCodigo() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let s = '';
  for (const b of bytes) s += ALFABETO_CODIGO[b % ALFABETO_CODIGO.length];
  return `SOL-${s}`;
}

// POST /api/v1/publico/solicitudes — crea la solicitud y avisa a todos los técnicos activos.
export async function crear(request, env) {
  exigirOrigenPublico(request, env);
  const d = await leerJson(request, 8 * 1024);

  // Trampa para robots: campo que una persona nunca llena.
  if (d.sitio_web) return json({ ok: true, codigo: null }, 201, cabecerasCors(request, env) || {});

  const telefono = validar.telefono(d.telefono, 'tu celular');
  const datos = {
    patente: validar.patente(d.patente),
    marca: validar.texto(d.marca, 'la marca', { max: 40, opcional: true }),
    modelo: validar.texto(d.modelo, 'el modelo', { max: 60, opcional: true }),
    anio: validar.anio(d.anio),
    nombre: validar.texto(d.nombre, 'tu nombre', { min: 2, max: 80, opcional: true }),
    email: validar.email(d.email, 'tu email', { opcional: true }),
    comuna: validar.texto(d.comuna, 'la comuna', { max: 60 }),
    direccion: validar.texto(d.direccion, 'la dirección', { min: 4, max: 160 }),
    tipo_servicio: validar.texto(d.tipo_servicio, 'el tipo de servicio', { max: 60, opcional: true }),
    problema: validar.texto(d.problema, 'el problema', { max: 2000, opcional: true }),
    urgencia: d.urgencia === 1 || d.urgencia === '1' || d.urgencia === true ? 1 : 0,
  };
  const ubicacion = coordenadas(d.lat, d.lng);

  const ip = ipDe(request);
  await revisarLimites(env, ip, telefono);
  await env.DB.prepare('INSERT INTO gp_solicitud_intentos (ip, telefono) VALUES (?, ?)').bind(ip, telefono).run();

  // Código único legible para el seguimiento del cliente.
  let fila;
  for (let intento = 0; intento < 5; intento++) {
    try {
      fila = await env.DB.prepare(
        `INSERT INTO gp_solicitudes (codigo, patente, marca, modelo, anio, nombre, telefono, email, comuna, direccion,
                                     tipo_servicio, problema, urgencia, lat, lng, expira_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, codigo`
      ).bind(nuevoCodigo(), datos.patente, datos.marca, datos.modelo, datos.anio, datos.nombre, telefono,
        datos.email, datos.comuna, datos.direccion, datos.tipo_servicio, datos.problema, datos.urgencia,
        ubicacion ? ubicacion.lat : null, ubicacion ? ubicacion.lng : null,
        new Date(Date.now() + MINUTOS_EXPIRACION * 60000).toISOString()).first();
      break;
    } catch (e) {
      if (!String(e.message).includes('UNIQUE')) throw e; // reintenta solo si el código salió repetido
    }
  }
  if (!fila) throw new HttpError(500, 'No pudimos crear la solicitud. Intenta de nuevo.');
  const s = { id: fila.id, codigo: fila.codigo, ...datos, urgencia: datos.urgencia };

  await env.DB.prepare("INSERT INTO gp_solicitud_eventos (solicitud_id, evento, detalle) VALUES (?, 'creada', ?)")
    .bind(s.id, 'Solicitud recibida desde el directorio').run();

  // Aviso push a todos los técnicos activos con notificaciones. Si no hay ninguno
  // registrado, la solicitud queda visible igual en la app de los técnicos.
  let notificados = 0;
  try {
    notificados = await notificarNuevaSolicitud(env, s);
  } catch (e) {
    console.error('No se pudieron enviar las notificaciones:', e && e.message);
  }
  if (notificados > 0) {
    await env.DB.batch([
      env.DB.prepare("UPDATE gp_solicitudes SET estado = 'notificada', notificada_en = ? WHERE id = ?")
        .bind(ahoraIso(), s.id),
      env.DB.prepare("INSERT INTO gp_solicitud_eventos (solicitud_id, evento, detalle) VALUES (?, 'notificada', ?)")
        .bind(s.id, `${notificados} técnico${notificados === 1 ? '' : 's'} avisado${notificados === 1 ? '' : 's'}`),
    ]);
  }

  const origen = new URL(request.url).origin;
  // Registro opcional en directorio (descuento/cliente) y webhook externo; no bloquea.
  enFondo(request, registrarLeadCompleto(env, {
    fuente: 'directorio_global',
    tipo: 'solicitud_express_app',
    nombre: datos.nombre || null,
    telefono,
    email: datos.email || null,
    patente: datos.patente || null,
    marca: datos.marca || null,
    modelo: datos.modelo || null,
    direccion: datos.direccion,
    comuna: datos.comuna,
    problema: datos.problema || null,
    codigo_solicitud: s.codigo,
  }));

  return json({
    ok: true,
    codigo: s.codigo,
    notificados,
    seguimiento: `${origen}/seguimiento/?codigo=${encodeURIComponent(s.codigo)}`,
  }, 201, cabecerasCors(request, env) || {});
}

const DIAS_PATENTE = 30;
const LIMITE_CONSULTAS_HORA = 20;

// Límite de consultas del seguimiento: 20 patentes o códigos distintos por conexión cada hora.
// Repetir la misma consulta (la página se actualiza sola cada 30 segundos) no cuenta.
async function limiteSeguimiento(env, ip, dato) {
  const desde = new Date(Date.now() - 3600000).toISOString();
  const huella = (await sha256(`seguimiento:${dato}`)).slice(0, 32);
  const r = await env.DB.prepare(
    `SELECT COUNT(DISTINCT detalle) AS distintas, SUM(CASE WHEN detalle = ? THEN 1 ELSE 0 END) AS esta
       FROM gp_auditoria WHERE accion = 'seguimiento.publico' AND ip = ? AND creado_en > ?`
  ).bind(huella, ip, desde).first();
  if (r && r.esta) return;
  if (r && r.distintas >= LIMITE_CONSULTAS_HORA) {
    throw new HttpError(429, 'Hiciste muchas consultas seguidas. Espera un rato e intenta de nuevo.');
  }
  await env.DB.prepare("INSERT INTO gp_auditoria (accion, detalle, ip) VALUES ('seguimiento.publico', ?, ?)").bind(huella, ip).run();
}

// GET /api/v1/publico/seguimiento?codigo=SOL-XXXX | ?patente=ABCD12
// Solo datos seguros para el cliente: estado, fechas, comuna y el nombre del negocio
// y del técnico cuando ya fue aceptada. Ni dirección, ni teléfono, ni apellidos.
export async function seguimiento(request, env) {
  await expirarVencidas(env); // vence las que nadie aceptó, para que el cliente vea el estado real
  const p = new URL(request.url).searchParams;
  const codigo = p.get('codigo') ? validar.texto(p.get('codigo'), 'el código', { min: 6, max: 20 }) : null;
  const patente = p.get('patente') ? validar.patente(p.get('patente')) : null;
  if (!codigo && !patente) throw new HttpError(400, 'Escribe tu patente o tu código de seguimiento.');
  await limiteSeguimiento(env, ipDe(request), codigo || patente);

  // Por patente solo se ven las solicitudes de los últimos 30 días; con el código, cualquiera.
  const desde = new Date(Date.now() - DIAS_PATENTE * 86400000).toISOString();
  const s = await env.DB.prepare(`
    SELECT s.id, s.codigo, s.estado, s.comuna, s.tipo_servicio, s.urgencia, s.creado_en, s.aceptada_en,
           s.negocio_id, s.orden_id
      FROM gp_solicitudes s
     WHERE ${codigo ? 's.codigo = ?' : 's.patente = ? AND s.creado_en > ?'}
     ORDER BY s.id DESC LIMIT 1`
  ).bind(...(codigo ? [codigo] : [patente, desde])).first();
  if (!s) throw new HttpError(404, 'No encontramos solicitudes con ese dato. Revisa la patente o el código.');

  let orden = null;
  if (s.orden_id) {
    orden = await env.DB.prepare(`
      SELECT o.numero, o.estado, o.creado_en AS orden_creada, o.actualizado_en,
             n.nombre AS negocio_nombre,
             (SELECT nombre FROM gp_usuarios WHERE id = o.tecnico_id) AS tecnico
        FROM gp_ordenes o JOIN gp_negocios n ON n.id = o.negocio_id
       WHERE o.id = ?`
    ).bind(s.orden_id).first();
    // El nombre del técnico solo se muestra a quien tiene el código; con la patente, que cualquiera puede ver, no.
    if (orden) orden.tecnico = codigo && orden.tecnico ? orden.tecnico.split(' ')[0] : null;
  }

  return json({
    ok: true,
    solicitud: {
      codigo: s.codigo,
      estado: s.estado,
      tipo_servicio: s.tipo_servicio,
      urgencia: s.urgencia,
      comuna: s.comuna,
      creado_en: s.creado_en,
      aceptada_en: s.aceptada_en,
    },
    orden: orden && {
      numero: orden.numero,
      estado: orden.estado,
      negocio: orden.negocio_nombre,
      tecnico: orden.tecnico,
      creado_en: orden.orden_creada,
      actualizado_en: orden.actualizado_en,
    },
  }, 200, cabecerasCors(request, env) || {});
}
