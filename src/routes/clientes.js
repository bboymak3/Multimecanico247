// Clientes y vehículos de cada negocio. Todo filtrado por el negocio de la sesión.
import { json, leerJson, HttpError, ahoraIso } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion } from '../lib/auth.js';

export const PERSONAL = ['dueno', 'operador'];

// Valida los datos de un cliente.
// Con nombreOpcional, el nombre solo se exige si el cliente resulta ser nuevo.
export function datosCliente(d = {}, { nombreOpcional = false } = {}) {
  return {
    nombre: validar.texto(d.nombre, 'el nombre del cliente', { min: 2, max: 80, opcional: nombreOpcional }),
    telefono: validar.telefono(d.telefono, 'el celular del cliente'),
    email: validar.email(d.email, 'el email del cliente', { opcional: true }),
    rut: validar.rut(d.rut, 'el RUT del cliente'),
    direccion: validar.texto(d.direccion, 'la dirección', { max: 160, opcional: true }),
    comuna: validar.texto(d.comuna, 'la comuna', { max: 60, opcional: true }),
    notas: validar.texto(d.notas, 'las notas', { max: 1000, opcional: true }),
  };
}

export function datosVehiculo(d = {}) {
  return {
    patente: validar.patente(d.patente),
    marca: validar.texto(d.marca, 'la marca', { max: 40, opcional: true }),
    modelo: validar.texto(d.modelo, 'el modelo', { max: 60, opcional: true }),
    anio: validar.anio(d.anio),
    color: validar.texto(d.color, 'el color', { max: 30, opcional: true }),
    notas: validar.texto(d.notas, 'las notas del vehículo', { max: 500, opcional: true }),
  };
}

export async function clienteDelNegocio(env, negocioId, id) {
  const c = await env.DB.prepare(
    'SELECT id, nombre, telefono, email, rut, direccion, comuna, notas, creado_en FROM gp_clientes WHERE id = ? AND negocio_id = ?'
  )
    .bind(id, negocioId)
    .first();
  if (!c) throw new HttpError(404, 'Cliente no encontrado.');
  return c;
}

// Busca el cliente por celular dentro del negocio; si no existe lo crea.
// Si existe, solo completa los datos que estaban vacíos (no pisa lo que ya había).
export async function obtenerOCrearCliente(env, negocioId, datos) {
  const existente = await env.DB.prepare('SELECT * FROM gp_clientes WHERE negocio_id = ? AND telefono = ?')
    .bind(negocioId, datos.telefono)
    .first();
  if (existente) {
    await env.DB.prepare(
      `UPDATE gp_clientes SET email = COALESCE(email, ?), rut = COALESCE(rut, ?), direccion = COALESCE(direccion, ?),
              comuna = COALESCE(comuna, ?), actualizado_en = ? WHERE id = ?`
    )
      .bind(datos.email, datos.rut, datos.direccion, datos.comuna, ahoraIso(), existente.id)
      .run();
    return { ...existente, email: existente.email || datos.email, direccion: existente.direccion || datos.direccion, comuna: existente.comuna || datos.comuna, nuevo: false };
  }
  if (!datos.nombre) throw new HttpError(400, 'Falta el nombre del cliente.', { campo: 'nombre' });
  try {
    const r = await env.DB.prepare(
      `INSERT INTO gp_clientes (negocio_id, nombre, telefono, email, rut, direccion, comuna, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
    )
      .bind(negocioId, datos.nombre, datos.telefono, datos.email, datos.rut, datos.direccion, datos.comuna, datos.notas)
      .first();
    return { ...r, nuevo: true };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      // Otra persona lo creó al mismo tiempo: se usa ese.
      return { ...(await env.DB.prepare('SELECT * FROM gp_clientes WHERE negocio_id = ? AND telefono = ?').bind(negocioId, datos.telefono).first()), nuevo: false };
    }
    throw e;
  }
}

// Busca el vehículo por patente dentro del negocio; si no existe lo crea para el cliente.
// Si la patente ya estaba con otro cliente, el vehículo pasa al cliente actual (cambio de dueño).
export async function obtenerOCrearVehiculo(env, negocioId, clienteId, datos) {
  const v = await env.DB.prepare('SELECT * FROM gp_vehiculos WHERE negocio_id = ? AND patente = ?')
    .bind(negocioId, datos.patente)
    .first();
  if (v) {
    await env.DB.prepare(
      `UPDATE gp_vehiculos SET cliente_id = ?, marca = COALESCE(?, marca), modelo = COALESCE(?, modelo),
              anio = COALESCE(?, anio), color = COALESCE(?, color), actualizado_en = ? WHERE id = ?`
    )
      .bind(clienteId, datos.marca, datos.modelo, datos.anio, datos.color, ahoraIso(), v.id)
      .run();
    return { ...v, cliente_id: clienteId };
  }
  try {
    return await env.DB.prepare(
      `INSERT INTO gp_vehiculos (negocio_id, cliente_id, patente, marca, modelo, anio, color, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
    )
      .bind(negocioId, clienteId, datos.patente, datos.marca, datos.modelo, datos.anio, datos.color, datos.notas)
      .first();
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      return env.DB.prepare('SELECT * FROM gp_vehiculos WHERE negocio_id = ? AND patente = ?').bind(negocioId, datos.patente).first();
    }
    throw e;
  }
}

