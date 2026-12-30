// Orden Express: el cliente pide un servicio desde el link público del negocio, con fotos opcionales.
// Ruta pública: no hay sesión, así que todo se valida aquí y la respuesta no devuelve datos de nadie.
import { json, HttpError, ipDe } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { tokenAleatorio } from '../lib/crypto.js';
import { exigirSesion } from '../lib/auth.js';
import { insertarOrden, tecnicoUnico } from './ordenes.js';
import { coordenadas } from '../lib/servicio.js';
import { obtenerOCrearCliente } from './clientes.js';
import { registrarLeadCompleto } from '../lib/leads.js';
import { enFondo } from '../lib/fondo.js';

export const TIPOS_FOTO = ['frontal', 'trasera', 'izquierda', 'derecha', 'tablero', 'otra'];
const MAX_FOTOS = 8;
const MAX_BYTES_FOTO = 2 * 1024 * 1024;
const MAX_CUERPO = MAX_FOTOS * MAX_BYTES_FOTO + 256 * 1024;
const LIMITE_IP_HORA = 10;
const LIMITE_TEL_HORA = 3;

// Tipo real del archivo según sus primeros bytes (no se confía en lo que dice el navegador).
export function tipoReal(b) {
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return ['image/webp', 'webp'];
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return ['image/png', 'png'];
  return null;
}

async function negocioActivo(env, slug) {
  let s;
  try {
    s = validar.slug(slug);
  } catch {
    throw new HttpError(404, 'Este link no está disponible.');
  }
  const n = await env.DB.prepare("SELECT id, slug, nombre FROM gp_negocios WHERE slug = ? AND estado = 'activo'").bind(s).first();
  if (!n) throw new HttpError(404, 'Este link no está disponible.');
  return n;
}

