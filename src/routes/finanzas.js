// Finanzas del negocio: resumen del mes, liquidaciones de técnicos, adelantos y gastos.
// La regla es la de globalprov2: el técnico gana su comisión (40 % por defecto) sobre la mano de obra.
// Los repuestos no dan comisión y el domicilio es 100 % para el técnico. Los adelantos se descuentan al liquidar.
import { json, leerJson, HttpError, ahoraIso } from '../lib/http.js';
import { validar } from '../lib/validar.js';
import { exigirSesion } from '../lib/auth.js';
import { asegurarSeguimiento, recordatorioPago, saldoPendiente } from '../lib/mensajes.js';

const CATEGORIAS_GASTO = ['combustible', 'repuestos', 'herramientas', 'arriendo', 'sueldos', 'servicios', 'publicidad', 'otros'];
const METODOS_LIQ = ['efectivo', 'transferencia', 'otro'];

// Cálculo de una orden para el técnico.
export function calcular(o, porcentaje) {
  const final = Number(o.monto_final || 0);
  const repuestos = Number(o.monto_repuestos || 0);
  const domicilio = Number(o.monto_domicilio || 0);
  const base = Math.max(0, final - repuestos - domicilio);
  const comision = Math.round((base * Number(porcentaje)) / 100);
  return { monto_final: final, monto_repuestos: repuestos, monto_domicilio: domicilio, base, comision, pago: comision + domicilio };
}

// Comisión que corresponde a cada técnico. Si el dueño es el único técnico activo del negocio,
// trabaja solo y todo es para él: 100 %. Si no, la comisión guardada de cada uno (40 % por defecto).
export async function porcentajes(env, negocioId) {
  const r = (await env.DB.prepare(
    'SELECT id, rol FROM gp_usuarios WHERE negocio_id = ? AND activo = 1 AND es_tecnico = 1 LIMIT 2'
  ).bind(negocioId).all()).results;
  const solo = r.length === 1 && r[0].rol === 'dueno' ? r[0].id : null;
  const pct = (id, guardado) => (solo !== null && id === solo ? 100 : guardado ?? 40);
  pct.solo = solo;
  return pct;
}