function errorUnico(e, mensaje, campo) {
  if (String(e && e.message).includes('UNIQUE')) throw new HttpError(409, mensaje, { campo });
  throw e;
}

export async function listar(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  const q = (new URL(request.url).searchParams.get('q') || '').trim().slice(0, 60);
  const digitos = q.replace(/\D/g, '');
  const patente = q.toUpperCase().replace(/[\s.·-]/g, '');
  const filas = await env.DB.prepare(
    `SELECT c.id, c.nombre, c.telefono, c.email, c.comuna,
            (SELECT COUNT(*) FROM gp_vehiculos v WHERE v.cliente_id = c.id) AS vehiculos,
            (SELECT COUNT(*) FROM gp_ordenes o WHERE o.cliente_id = c.id) AS ordenes,
            (SELECT group_concat(v.patente, ', ') FROM gp_vehiculos v WHERE v.cliente_id = c.id) AS patentes
       FROM gp_clientes c
      WHERE c.negocio_id = ?1
        AND (?2 = '' OR instr(lower(c.nombre), lower(?2)) > 0
             OR (?3 <> '' AND instr(c.telefono, ?3) > 0)
             OR EXISTS (SELECT 1 FROM gp_vehiculos v WHERE v.cliente_id = c.id AND ?4 <> '' AND instr(v.patente, ?4) > 0))
      ORDER BY c.id DESC LIMIT 100`
  )
    .bind(s.negocio.id, q, digitos.length >= 3 ? digitos : '', patente.length >= 3 ? patente : '')
    .all();
  return json({ ok: true, clientes: filas.results });
}

// Búsqueda exacta por celular, para el formulario de orden nueva.
export async function buscarPorTelefono(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  let tel;
  try {
    tel = validar.telefono(new URL(request.url).searchParams.get('telefono'));
  } catch {
    return json({ ok: true, cliente: null });
  }
  const c = await env.DB.prepare('SELECT id, nombre, telefono, email, rut, direccion, comuna FROM gp_clientes WHERE negocio_id = ? AND telefono = ?')
    .bind(s.negocio.id, tel)
    .first();
  if (!c) return json({ ok: true, cliente: null });
  const v = await env.DB.prepare('SELECT id, patente, marca, modelo, anio, color FROM gp_vehiculos WHERE cliente_id = ? ORDER BY id DESC')
    .bind(c.id)
    .all();
  return json({ ok: true, cliente: c, vehiculos: v.results });
}

export async function crear(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  const datos = datosCliente(await leerJson(request));
  try {
    const c = await env.DB.prepare(
      `INSERT INTO gp_clientes (negocio_id, nombre, telefono, email, rut, direccion, comuna, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, nombre, telefono`
    )
      .bind(s.negocio.id, datos.nombre, datos.telefono, datos.email, datos.rut, datos.direccion, datos.comuna, datos.notas)
      .first();
    return json({ ok: true, cliente: c }, 201);
  } catch (e) {
    errorUnico(e, 'Ya tienes un cliente con ese celular.', 'telefono');
  }
}