async function revisarLimites(env, ip, telefono) {
  const desde = new Date(Date.now() - 3600000).toISOString();
  const r = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM gp_express_intentos WHERE ip = ? AND creado_en > ?) AS por_ip,
            (SELECT COUNT(*) FROM gp_express_intentos WHERE telefono = ? AND creado_en > ?) AS por_tel`
  )
    .bind(ip, desde, telefono, desde)
    .first();
  if (r.por_ip >= LIMITE_IP_HORA || r.por_tel >= LIMITE_TEL_HORA) {
    throw new HttpError(429, 'Ya recibimos varios pedidos tuyos en la última hora. Si es urgente, escríbenos por WhatsApp.');
  }
}

export async function crear(request, env, slug) {
  const negocio = await negocioActivo(env, slug);
  const tipo = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!tipo.startsWith('multipart/form-data')) throw new HttpError(415, 'Formulario no válido.');
  if (Number(request.headers.get('Content-Length') || 0) > MAX_CUERPO) {
    throw new HttpError(413, `Las fotos pesan demasiado. Envía hasta ${MAX_FOTOS} fotos de 2 MB cada una.`);
  }
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, 'Formulario no válido.');
  }
  const campo = (k) => {
    const v = form.get(k);
    return typeof v === 'string' ? v : null;
  };

  // Trampa para robots: un campo oculto que una persona nunca llena.
  if (campo('sitio_web')) return json({ ok: true, orden: { numero: null } }, 201);

  // Obligatorios: patente, comuna, dirección, celular, marca, modelo y año. El resto es opcional.
  const telefono = validar.telefono(campo('telefono'), 'tu celular');
  const datosV = {
    patente: validar.patente(campo('patente')),
    marca: validar.texto(campo('marca'), 'la marca', { max: 40 }),
    modelo: validar.texto(campo('modelo'), 'el modelo', { max: 60 }),
    anio: validar.anio(campo('anio')),
  };
  if (!datosV.anio) throw new HttpError(400, 'Falta el año del vehículo.', { campo: 'anio' });
  const direccion = validar.texto(campo('direccion'), 'la dirección', { max: 160 });
  const comuna = validar.texto(campo('comuna'), 'la comuna', { max: 60 });
  const nombre = validar.texto(campo('nombre'), 'tu nombre', { min: 2, max: 80, opcional: true });
  const email = validar.email(campo('email'), 'tu email', { opcional: true });
  const problemaCliente = validar.texto(campo('problema'), 'el problema', { max: 2000, opcional: true });
  // El servicio que el cliente eligió en la lista queda al inicio del problema, para que el taller lo vea.
  const servicio = validar.texto(campo('tipo_servicio'), 'el tipo de servicio', { max: 120, opcional: true });
  const problema = [servicio, problemaCliente].filter(Boolean).join(': ') || null;
  const fecha = validar.fechaHora(campo('fecha_deseada'), 'la fecha deseada');
  // Ubicación opcional: solo si el cliente tocó "Compartir mi ubicación".
  const ubicacion = coordenadas(campo('lat'), campo('lng'));

  // Fotos opcionales: hasta 8, de 2 MB como máximo, solo WebP, JPEG o PNG reales.
  const fotos = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith('foto_') || typeof v === 'string') continue;
    if (!v.size) continue;
    const tipoFoto = k.slice(5);
    if (!TIPOS_FOTO.includes(tipoFoto)) throw new HttpError(400, 'Foto no válida.');
    if (fotos.length >= MAX_FOTOS) throw new HttpError(400, `Envía como máximo ${MAX_FOTOS} fotos.`);
    if (v.size > MAX_BYTES_FOTO) throw new HttpError(413, 'Cada foto debe pesar menos de 2 MB.');
    const bytes = new Uint8Array(await v.arrayBuffer());
    const real = tipoReal(bytes);
    if (!real) throw new HttpError(400, 'Solo se aceptan fotos (JPG, PNG o WebP).');
    fotos.push({ tipo: tipoFoto, bytes, contentType: real[0], ext: real[1] });
  }
  if (fotos.length && !env.FOTOS) throw new HttpError(503, 'Por ahora no podemos recibir fotos. Envía el pedido sin fotos.');

  const ip = ipDe(request);
  await revisarLimites(env, ip, telefono);
  await env.DB.prepare('INSERT INTO gp_express_intentos (negocio_id, ip, telefono) VALUES (?, ?, ?)').bind(negocio.id, ip, telefono).run();

  // Cliente por su celular. El nombre es opcional; si no lo da, se guarda uno provisorio.
  const cliente = await obtenerOCrearCliente(env, negocio.id, {
    nombre: nombre || `Cliente ${telefono.slice(-4)}`, telefono, email, rut: null, direccion, comuna, notas: null,
  });

  // Vehículo por patente. Un pedido anónimo no cambia el dueño ni los datos de un vehículo que ya existe.
  let vehiculo = await env.DB.prepare('SELECT id, cliente_id FROM gp_vehiculos WHERE negocio_id = ? AND patente = ?')
    .bind(negocio.id, datosV.patente)
    .first();
  let avisoPatente = null;
  if (!vehiculo) {
    try {
      vehiculo = await env.DB.prepare(
        'INSERT INTO gp_vehiculos (negocio_id, cliente_id, patente, marca, modelo, anio) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, cliente_id'
      ).bind(negocio.id, cliente.id, datosV.patente, datosV.marca, datosV.modelo, datosV.anio).first();
    } catch (e) {
      if (!String(e.message).includes('UNIQUE')) throw e;
      vehiculo = await env.DB.prepare('SELECT id, cliente_id FROM gp_vehiculos WHERE negocio_id = ? AND patente = ?').bind(negocio.id, datosV.patente).first();
    }
  }
  if (vehiculo.cliente_id !== cliente.id) {
    avisoPatente = 'La patente está registrada con otro cliente. Revisa si el vehículo cambió de dueño.';
  }

  const tecnico = await tecnicoUnico(env, negocio.id);
  const nid = Number(negocio.id);
  const orden = await insertarOrden(env, {
    negocioId: nid, clienteId: cliente.id, vehiculoId: vehiculo.id, tecnico, origen: 'express',
    problema: problema || 'Sin descripción del cliente', direccion, comuna, fecha, tipo: 'domicilio', ubicacion,
    detalleCreada: ['Pedido por Orden Express', nombre ? null : 'el cliente no dejó su nombre', avisoPatente].filter(Boolean).join('. '),
  });

  // Fotos a R2. Si alguna falla, la orden queda igual y se anota en el historial.
  let guardadas = 0;
  for (const f of fotos) {
    const key = `n/${nid}/o/${orden.id}/${tokenAleatorio(12)}.${f.ext}`;
    try {
      await env.FOTOS.put(key, f.bytes, { httpMetadata: { contentType: f.contentType } });
      await env.DB.prepare(
        "INSERT INTO gp_fotos (negocio_id, orden_id, r2_key, tipo, content_type, bytes, origen) VALUES (?, ?, ?, ?, ?, ?, 'express')"
      ).bind(nid, orden.id, key, f.tipo, f.contentType, f.bytes.length).run();
      guardadas++;
    } catch (e) {
      console.error('No se pudo guardar una foto:', e && e.message);
    }
  }
  if (guardadas < fotos.length) {
    await env.DB.prepare("INSERT INTO gp_orden_eventos (negocio_id, orden_id, tipo, detalle) VALUES (?, ?, 'nota', ?)")
      .bind(nid, orden.id, `No se pudieron guardar ${fotos.length - guardadas} de ${fotos.length} fotos`).run();
  }

  const origen = new URL(request.url).origin;
  // Registro opcional en directorio (descuento/cliente) y webhook externo; no bloquea.
  enFondo(request, registrarLeadCompleto(env, {
    fuente: 'orden_express_negocio',
    tipo: 'orden_express_link',
    negocio_slug: negocio.slug,
    nombre: nombre || null,
    telefono,
    email: email || null,
    patente: datosV.patente || null,
    marca: datosV.marca || null,
    modelo: datosV.modelo || null,
    direccion,
    comuna,
    problema,
    orden_numero: orden.numero,
  }));

  return json({
    ok: true,
    orden: { numero: orden.numero, fotos: guardadas, seguimiento: `${origen}/n/${negocio.slug}/seguimiento/${orden.token_seguimiento}/` },
  }, 201);
}

// Seguimiento público: solo el número, el estado y fechas; sin datos personales.
export async function seguimiento(request, env, slug, token) {
  const negocio = await negocioActivo(env, slug);
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token || '')) throw new HttpError(404, 'No encontramos ese pedido.');
  const o = await env.DB.prepare(
    `SELECT o.numero, o.estado, o.fecha_programada, o.creado_en, o.actualizado_en, v.patente, u.nombre AS tecnico_nombre
       FROM gp_ordenes o LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id
      WHERE o.negocio_id = ? AND o.token_seguimiento = ?`
  )
    .bind(negocio.id, token)
    .first();
  if (!o) throw new HttpError(404, 'No encontramos ese pedido.');
  const n = await env.DB.prepare('SELECT nombre, whatsapp, telefono, color_primario FROM gp_negocios WHERE id = ?').bind(negocio.id).first();
  return json({
    ok: true,
    negocio: { nombre: n.nombre, whatsapp: n.whatsapp || n.telefono, color_primario: n.color_primario },
    orden: {
      numero: o.numero,
      estado: o.estado,
      fecha_programada: o.fecha_programada,
      creado_en: o.creado_en,
      actualizado_en: o.actualizado_en,
      patente: o.patente,
      tecnico: o.tecnico_nombre ? o.tecnico_nombre.split(' ')[0] : null,
    },
  });
}

// Foto de una orden: solo para el personal del negocio o el técnico asignado.
export async function verFoto(request, env, id) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(404, 'Foto no encontrada.');
  const f = await env.DB.prepare(
    `SELECT f.r2_key, f.content_type, o.tecnico_id FROM gp_fotos f JOIN gp_ordenes o ON o.id = f.orden_id
      WHERE f.id = ? AND f.negocio_id = ?`
  )
    .bind(validar.entero(id, 'la foto'), s.negocio.id)
    .first();
  const personal = ['dueno', 'operador'].includes(s.usuario.rol);
  if (!f || (!personal && f.tecnico_id !== s.usuario.id) || !env.FOTOS) throw new HttpError(404, 'Foto no encontrada.');
  const obj = await env.FOTOS.get(f.r2_key);
  if (!obj) throw new HttpError(404, 'Foto no encontrada.');
  return new Response(obj.body, {
    headers: {
      'Content-Type': f.content_type,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  });
}