// Mes AAAA-MM; por defecto el actual en Chile.
function mesValido(v) {
  if (!v) {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
    return `${p.find((x) => x.type === 'year').value}-${p.find((x) => x.type === 'month').value}`;
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new HttpError(400, 'El mes no es válido.', { campo: 'mes' });
  return v;
}

// Diferencia de horas de Chile con UTC a mediados del mes (−3 en verano, −4 en invierno).
function desfaseChile(mes) {
  const fecha = new Date(`${mes}-15T12:00:00Z`);
  const t = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', timeZoneName: 'shortOffset' }).formatToParts(fecha)
    .find((x) => x.type === 'timeZoneName').value; // "GMT-3"
  const m = t.match(/GMT([+-]\d+)/);
  return m ? Number(m[1]) : -3;
}

// Órdenes terminadas que aún no se liquidan. Las que tienen un monto por aprobar quedan aparte.
async function ordenesPorLiquidar(env, negocioId, tecnicoId = null) {
  const r = await env.DB.prepare(
    `SELECT o.id, o.numero, o.estado, o.completada_en, o.monto_final, o.monto_repuestos, o.monto_domicilio, o.propuesta_estado,
            o.tecnico_id, u.nombre AS tecnico_nombre, u.comision_porcentaje, c.nombre AS cliente_nombre, v.patente
       FROM gp_ordenes o
       JOIN gp_usuarios u ON u.id = o.tecnico_id
       JOIN gp_clientes c ON c.id = o.cliente_id
       LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
      WHERE o.negocio_id = ? AND o.estado IN ('completada', 'cerrada') AND (? IS NULL OR o.tecnico_id = ?)
        AND NOT EXISTS (SELECT 1 FROM gp_liquidacion_ordenes lo WHERE lo.orden_id = o.id AND lo.activa = 1)
      ORDER BY o.completada_en, o.id`
  )
    .bind(negocioId, tecnicoId, tecnicoId)
    .all();
  return r.results;
}

async function adelantosPendientes(env, negocioId, tecnicoId = null) {
  const r = await env.DB.prepare(
    `SELECT a.id, a.tecnico_id, a.monto, a.concepto, a.fecha, a.creado_en FROM gp_adelantos a
      WHERE a.negocio_id = ? AND a.estado = 'pendiente' AND (? IS NULL OR a.tecnico_id = ?) ORDER BY a.fecha, a.id`
  )
    .bind(negocioId, tecnicoId, tecnicoId)
    .all();
  return r.results;
}

const dueno = (env, request) => exigirSesion(env, request, ['dueno']);

// ---------- Resumen del mes ----------
export async function resumen(request, env) {
  const s = await dueno(env, request);
  const mes = mesValido(new URL(request.url).searchParams.get('mes'));
  const off = `${desfaseChile(mes) >= 0 ? '+' : ''}${desfaseChile(mes)} hours`;
  const nid = s.negocio.id;

  const ordenes = (await env.DB.prepare(
    `SELECT o.id, o.monto_final, o.monto_cobrado, o.monto_repuestos, o.monto_domicilio, o.tecnico_id,
            u.nombre AS tecnico_nombre, u.comision_porcentaje
       FROM gp_ordenes o LEFT JOIN gp_usuarios u ON u.id = o.tecnico_id
      WHERE o.negocio_id = ? AND o.estado IN ('completada', 'cerrada') AND o.completada_en IS NOT NULL
        AND substr(datetime(o.completada_en, ?), 1, 7) = ?`
  ).bind(nid, off, mes).all()).results;

  const pct = await porcentajes(env, nid);
  let ingresos = 0, cobrado = 0, repuestos = 0, comisiones = 0, domicilios = 0, pagoDueno = 0;
  const porTecnico = new Map();
  for (const o of ordenes) {
    const c = calcular(o, pct(o.tecnico_id, o.comision_porcentaje));
    if (pct.solo !== null && o.tecnico_id === pct.solo) pagoDueno += c.pago;
    ingresos += c.monto_final;
    cobrado += Number(o.monto_cobrado || 0);
    repuestos += c.monto_repuestos;
    comisiones += c.comision;
    domicilios += c.monto_domicilio;
    if (o.tecnico_id) {
      const t = porTecnico.get(o.tecnico_id) || { tecnico_id: o.tecnico_id, nombre: o.tecnico_nombre, ordenes: 0, generado: 0, a_pagar: 0 };
      t.ordenes++; t.generado += c.monto_final; t.a_pagar += c.pago;
      porTecnico.set(o.tecnico_id, t);
    }
  }
  const gastos = (await env.DB.prepare(
    'SELECT categoria, COUNT(*) AS n, SUM(monto) AS total FROM gp_gastos WHERE negocio_id = ? AND substr(fecha, 1, 7) = ? GROUP BY categoria ORDER BY total DESC'
  ).bind(nid, mes).all()).results;
  const totalGastos = gastos.reduce((a, g) => a + Number(g.total || 0), 0);

  // Lo que los clientes deben hoy, sin importar el mes.
  const deuda = await env.DB.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(MAX(0, COALESCE(monto_final, 0) - COALESCE(monto_cobrado, 0))), 0) AS total
       FROM gp_ordenes WHERE negocio_id = ? AND estado IN ('completada', 'cerrada') AND estado_pago IN ('pendiente', 'parcial')`
  ).bind(nid).first();

  return json({
    ok: true,
    mes,
    ordenes_terminadas: ordenes.length,
    ingresos,
    cobrado,
    repuestos,
    trabaja_solo: pct.solo !== null,
    // Si el dueño trabaja solo, lo que "se paga" a sí mismo es su propia ganancia, no un costo.
    pago_tecnicos: comisiones + domicilios - pagoDueno,
    gastos: totalGastos,
    utilidad: ingresos - repuestos - (comisiones + domicilios - pagoDueno) - totalGastos,
    gastos_por_categoria: gastos,
    por_tecnico: [...porTecnico.values()].sort((a, b) => b.generado - a.generado),
    por_cobrar: { ordenes: deuda.n, total: deuda.total },
  });
}

// ---------- Por cobrar a los clientes ----------
// Órdenes terminadas con pago pendiente, cada una con su recordatorio de WhatsApp ya escrito.
export async function porCobrar(request, env) {
  const s = await dueno(env, request);
  const filas = (await env.DB.prepare(
    `SELECT o.id, o.negocio_id, o.numero, o.token_seguimiento, o.estado_pago, o.monto_final, o.monto_cobrado, o.completada_en,
            c.nombre AS cliente_nombre, c.telefono AS cliente_telefono, v.patente, v.marca, v.modelo, v.anio
       FROM gp_ordenes o JOIN gp_clientes c ON c.id = o.cliente_id LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
      WHERE o.negocio_id = ? AND o.estado IN ('completada', 'cerrada') AND o.estado_pago IN ('pendiente', 'parcial')
        AND COALESCE(o.monto_final, 0) > COALESCE(o.monto_cobrado, 0)
      ORDER BY o.completada_en, o.id LIMIT 200`
  ).bind(s.negocio.id).all()).results;
  const origen = new URL(request.url).origin;
  const ordenes = [];
  for (const o of filas) {
    await asegurarSeguimiento(env, o);
    const m = recordatorioPago(o, s.negocio, `${origen}/n/${s.negocio.slug}/seguimiento/${o.token_seguimiento}/`);
    ordenes.push({ id: o.id, numero: o.numero, cliente_nombre: o.cliente_nombre, patente: o.patente, completada_en: o.completada_en, saldo: saldoPendiente(o), recordatorio: m.link });
  }
  return json({ ok: true, ordenes, total: ordenes.reduce((a, o) => a + o.saldo, 0) });
}

// ---------- Liquidaciones ----------
// Lo que se le debe a cada técnico: sus órdenes terminadas sin liquidar, menos sus adelantos pendientes.
export async function porLiquidar(request, env) {
  const s = await dueno(env, request);
  const ordenes = await ordenesPorLiquidar(env, s.negocio.id);
  const adelantos = await adelantosPendientes(env, s.negocio.id);
  const pct = await porcentajes(env, s.negocio.id);
  const tecnicos = new Map();
  const fila = (id, nombre, guardado) => {
    if (!tecnicos.has(id)) tecnicos.set(id, { tecnico_id: id, nombre, comision_porcentaje: pct(id, guardado), trabaja_solo: id === pct.solo, ordenes: [], bloqueadas: [], adelantos: [], total_pago: 0, total_adelantos: 0 });
    return tecnicos.get(id);
  };
  for (const o of ordenes) {
    const t = fila(o.tecnico_id, o.tecnico_nombre, o.comision_porcentaje);
    const item = { id: o.id, numero: o.numero, estado: o.estado, completada_en: o.completada_en, cliente_nombre: o.cliente_nombre, patente: o.patente };
    if (o.propuesta_estado === 'pendiente' || o.monto_final === null) {
      t.bloqueadas.push({ ...item, motivo: o.propuesta_estado === 'pendiente' ? 'Monto propuesto por aprobar' : 'Sin monto final' });
      continue;
    }
    const c = calcular(o, t.comision_porcentaje);
    t.ordenes.push({ ...item, ...c });
    t.total_pago += c.pago;
  }
  if (adelantos.length) {
    const nombres = (await env.DB.prepare('SELECT id, nombre, comision_porcentaje FROM gp_usuarios WHERE negocio_id = ?').bind(s.negocio.id).all()).results;
    const porId = new Map(nombres.map((u) => [u.id, u]));
    for (const a of adelantos) {
      const u = porId.get(a.tecnico_id);
      const t = fila(a.tecnico_id, u ? u.nombre : '—', u ? u.comision_porcentaje : 40);
      t.adelantos.push(a);
      t.total_adelantos += a.monto;
    }
  }
  const lista = [...tecnicos.values()].map((t) => ({ ...t, neto: Math.max(0, t.total_pago - t.total_adelantos), saldo_adelantos: Math.max(0, t.total_adelantos - t.total_pago) }));
  return json({ ok: true, tecnicos: lista.sort((a, b) => b.total_pago - a.total_pago) });
}

export async function liquidar(request, env) {
  const s = await dueno(env, request);
  const nid = s.negocio.id;
  const d = await leerJson(request);
  const tecnicoId = validar.entero(d.tecnico_id, 'el técnico');
  if (!Array.isArray(d.orden_ids) || !d.orden_ids.length || d.orden_ids.length > 300) {
    throw new HttpError(400, 'Elige las órdenes a liquidar.', { campo: 'orden_ids' });
  }
  const ids = [...new Set(d.orden_ids.map((x) => validar.entero(x, 'la orden')))];
  const metodo = d.metodo_pago ? validar.enumeracion(d.metodo_pago, METODOS_LIQ, 'cómo le pagas') : null;
  const notas = validar.texto(d.notas, 'las notas', { max: 500, opcional: true });

  const tecnico = await env.DB.prepare('SELECT id, nombre, comision_porcentaje FROM gp_usuarios WHERE id = ? AND negocio_id = ?').bind(tecnicoId, nid).first();
  if (!tecnico) throw new HttpError(404, 'Técnico no encontrado.');
  const pendientes = new Map((await ordenesPorLiquidar(env, nid, tecnicoId)).map((o) => [o.id, o]));
  const elegidas = ids.map((id) => pendientes.get(id));
  if (elegidas.some((o) => !o)) throw new HttpError(409, 'Alguna orden ya se liquidó o no es de este técnico. Recarga e intenta de nuevo.');
  if (elegidas.some((o) => o.propuesta_estado === 'pendiente' || o.monto_final === null)) {
    throw new HttpError(409, 'Alguna orden tiene el monto por aprobar o sin monto final.');
  }

  const pct = (await porcentajes(env, nid))(tecnico.id, tecnico.comision_porcentaje);
  const calc = elegidas.map((o) => ({ o, c: calcular(o, pct) }));
  const totalBase = calc.reduce((a, x) => a + x.c.base, 0);
  const totalComision = calc.reduce((a, x) => a + x.c.comision, 0);
  const totalDomicilio = calc.reduce((a, x) => a + x.c.monto_domicilio, 0);
  const totalPago = totalComision + totalDomicilio;
  const adelantos = await adelantosPendientes(env, nid, tecnicoId);
  const totalAdelantos = adelantos.reduce((a, x) => a + x.monto, 0);
  const neto = Math.max(0, totalPago - totalAdelantos);
  const saldo = Math.max(0, totalAdelantos - totalPago);

  const liqId = `(SELECT MAX(id) FROM gp_liquidaciones WHERE negocio_id = ${Number(nid)} AND tecnico_id = ${Number(tecnicoId)})`;
  const lote = [
    env.DB.prepare(
      `INSERT INTO gp_liquidaciones (negocio_id, tecnico_id, porcentaje, total_base, total_comision, total_domicilio, total_adelantos, neto, metodo_pago, notas, creado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(nid, tecnicoId, pct, totalBase, totalComision, totalDomicilio, totalAdelantos, neto, metodo, notas, s.usuario.id),
    ...calc.map(({ o, c }) => env.DB.prepare(
      `INSERT INTO gp_liquidacion_ordenes (negocio_id, liquidacion_id, orden_id, monto_final, monto_repuestos, monto_domicilio, base, comision)
       VALUES (?, ${liqId}, ?, ?, ?, ?, ?, ?)`
    ).bind(nid, o.id, c.monto_final, c.monto_repuestos, c.monto_domicilio, c.base, c.comision)),
  ];
  if (adelantos.length) {
    lote.push(env.DB.prepare(
      `UPDATE gp_adelantos SET estado = 'descontado', liquidacion_id = ${liqId}
        WHERE negocio_id = ? AND tecnico_id = ? AND estado = 'pendiente' AND id IN (${adelantos.map(() => '?').join(',')})`
    ).bind(nid, tecnicoId, ...adelantos.map((a) => a.id)));
  }
  if (saldo > 0) {
    // Los adelantos superan lo ganado: el saldo queda como un adelanto nuevo para la próxima liquidación.
    lote.push(env.DB.prepare(
      `INSERT INTO gp_adelantos (negocio_id, tecnico_id, monto, concepto, fecha, origen_liquidacion_id, creado_por)
       VALUES (?, ?, ?, 'Saldo de adelantos de la liquidación anterior', ?, ${liqId}, ?)`
    ).bind(nid, tecnicoId, saldo, ahoraIso().slice(0, 10), s.usuario.id));
  }
  try {
    await env.DB.batch(lote);
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'Alguna orden ya se liquidó. Recarga e intenta de nuevo.');
    throw e;
  }
  const liq = await env.DB.prepare(`SELECT id FROM gp_liquidaciones WHERE id = ${liqId}`).first();
  return json({
    ok: true,
    liquidacion: { id: liq.id, tecnico: tecnico.nombre, ordenes: calc.length, total_comision: totalComision, total_domicilio: totalDomicilio, total_adelantos: totalAdelantos, neto, saldo_adelantos: saldo },
  }, 201);
}