export async function ver(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const c = await clienteDelNegocio(env, s.negocio.id, validar.entero(id, 'el cliente'));
  const v = await env.DB.prepare(
    'SELECT id, patente, marca, modelo, anio, color, notas FROM gp_vehiculos WHERE cliente_id = ? AND negocio_id = ? ORDER BY id DESC'
  )
    .bind(c.id, s.negocio.id)
    .all();
  const o = await env.DB.prepare(
    `SELECT o.id, o.numero, o.estado, o.problema, o.creado_en, v.patente, u.nombre AS tecnico_nombre
       FROM gp_ordenes o LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id
      WHERE o.cliente_id = ? AND o.negocio_id = ? ORDER BY o.id DESC LIMIT 30`
  )
    .bind(c.id, s.negocio.id)
    .all();
  return json({ ok: true, cliente: c, vehiculos: v.results, ordenes: o.results });
}

export async function actualizar(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const c = await clienteDelNegocio(env, s.negocio.id, validar.entero(id, 'el cliente'));
  const d = datosCliente(await leerJson(request));
  try {
    await env.DB.prepare(
      `UPDATE gp_clientes SET nombre = ?, telefono = ?, email = ?, rut = ?, direccion = ?, comuna = ?, notas = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ?`
    )
      .bind(d.nombre, d.telefono, d.email, d.rut, d.direccion, d.comuna, d.notas, ahoraIso(), c.id, s.negocio.id)
      .run();
  } catch (e) {
    errorUnico(e, 'Ya tienes otro cliente con ese celular.', 'telefono');
  }
  return json({ ok: true });
}

export async function crearVehiculo(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const c = await clienteDelNegocio(env, s.negocio.id, validar.entero(id, 'el cliente'));
  const d = datosVehiculo(await leerJson(request));
  try {
    const v = await env.DB.prepare(
      `INSERT INTO gp_vehiculos (negocio_id, cliente_id, patente, marca, modelo, anio, color, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, patente`
    )
      .bind(s.negocio.id, c.id, d.patente, d.marca, d.modelo, d.anio, d.color, d.notas)
      .first();
    return json({ ok: true, vehiculo: v }, 201);
  } catch (e) {
    errorUnico(e, 'Esa patente ya está registrada en tu negocio.', 'patente');
  }
}

export async function actualizarVehiculo(request, env, id) {
  const s = await exigirSesion(env, request, PERSONAL);
  const vid = validar.entero(id, 'el vehículo');
  const d = datosVehiculo(await leerJson(request));
  let r;
  try {
    r = await env.DB.prepare(
      `UPDATE gp_vehiculos SET patente = ?, marca = ?, modelo = ?, anio = ?, color = ?, notas = ?, actualizado_en = ?
        WHERE id = ? AND negocio_id = ?`
    )
      .bind(d.patente, d.marca, d.modelo, d.anio, d.color, d.notas, ahoraIso(), vid, s.negocio.id)
      .run();
  } catch (e) {
    errorUnico(e, 'Esa patente ya está registrada en tu negocio.', 'patente');
  }
  if (!r.meta.changes) throw new HttpError(404, 'Vehículo no encontrado.');
  return json({ ok: true });
}

// Búsqueda exacta por patente, para el formulario de orden nueva.
export async function buscarPatente(request, env) {
  const s = await exigirSesion(env, request, PERSONAL);
  let patente;
  try {
    patente = validar.patente(new URL(request.url).searchParams.get('patente'));
  } catch {
    return json({ ok: true, vehiculo: null });
  }
  const v = await env.DB.prepare(
    `SELECT v.id, v.patente, v.marca, v.modelo, v.anio, v.color, c.id AS cliente_id, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono,
            c.email AS cliente_email, c.direccion AS cliente_direccion, c.comuna AS cliente_comuna
       FROM gp_vehiculos v JOIN gp_clientes c ON c.id = v.cliente_id
      WHERE v.negocio_id = ? AND v.patente = ?`
  )
    .bind(s.negocio.id, patente)
    .first();
  return json({ ok: true, vehiculo: v || null });
}
