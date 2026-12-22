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

// 2. Cierre del técnico: exige notas, pago y foto de después; el monto distinto queda por aprobar.
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { notas: 'Embrague cambiado', estado_pago: 'pagado', metodo_pago: 'efectivo', monto_cobrado: 50000 });
assert.equal(r.status, 400, 'sin foto de después'); assert.match(r.data.error, /después/);
r = await subir(T, o1, 'despues');
assert.equal(r.status, 201);
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { estado_pago: 'pagado', metodo_pago: 'efectivo', monto_cobrado: 50000 });
assert.equal(r.status, 400, 'sin notas');
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { notas: 'Embrague cambiado', estado_pago: 'pagado', metodo_pago: 'efectivo' });
assert.equal(r.status, 400, 'pagado sin monto cobrado');
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { notas: 'Embrague cambiado y regulado', estado_pago: 'parcial', metodo_pago: 'transferencia', monto_cobrado: 30000, monto_propuesto: 65000 });
assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.propuesta_estado, 'pendiente');
r = await T.pedir('GET', `/api/v1/ordenes/${o1}`);
let o = r.data.orden;
assert.equal(o.estado, 'completada'); assert.equal(o.cierre_notas, 'Embrague cambiado y regulado'); assert.equal(o.estado_pago, 'parcial');
assert.equal(o.metodo_pago, 'transferencia'); assert.equal(o.monto_cobrado, 30000); assert.equal(o.monto_propuesto, 65000); assert.equal(o.monto_final, null);
assert.deepEqual(r.data.fotos.map((f) => f.etapa), ['antes', 'durante', 'despues']);
assert.equal(r.data.puede_decidir_monto, false); assert.equal(r.data.puede_cerrar_trabajo, false);
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/monto`, { decision: 'aprobar' });
assert.equal(r.status, 403, 'el técnico no aprueba su propio monto');
ok('cierre del técnico: exige notas, pago y foto de después; guarda el pago y deja el monto nuevo por aprobar');

// 3. El dueño no puede cerrar la orden con un monto pendiente; al rechazar queda el estimado.
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.puede_decidir_monto, true);
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: 'cerrada' });
assert.equal(r.status, 409, 'monto pendiente');
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/monto`, { decision: 'rechazar' });
assert.equal(r.status, 200); assert.equal(r.data.monto_final, 50000);
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/monto`, { decision: 'aprobar' });
assert.equal(r.status, 409, 'ya se decidió');
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: 'cerrada' });
assert.equal(r.status, 200);
r = await subir(T, o1, 'despues');
assert.equal(r.status, 409, 'no se agregan fotos a una orden cerrada');
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.orden.propuesta_estado, 'rechazada'); assert.ok(r.data.eventos.some((e) => /Rechazó el monto/.test(e.detalle || '')));
ok('monto pendiente bloquea cerrar; rechazar deja el estimado; cerrada no recibe fotos');

// 4. Aprobar el monto propuesto.
const o2 = await ordenEnProgreso(40000);
await subir(T, o2, 'despues');
r = await T.pedir('POST', `/api/v1/ordenes/${o2}/cierre`, { notas: 'Listo', estado_pago: 'pendiente', monto_propuesto: '$45.000' });
assert.equal(r.data.propuesta_estado, 'pendiente');
r = await A.pedir('POST', `/api/v1/ordenes/${o2}/monto`, { decision: 'aprobar' });
assert.equal(r.data.monto_final, 45000);
r = await A.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.equal(r.data.orden.estado_pago, 'pendiente'); assert.equal(r.data.orden.metodo_pago, null); assert.equal(r.data.orden.monto_final, 45000);
ok('aprobar el monto propuesto lo deja como monto final; pago pendiente no pide método');

// 5. Mismo monto que el estimado: no hay nada que aprobar.
const o3 = await ordenEnProgreso(30000);
await subir(T, o3, 'despues');
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/cierre`, { notas: 'Listo', estado_pago: 'pagado', metodo_pago: 'tarjeta', monto_cobrado: 30000, monto_propuesto: 30000 });
assert.equal(r.data.propuesta_estado, null);
r = await A.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.equal(r.data.orden.monto_final, 30000);
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: 'cerrada' });
assert.equal(r.status, 200);
ok('con el mismo monto que el estimado no queda nada por aprobar y se puede cerrar');

// 6. El dueño puede cerrar el trabajo sin foto y su cambio de monto queda aprobado.
const o4 = await ordenEnProgreso(20000);
r = await A.pedir('POST', `/api/v1/ordenes/${o4}/cierre`, { notas: 'Cerrado desde la oficina', estado_pago: 'pagado', metodo_pago: 'efectivo', monto_cobrado: 25000, monto_propuesto: 25000 });
assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.propuesta_estado, 'aprobada');
r = await A.pedir('GET', `/api/v1/ordenes/${o4}`);
assert.equal(r.data.orden.monto_final, 25000);
r = await subir(A, o4, 'despues');
assert.equal(r.status, 201); assert.equal(r.data.foto.origen, 'panel');
ok('el dueño cierra sin foto, su monto queda aprobado y puede subir fotos desde el panel');

// 7. El técnico no toca órdenes que no son suyas ni cierra antes de tiempo.
const otra = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Sin técnico', telefono: telAzar(72000000) }, problema: 'Revisión' });
r = await subir(T, otra.data.orden.id, 'antes');
assert.equal(r.status, 404);
r = await T.pedir('POST', `/api/v1/ordenes/${otra.data.orden.id}/cierre`, { notas: 'x x x', estado_pago: 'pendiente' });
assert.equal(r.status, 404);
r = await A.pedir('POST', `/api/v1/ordenes/${otra.data.orden.id}/cierre`, { notas: 'x x x', estado_pago: 'pendiente' });
assert.equal(r.status, 409, 'solo se cierra una orden en progreso');
ok('el técnico no sube fotos ni cierra órdenes ajenas; solo se cierra una orden en progreso');

console.log(`\nTodas las pruebas de la fase 4 pasaron (${paso}).`);