export async function listarLiquidaciones(request, env) {
  const s = await dueno(env, request);
  const t = new URL(request.url).searchParams.get('tecnico_id');
  const r = await env.DB.prepare(
    `SELECT l.id, l.tecnico_id, u.nombre AS tecnico_nombre, l.porcentaje, l.total_comision, l.total_domicilio, l.total_adelantos, l.neto,
            l.metodo_pago, l.estado, l.creado_en, (SELECT COUNT(*) FROM gp_liquidacion_ordenes lo WHERE lo.liquidacion_id = l.id) AS ordenes
       FROM gp_liquidaciones l JOIN gp_usuarios u ON u.id = l.tecnico_id
      WHERE l.negocio_id = ? AND (? IS NULL OR l.tecnico_id = ?) ORDER BY l.id DESC LIMIT 100`
  ).bind(s.negocio.id, t ? validar.entero(t, 'el técnico') : null, t ? Number(t) : null).all();
  return json({ ok: true, liquidaciones: r.results });
}

async function liquidacionDelNegocio(env, negocioId, id) {
  const l = await env.DB.prepare(
    `SELECT l.*, u.nombre AS tecnico_nombre FROM gp_liquidaciones l JOIN gp_usuarios u ON u.id = l.tecnico_id WHERE l.id = ? AND l.negocio_id = ?`
  ).bind(validar.entero(id, 'la liquidación'), negocioId).first();
  if (!l) throw new HttpError(404, 'Liquidación no encontrada.');
  return l;
}

