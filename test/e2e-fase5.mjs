// Prueba de la fase 5 (finanzas, liquidaciones de técnicos, adelantos y gastos) contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase5.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SA_TOKEN = process.env.SA_TOKEN;
if (!SA_TOKEN) throw new Error('Falta SA_TOKEN');

class Cliente {
  constructor() { this.cookie = ''; }
  async pedir(metodo, ruta, cuerpo, { origen = BASE, forma = null } = {}) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    if (origen) headers.Origin = origen;
    let body;
    if (forma) body = forma;
    else if (cuerpo !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
    const r = await fetch(BASE + ruta, { method: metodo, headers, body, redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    const data = tipo.includes('json') ? await r.json() : null;
    const bytes = data ? null : new Uint8Array(await r.arrayBuffer());
    return { status: r.status, data, bytes, headers: r.headers };
  }
}
let paso = 0;
const ok = (m) => console.log(`✓ ${++paso}. ${m}`);
const tokenDe = (l) => new URL(l).searchParams.get('inv');
const sufijo = Date.now().toString(36).slice(-5);
const telAzar = (b) => '9' + String(b + Math.floor(Math.random() * 9999999));
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 300 }, (_, i) => i % 256)])], { type: 'image/jpeg' });
const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(200).fill(7)])], { type: 'image/png' });

function forma(campos, fotos = []) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) f.append(k, v);
  for (const [k, blob, nombre] of fotos) f.append(k, blob, nombre);
  return f;
}
const base = (extra = {}) => ({ patente: 'GH-JK 12', marca: 'Toyota', modelo: 'Corolla', anio: '2017', direccion: 'Los Aromos 45', comuna: 'Maipú', telefono: telAzar(70000000), ...extra });

