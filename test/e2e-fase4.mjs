// Prueba de la fase 4 (fotos del trabajo y cierre de la orden) contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase4.mjs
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

// Preparación: administrador, negocio A con 2 técnicos (el dueño y Ana) y negocio B.
const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F4', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const A = await negocio('Cierre A', `cierre-a-${sufijo}`);
const B = await negocio('Cierre B', `cierre-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Ana' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Ana Técnica', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
r = await A.pedir('GET', '/api/v1/negocio/usuarios');
const ana = r.data.usuarios.find((u) => u.nombre === 'Ana Técnica');

async function ordenEnProgreso(monto = 50000, patente = 'CI' + Math.floor(1000 + Math.random() * 8999)) {
  const x = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente Cierre', telefono: telAzar(71000000) }, vehiculo: { patente }, problema: 'Cambio de embrague', monto_estimado: monto, tecnico_id: ana.id });
  assert.equal(x.status, 201, JSON.stringify(x.data));
  for (const e of ['en_camino', 'en_sitio', 'en_progreso']) {
    const y = await T.pedir('POST', `/api/v1/ordenes/${x.data.orden.id}/estado`, { estado: e });
    assert.equal(y.status, 200, JSON.stringify(y.data));
  }
  return x.data.orden.id;
}
const subir = (c, id, etapa, blob = jpeg(), nombre = 'f.jpg') => c.pedir('POST', `/api/v1/ordenes/${id}/fotos`, null, { forma: forma({ etapa }, [['foto', blob, nombre]]) });

// 1. Fotos del trabajo: etapa válida, foto real y permisos.
const o1 = await ordenEnProgreso();
r = await subir(T, o1, 'otra');
assert.equal(r.status, 400, 'etapa desconocida');
r = await subir(T, o1, 'antes', new Blob(['no es foto']), 'x.jpg');
assert.equal(r.status, 400, 'archivo falso');
r = await subir(T, o1, 'antes');
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.foto.etapa, 'antes'); assert.equal(r.data.foto.origen, 'tecnico');
r = await subir(T, o1, 'durante', png(), 'p.png');
assert.equal(r.status, 201);
r = await subir(B, o1, 'antes');
assert.equal(r.status, 404, 'otro negocio no sube fotos a esta orden');
r = await subir(new Cliente(), o1, 'antes');
assert.equal(r.status, 401);
ok('fotos del trabajo: etapas antes y durante, tipo real revisado, otro negocio y anónimo rechazados');

// 2. Cierre como en globalprov2: valor base + ítems = total final; notas y pago obligatorios.
const cierre = (extra = {}) => ({ monto_base: 50000, notas: 'Embrague cambiado', pagado: true, metodo_pago: 'efectivo', ...extra });
for (const [malo, motivo] of [
  [{ notas: '' }, 'sin notas'], [{ pagado: undefined }, 'sin decir si pagó'], [{ metodo_pago: undefined }, 'pagó sin método'],
  [{ pagado: false, metodo_pago: undefined }, 'no pagó sin motivo'], [{ monto_base: 0 }, 'total cero'],
  [{ items: [{ concepto: '', monto: 1000 }] }, 'ítem sin nombre'],
]) {
  r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, cierre(malo));
  assert.equal(r.status, 400, `${motivo}: ${JSON.stringify(r.data)}`);
}
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, cierre({ items: [{ concepto: 'Repuesto embrague', monto: '$15.000' }, { concepto: 'Mano de obra extra', monto: 5000 }], metodo_pago: 'mercado_pago' }));
assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.estado, 'cerrada'); assert.equal(r.data.monto_final, 70000);
r = await T.pedir('GET', `/api/v1/ordenes/${o1}`);
let o = r.data.orden;
assert.equal(o.estado, 'cerrada'); assert.equal(o.monto_base, 50000); assert.equal(o.monto_final, 70000); assert.equal(o.estado_pago, 'pagado');
assert.equal(o.monto_cobrado, 70000); assert.equal(o.pago_detalle, 'Mercado Pago'); assert.equal(o.propuesta_estado, null);
assert.deepEqual(r.data.items.map((i) => [i.concepto, i.monto]), [['Repuesto embrague', 15000], ['Mano de obra extra', 5000]]);
assert.deepEqual(r.data.fotos.map((f) => f.etapa), ['antes', 'durante']);
assert.equal(r.data.puede_cerrar_trabajo, false); assert.deepEqual(r.data.siguientes, []);
assert.match(r.data.eventos.at(-1).detalle, /Total \$70\.000/);
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.puede_decidir_monto, false, 'no hay nada que aprobar');
ok('cierre del técnico: valor base más ítems da el total final, sin aprobación; guarda pago, ítems y queda cerrada');

// 3. Orden cerrada: no recibe más fotos ni se vuelve a cerrar.
r = await subir(T, o1, 'despues');
assert.equal(r.status, 409);
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, cierre());
assert.equal(r.status, 409);
ok('una orden cerrada no recibe fotos ni se vuelve a cerrar');

// 4. Cliente que no pagó: queda el pago pendiente con su motivo.
const o2 = await ordenEnProgreso(40000);
r = await T.pedir('POST', `/api/v1/ordenes/${o2}/cierre`, { monto_base: 40000, notas: 'Listo', pagado: false, motivo_no_pago: 'transferencia_pendiente' });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await A.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.equal(r.data.orden.estado_pago, 'pendiente'); assert.equal(r.data.orden.monto_cobrado, 0); assert.equal(r.data.orden.pago_detalle, 'Pago pendiente por transferencia');
ok('si el cliente no pagó, queda pendiente con el motivo');

// 5. Fotos opcionales y cierre desde "en el lugar" por el dueño.
const x = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente Cierre', telefono: telAzar(71000000) }, problema: 'Revisión', tecnico_id: ana.id });
const o3 = x.data.orden.id;
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/cierre`, cierre());
assert.equal(r.status, 409, 'no se cierra una orden que ni siquiera está en camino');
for (const e of ['en_camino', 'en_sitio']) await T.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: e });
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/cierre`, cierre({ monto_base: 25000 }));
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await subir(A, o1, 'despues');
assert.equal(r.status, 409, 'cerrada');
ok('las fotos son opcionales y el dueño puede cerrar desde el lugar');

// 6. El técnico no cierra ni sube fotos a órdenes ajenas.
const otra = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Sin técnico', telefono: telAzar(72000000) }, problema: 'Revisión' });
r = await subir(T, otra.data.orden.id, 'antes');
assert.equal(r.status, 404);
r = await T.pedir('POST', `/api/v1/ordenes/${otra.data.orden.id}/cierre`, cierre());
assert.equal(r.status, 404);
r = await B.pedir('POST', `/api/v1/ordenes/${o2}/cierre`, cierre());
assert.equal(r.status, 404, 'otro negocio');
ok('el técnico no sube fotos ni cierra órdenes ajenas, y otro negocio tampoco');

console.log(`\nTodas las pruebas de la fase 4 pasaron (${paso}).`);