export async function verLiquidacion(request, env, id) {
  const s = await exigirSesion(env, request, ['dueno', 'operador', 'tecnico']);
  const l = await liquidacionDelNegocio(env, s.negocio.id, id);
  if (s.usuario.rol !== 'dueno' && l.tecnico_id !== s.usuario.id) throw new HttpError(404, 'Liquidación no encontrada.');
  const ordenes = (await env.DB.prepare(
    `SELECT lo.orden_id, o.numero, o.completada_en, c.nombre AS cliente_nombre, v.patente, lo.monto_final, lo.monto_repuestos, lo.monto_domicilio, lo.base, lo.comision
       FROM gp_liquidacion_ordenes lo JOIN gp_ordenes o ON o.id = lo.orden_id JOIN gp_clientes c ON c.id = o.cliente_id
       LEFT JOIN gp_vehiculos v ON v.id = o.vehiculo_id
      WHERE lo.liquidacion_id = ? ORDER BY o.numero`
  ).bind(l.id).all()).results;
  const adelantos = (await env.DB.prepare(
    'SELECT id, monto, concepto, fecha, estado FROM gp_adelantos WHERE liquidacion_id = ? OR origen_liquidacion_id = ? ORDER BY id'
  ).bind(l.id, l.id).all()).results;
  return json({ ok: true, liquidacion: l, ordenes, adelantos });
}