// Preparación: administrador, negocio A con el dueño y la técnica Ana, y negocio B.
const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F5', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const A = await negocio('Finanzas A', `finanzas-a-${sufijo}`);
const B = await negocio('Finanzas B', `finanzas-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Ana' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Ana Técnica', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
r = await A.pedir('GET', '/api/v1/negocio/usuarios');
const ana = r.data.usuarios.find((u) => u.nombre === 'Ana Técnica');
assert.equal(ana.comision_porcentaje, 40, 'comisión por defecto 40 %');

async function ordenCerrada(base, { pagado = true, items = [] } = {}) {
  const x = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente F5', telefono: telAzar(71000000) }, problema: 'Servicio', monto_estimado: base, tecnico_id: ana.id });
  const id = x.data.orden.id;
  for (const e of ['en_camino', 'en_sitio', 'en_progreso']) await T.pedir('POST', `/api/v1/ordenes/${id}/estado`, { estado: e });
  const y = await T.pedir('POST', `/api/v1/ordenes/${id}/cierre`, { monto_base: base, items, notas: 'Listo', pagado, metodo_pago: pagado ? 'transferencia' : undefined, motivo_no_pago: pagado ? undefined : 'sin_efectivo' });
  assert.equal(y.status, 200, JSON.stringify(y.data));
  return id;
}

// 1. Comisión de cada técnico, editable solo por el dueño.
r = await A.pedir('PUT', `/api/v1/negocio/usuarios/${ana.id}`, { comision_porcentaje: 150 });
assert.equal(r.status, 400);
r = await A.pedir('PUT', `/api/v1/negocio/usuarios/${ana.id}`, { comision_porcentaje: 50 });
assert.equal(r.data.usuarios.find((u) => u.id === ana.id).comision_porcentaje, 50);
r = await T.pedir('PUT', `/api/v1/negocio/usuarios/${ana.id}`, { comision_porcentaje: 90 });
assert.equal(r.status, 403);
ok('comisión del técnico: 40 % por defecto, el dueño la cambia y el técnico no');

// 2. Por pagar: comisión sobre la mano de obra (total − repuestos − domicilio) + domicilio.
const o1 = await ordenCerrada(80000, { items: [{ concepto: 'Repuesto', monto: 20000 }] }); // total 100.000
r = await A.pedir('PUT', `/api/v1/ordenes/${o1}`, { monto_repuestos: 30000, monto_domicilio: 10000 });
assert.equal(r.status, 200, JSON.stringify(r.data));
const o2 = await ordenCerrada(50000, { pagado: false });
const x3 = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Abierta', telefono: telAzar(72000000) }, problema: 'En curso', tecnico_id: ana.id });
r = await A.pedir('GET', '/api/v1/finanzas/por-liquidar');
let t = r.data.tecnicos.find((x) => x.tecnico_id === ana.id);
assert.deepEqual(t.ordenes.map((o) => o.id).sort(), [o1, o2].sort(), 'solo las órdenes cerradas');
const c1 = t.ordenes.find((o) => o.id === o1);
assert.equal(c1.base, 60000); assert.equal(c1.comision, 30000); assert.equal(c1.pago, 40000);
assert.equal(t.total_pago, 65000); assert.equal(t.neto, 65000);
void x3;
ok('por pagar: comisión de 50 % sobre la mano de obra más el domicilio, solo órdenes cerradas');

// 3. Adelanto y pago de una liquidación con una sola orden.
r = await A.pedir('POST', '/api/v1/finanzas/adelantos', { tecnico_id: ana.id, monto: 20000, concepto: 'Bencina' });
assert.equal(r.status, 201);
r = await A.pedir('GET', '/api/v1/finanzas/por-liquidar');
t = r.data.tecnicos.find((x) => x.tecnico_id === ana.id);
assert.equal(t.total_adelantos, 20000); assert.equal(t.neto, 45000);
r = await A.pedir('POST', '/api/v1/finanzas/liquidaciones', { tecnico_id: ana.id, orden_ids: [o1], metodo_pago: 'transferencia' });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.liquidacion.neto, 20000); assert.equal(r.data.liquidacion.total_adelantos, 20000);
const liq1 = r.data.liquidacion.id;
r = await A.pedir('POST', '/api/v1/finanzas/liquidaciones', { tecnico_id: ana.id, orden_ids: [o1] });
assert.equal(r.status, 409, 'no se liquida dos veces la misma orden');
r = await A.pedir('PUT', `/api/v1/ordenes/${o1}`, { monto_repuestos: 0 });
assert.equal(r.status, 409, 'una orden liquidada no cambia sus montos');
r = await A.pedir('GET', '/api/v1/finanzas/por-liquidar');
t = r.data.tecnicos.find((x) => x.tecnico_id === ana.id);
assert.deepEqual(t.ordenes.map((o) => o.id), [o2]); assert.equal(t.total_adelantos, 0);
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.orden.liquidacion_id, liq1);
ok('el adelanto se descuenta al pagar; la orden pagada no se paga dos veces ni cambia sus montos');

// 4. Lo que ve la técnica.
r = await T.pedir('GET', '/api/v1/mis-ganancias');
assert.equal(r.data.comision_porcentaje, 50); assert.equal(r.data.por_cobrar.total, 25000); assert.equal(r.data.liquidaciones[0].neto, 20000);
r = await T.pedir('GET', `/api/v1/finanzas/liquidaciones/${liq1}`);
assert.equal(r.status, 200); assert.equal(r.data.ordenes.length, 1);
r = await T.pedir('GET', '/api/v1/finanzas/resumen');
assert.equal(r.status, 403, 'la técnica no ve las finanzas del negocio');
ok('la técnica ve lo que tiene por cobrar y sus pagos, pero no las finanzas del negocio');

// 5. Adelantos mayores que lo ganado: el saldo queda para la próxima liquidación.
await A.pedir('POST', '/api/v1/finanzas/adelantos', { tecnico_id: ana.id, monto: 40000 });
r = await A.pedir('POST', '/api/v1/finanzas/liquidaciones', { tecnico_id: ana.id, orden_ids: [o2] });
assert.equal(r.data.liquidacion.neto, 0); assert.equal(r.data.liquidacion.saldo_adelantos, 15000);
const liq2 = r.data.liquidacion.id;
r = await A.pedir('GET', '/api/v1/finanzas/adelantos?estado=pendiente');
assert.deepEqual(r.data.adelantos.map((a) => a.monto), [15000]);
ok('si los adelantos superan lo ganado, se paga 0 y el saldo queda como adelanto pendiente');

// 6. Anular liquidaciones devuelve las órdenes y los adelantos.
r = await A.pedir('POST', `/api/v1/finanzas/liquidaciones/${liq2}/anular`, {});
assert.equal(r.status, 200);
r = await A.pedir('POST', `/api/v1/finanzas/liquidaciones/${liq1}/anular`, {});
assert.equal(r.status, 200);
r = await A.pedir('POST', `/api/v1/finanzas/liquidaciones/${liq1}/anular`, {});
assert.equal(r.status, 409);
r = await A.pedir('GET', '/api/v1/finanzas/por-liquidar');
t = r.data.tecnicos.find((x) => x.tecnico_id === ana.id);
assert.equal(t.ordenes.length, 2); assert.equal(t.total_adelantos, 60000);
r = await A.pedir('GET', '/api/v1/finanzas/adelantos');
assert.equal(r.data.adelantos.filter((a) => a.estado === 'anulado').length, 1, 'el saldo automático queda anulado');
ok('anular un pago devuelve sus órdenes y adelantos; el saldo automático se anula');

// 7. Gastos y resumen del mes.
r = await A.pedir('POST', '/api/v1/finanzas/gastos', { concepto: 'Bencina', categoria: 'otra', monto: 1000 });
assert.equal(r.status, 400, 'categoría desconocida');
r = await A.pedir('POST', '/api/v1/finanzas/gastos', { concepto: 'Bencina camioneta', categoria: 'combustible', monto: '$12.000' });
assert.equal(r.status, 201);
const gBorrar = (await A.pedir('POST', '/api/v1/finanzas/gastos', { concepto: 'Por error', monto: 5000 })).data.gasto.id;
r = await B.pedir('DELETE', `/api/v1/finanzas/gastos/${gBorrar}`);
assert.equal(r.status, 404, 'otro negocio no borra gastos ajenos');
r = await A.pedir('DELETE', `/api/v1/finanzas/gastos/${gBorrar}`);
assert.equal(r.status, 200);
r = await A.pedir('GET', '/api/v1/finanzas/resumen');
assert.equal(r.data.ingresos, 150000); assert.equal(r.data.repuestos, 30000); assert.equal(r.data.pago_tecnicos, 65000);
assert.equal(r.data.gastos, 12000); assert.equal(r.data.utilidad, 43000);
assert.equal(r.data.cobrado, 100000); assert.equal(r.data.por_cobrar.total, 50000); assert.equal(r.data.por_cobrar.ordenes, 1);
assert.equal(r.data.por_tecnico[0].a_pagar, 65000);
ok('resumen del mes: ingresos, repuestos, pago a técnicos, gastos, utilidad y lo que falta cobrar');

// 8. Aislamiento entre negocios.
r = await B.pedir('GET', '/api/v1/finanzas/resumen');
assert.equal(r.data.ingresos, 0); assert.equal(r.data.gastos, 0);
r = await B.pedir('POST', '/api/v1/finanzas/liquidaciones', { tecnico_id: ana.id, orden_ids: [o1] });
assert.equal(r.status, 404);
r = await B.pedir('GET', `/api/v1/finanzas/liquidaciones/${liq1}`);
assert.equal(r.status, 404);
r = await B.pedir('POST', '/api/v1/finanzas/adelantos', { tecnico_id: ana.id, monto: 1000 });
assert.equal(r.status, 404);
ok('otro negocio no ve ni toca finanzas, técnicos ni liquidaciones ajenas');

// 9. Negocio de un solo técnico: el dueño trabaja solo y su comisión es 100 %.
r = await B.pedir('GET', '/api/v1/negocio/usuarios');
const duenoB = r.data.usuarios.find((u) => u.rol === 'dueno');
assert.equal(duenoB.trabaja_solo, true); assert.equal(duenoB.comision_efectiva, 100);
r = await B.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente Solo', telefono: telAzar(72000000) }, problema: 'Servicio', monto_estimado: 50000 });
const oSolo = r.data.orden.id;
assert.equal(r.data.orden.tecnico_nombre, duenoB.nombre, 'se asigna sola al dueño');
for (const e of ['en_camino', 'en_sitio']) await B.pedir('POST', `/api/v1/ordenes/${oSolo}/estado`, { estado: e });
r = await B.pedir('POST', `/api/v1/ordenes/${oSolo}/cierre`, { monto_base: 50000, items: [], notas: 'Listo', pagado: true, metodo_pago: 'efectivo' });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await B.pedir('GET', '/api/v1/finanzas/por-liquidar');
assert.equal(r.data.tecnicos[0].comision_porcentaje, 100); assert.equal(r.data.tecnicos[0].total_pago, 50000);
r = await B.pedir('GET', '/api/v1/finanzas/resumen');
assert.equal(r.data.trabaja_solo, true); assert.equal(r.data.pago_tecnicos, 0); assert.equal(r.data.utilidad, 50000);
r = await B.pedir('GET', '/api/v1/mis-ganancias');
assert.equal(r.data.comision_porcentaje, 100); assert.equal(r.data.trabaja_solo, true); assert.equal(r.data.por_cobrar.total, 50000);
// Con un segundo técnico activo ya no trabaja solo: vuelve a su comisión guardada.
r = await B.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Beto' });
r = await new Cliente().pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Beto Técnico', telefono: telAzar(81000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
r = await B.pedir('GET', '/api/v1/finanzas/por-liquidar');
assert.equal(r.data.tecnicos[0].comision_porcentaje, 40); assert.equal(r.data.tecnicos[0].trabaja_solo, false);
ok('si el dueño es el único técnico, su comisión es 100 %; con otro técnico vuelve a la suya');

console.log(`\nTodas las pruebas de la fase 5 pasaron (${paso}).`);