// Anular devuelve las órdenes a "por liquidar" y los adelantos descontados a "pendiente".
export async function anularLiquidacion(request, env, id) {
  const s = await dueno(env, request);
  const l = await liquidacionDelNegocio(env, s.negocio.id, id);
  if (l.estado === 'anulada') throw new HttpError(409, 'Esta liquidación ya está anulada.');
  const saldoUsado = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM gp_adelantos WHERE origen_liquidacion_id = ? AND estado = 'descontado'"
  ).bind(l.id).first();
  if (saldoUsado.n) throw new HttpError(409, 'El saldo de adelantos de esta liquidación ya se descontó en otra. Anula primero la liquidación más nueva.');
  await env.DB.batch([
    env.DB.prepare("UPDATE gp_liquidaciones SET estado = 'anulada', anulada_en = ? WHERE id = ? AND estado = 'pagada'").bind(ahoraIso(), l.id),
    env.DB.prepare('UPDATE gp_liquidacion_ordenes SET activa = 0 WHERE liquidacion_id = ?').bind(l.id),
    env.DB.prepare("UPDATE gp_adelantos SET estado = 'pendiente', liquidacion_id = NULL WHERE liquidacion_id = ? AND estado = 'descontado'").bind(l.id),
    env.DB.prepare("UPDATE gp_adelantos SET estado = 'anulado' WHERE origen_liquidacion_id = ? AND estado = 'pendiente'").bind(l.id),
  ]);
  return json({ ok: true });
}

// ---------- Adelantos ----------
export async function listarAdelantos(request, env) {
  const s = await dueno(env, request);
  const estado = new URL(request.url).searchParams.get('estado');
  const r = await env.DB.prepare(
    `SELECT a.id, a.tecnico_id, u.nombre AS tecnico_nombre, a.monto, a.concepto, a.fecha, a.estado, a.liquidacion_id, a.creado_en
       FROM gp_adelantos a JOIN gp_usuarios u ON u.id = a.tecnico_id
      WHERE a.negocio_id = ? AND (? IS NULL OR a.estado = ?) ORDER BY a.fecha DESC, a.id DESC LIMIT 200`
  ).bind(s.negocio.id, estado ? validar.enumeracion(estado, ['pendiente', 'descontado', 'anulado'], 'el estado') : null, estado || null).all();
  return json({ ok: true, adelantos: r.results });
}

export async function crearAdelanto(request, env) {
  const s = await dueno(env, request);
  const d = await leerJson(request);
  const tecnicoId = validar.entero(d.tecnico_id, 'el técnico');
  const t = await env.DB.prepare('SELECT id FROM gp_usuarios WHERE id = ? AND negocio_id = ?').bind(tecnicoId, s.negocio.id).first();
  if (!t) throw new HttpError(404, 'Técnico no encontrado.');
  const monto = validar.monto(d.monto, 'el monto');
  if (!monto) throw new HttpError(400, 'Escribe el monto del adelanto.', { campo: 'monto' });
  const concepto = validar.texto(d.concepto, 'el concepto', { max: 120, opcional: true }) || 'Adelanto';
  const fecha = (validar.fechaHora(d.fecha, 'la fecha') || ahoraIso()).slice(0, 10);
  const a = await env.DB.prepare(
    'INSERT INTO gp_adelantos (negocio_id, tecnico_id, monto, concepto, fecha, creado_por) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, monto, concepto, fecha, estado'
  ).bind(s.negocio.id, tecnicoId, monto, concepto, fecha, s.usuario.id).first();
  return json({ ok: true, adelanto: a }, 201);
}

export async function anularAdelanto(request, env, id) {
  const s = await dueno(env, request);
  const r = await env.DB.prepare("UPDATE gp_adelantos SET estado = 'anulado' WHERE id = ? AND negocio_id = ? AND estado = 'pendiente'")
    .bind(validar.entero(id, 'el adelanto'), s.negocio.id).run();
  if (!r.meta.changes) throw new HttpError(409, 'Solo se puede anular un adelanto pendiente.');
  return json({ ok: true });
}

// ---------- Gastos ----------
export async function listarGastos(request, env) {
  const s = await dueno(env, request);
  const mes = mesValido(new URL(request.url).searchParams.get('mes'));
  const r = await env.DB.prepare(
    'SELECT id, concepto, categoria, monto, fecha, notas FROM gp_gastos WHERE negocio_id = ? AND substr(fecha, 1, 7) = ? ORDER BY fecha DESC, id DESC'
  ).bind(s.negocio.id, mes).all();
  return json({ ok: true, mes, gastos: r.results, total: r.results.reduce((a, g) => a + g.monto, 0) });
}

export async function crearGasto(request, env) {
  const s = await dueno(env, request);
  const d = await leerJson(request);
  const monto = validar.monto(d.monto, 'el monto');
  if (!monto) throw new HttpError(400, 'Escribe el monto del gasto.', { campo: 'monto' });
  const g = await env.DB.prepare(
    'INSERT INTO gp_gastos (negocio_id, concepto, categoria, monto, fecha, notas, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id'
  ).bind(
    s.negocio.id,
    validar.texto(d.concepto, 'el concepto', { min: 2, max: 120 }),
    validar.enumeracion(d.categoria || 'otros', CATEGORIAS_GASTO, 'la categoría'),
    monto,
    (validar.fechaHora(d.fecha, 'la fecha') || ahoraIso()).slice(0, 10),
    validar.texto(d.notas, 'las notas', { max: 500, opcional: true }),
    s.usuario.id
  ).first();
  return json({ ok: true, gasto: g }, 201);
}

export async function borrarGasto(request, env, id) {
  const s = await dueno(env, request);
  const r = await env.DB.prepare('DELETE FROM gp_gastos WHERE id = ? AND negocio_id = ?').bind(validar.entero(id, 'el gasto'), s.negocio.id).run();
  if (!r.meta.changes) throw new HttpError(404, 'Gasto no encontrado.');
  return json({ ok: true });
}

// ---------- Para el técnico ----------
export async function misGanancias(request, env) {
  const s = await exigirSesion(env, request);
  if (!s.negocio) throw new HttpError(403, 'No tienes permiso para esta acción.');
  const yo = await env.DB.prepare('SELECT comision_porcentaje FROM gp_usuarios WHERE id = ?').bind(s.usuario.id).first();
  const porc = await porcentajes(env, s.negocio.id);
  const miPct = porc(s.usuario.id, yo.comision_porcentaje);
  const ordenes = await ordenesPorLiquidar(env, s.negocio.id, s.usuario.id);
  let porCobrar = 0;
  let listas = 0;
  let porAprobar = 0;
  for (const o of ordenes) {
    if (o.propuesta_estado === 'pendiente' || o.monto_final === null) { porAprobar++; continue; }
    porCobrar += calcular(o, miPct).pago;
    listas++;
  }
  const adelantos = await adelantosPendientes(env, s.negocio.id, s.usuario.id);
  const totalAdelantos = adelantos.reduce((a, x) => a + x.monto, 0);
  const liquidaciones = (await env.DB.prepare(
    `SELECT id, total_comision, total_domicilio, total_adelantos, neto, metodo_pago, creado_en,
            (SELECT COUNT(*) FROM gp_liquidacion_ordenes lo WHERE lo.liquidacion_id = l.id) AS ordenes
       FROM gp_liquidaciones l WHERE negocio_id = ? AND tecnico_id = ? AND estado = 'pagada' ORDER BY id DESC LIMIT 12`
  ).bind(s.negocio.id, s.usuario.id).all()).results;
  return json({
    ok: true,
    comision_porcentaje: miPct,
    trabaja_solo: porc.solo === s.usuario.id,
    por_cobrar: { ordenes: listas, total: porCobrar, adelantos: totalAdelantos, neto: Math.max(0, porCobrar - totalAdelantos), por_aprobar: porAprobar },
    liquidaciones,
  });
}
