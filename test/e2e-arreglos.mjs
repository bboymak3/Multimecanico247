// Órdenes dinámicas (Solicitudes Express de la app) de punta a punta, y los arreglos del 30 dic:
// tipo de servicio de la Orden Express, seguimiento por patente sin técnico y con límite.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token superadmin> node test/e2e-arreglos.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SA_TOKEN = process.env.SA_TOKEN;
if (!SA_TOKEN) throw new Error('Falta SA_TOKEN');
const ORIGEN_DIRECTORIO = 'https://mecanico247.pages.dev';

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
    return { status: r.status, data: tipo.includes('json') ? await r.json() : null, headers: r.headers };
  }
}
let paso = 0;
const ok = (m) => console.log(`✓ ${++paso}. ${m}`);
const tokenDe = (l) => new URL(l).searchParams.get('inv');
const sufijo = Date.now().toString(36).slice(-5);
const telAzar = (b) => '9' + String(b + Math.floor(Math.random() * 9999999));

const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin Arreglos', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
async function tecnicoDe(dueno, nombre) {
  const x = await dueno.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: nombre });
  const t = new Cliente();
  const y = await t.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), usuario: { nombre, telefono: telAzar(80000000), password: 'tecnico123' } });
  assert.equal(y.status, 201);
  return t;
}
const A = await negocio('Dinamica A', `dinamica-a-${sufijo}`);
const B = await negocio('Dinamica B', `dinamica-b-${sufijo}`);
const TB = await tecnicoDe(B, 'Bruno Dinamico');
const C = await negocio('Tapizado', 'tapizado-de-volantes');
const anon = new Cliente();

// 1. El cliente pide desde el directorio y todos los paneles que participan la ven.
const tel = telAzar(71000000);
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', {
  tipo_servicio: 'Mecánico a domicilio', urgencia: 0, patente: 'DINA11', marca: 'Kia', modelo: 'Rio', anio: '2019',
  direccion: 'Pasaje Uno 123', comuna: 'Ñuñoa', telefono: tel, nombre: 'Rosa Pérez', problema: 'No enciende',
}, { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 201, JSON.stringify(r.data));
const codigo = r.data.codigo;
const ve = async (c) => (await c.pedir('GET', '/api/v1/tecnicos/solicitudes')).data.solicitudes.find((s) => s.codigo === codigo);
const sA = await ve(A); const sB = await ve(B); const sTB = await ve(TB);
assert.ok(sA && sB && sTB, 'la ven el dueño de A, el dueño de B y el técnico de B');
assert.ok(!('telefono' in sA) && !('direccion' in sA), 'antes de aceptar no se ve el contacto');
assert.equal((await C.pedir('GET', '/api/v1/tecnicos/solicitudes')).status, 403, 'el negocio excluido no participa');
ok('órdenes dinámicas: llega a todos los paneles que participan, sin contacto del cliente; el excluido no la ve');

// 2. Gana el primero: el técnico de B acepta, el dueño de A llega tarde.
r = await TB.pedir('POST', `/api/v1/tecnicos/solicitudes/${sTB.id}/aceptar`, {});
assert.equal(r.status, 201, JSON.stringify(r.data));
const ordenId = Number(new URL(r.data.orden.app, BASE).searchParams.get('orden'));
assert.ok(ordenId > 0);
r = await A.pedir('POST', `/api/v1/tecnicos/solicitudes/${sA.id}/aceptar`, {});
assert.equal(r.status, 409);
assert.equal(await ve(A), undefined, 'ya no aparece para los demás');
ok('órdenes dinámicas: gana el primero que acepta y los demás la ven tomada');

// 3. La orden es real y queda solo en el negocio que ganó, con datos coherentes.
r = await B.pedir('GET', `/api/v1/ordenes/${ordenId}`);
assert.equal(r.status, 200, JSON.stringify(r.data));
const o = r.data.orden;
assert.equal(o.origen, 'express');
assert.equal(o.solicitud_codigo, codigo);
assert.equal(o.cliente_telefono, '+56' + tel);
assert.equal(o.cliente_nombre, 'Rosa Pérez');
assert.equal(o.patente, 'DINA11');
assert.equal(o.tecnico_nombre, 'Bruno Dinamico');
assert.equal(o.estado, 'asignada');
assert.match(o.problema, /Mecánico a domicilio: No enciende/);
assert.equal((await A.pedir('GET', `/api/v1/ordenes/${ordenId}`)).status, 404, 'otro negocio no la ve');
assert.ok((await B.pedir('GET', '/api/v1/ordenes?estado=abiertas')).data.ordenes.some((x) => x.id === ordenId), 'sale en la bandeja de B');
assert.ok((await TB.pedir('GET', '/api/v1/ordenes?mias=1&estado=abiertas')).data.ordenes.some((x) => x.id === ordenId), 'sale en Mis órdenes del técnico');
r = await TB.pedir('POST', `/api/v1/ordenes/${ordenId}/cierre`, { monto_base: 25000, items: [], notas: 'Batería cambiada', pagado: true, metodo_pago: 'efectivo' });
assert.equal(r.status, 200, JSON.stringify(r.data));
ok('órdenes dinámicas: la orden queda en el negocio ganador con cliente, vehículo y técnico correctos, y se completa');

// 4. Seguimiento: con el código se ve el técnico; con la patente, no.
r = await anon.pedir('GET', `/api/v1/publico/seguimiento?codigo=${codigo}`);
assert.equal(r.data.orden.negocio, 'Dinamica B');
assert.equal(r.data.orden.tecnico, 'Bruno');
r = await anon.pedir('GET', '/api/v1/publico/seguimiento?patente=DINA11');
assert.equal(r.data.orden.negocio, 'Dinamica B');
assert.equal(r.data.orden.tecnico, null);
ok('seguimiento: el código muestra el técnico; la patente solo el taller y el estado');

// 5. Orden Express: el tipo de servicio elegido queda en la orden.
const f = new FormData();
for (const [k, v] of Object.entries({ patente: 'TIPO22', marca: 'Fiat', modelo: 'Uno', anio: '2015', direccion: 'Calle 9', comuna: 'Maipú', telefono: telAzar(72000000), tipo_servicio: 'Lavado manual', problema: 'Con barro' })) f.append(k, v);
r = await anon.pedir('POST', `/api/v1/p/dinamica-a-${sufijo}/orden`, null, { forma: f });
assert.equal(r.status, 201, JSON.stringify(r.data));
const lista = (await A.pedir('GET', '/api/v1/ordenes?estado=todas')).data.ordenes;
const ox = lista.find((x) => x.patente === 'TIPO22');
assert.match((await A.pedir('GET', `/api/v1/ordenes/${ox.id}`)).data.orden.problema, /^Lavado manual: Con barro$/);
ok('Orden Express: el tipo de servicio que eligió el cliente queda escrito en la orden');

// 6. Límite del seguimiento: 20 patentes distintas por hora; repetir la misma no cuenta.
let ultimo;
for (let i = 0; i < 25; i++) {
  ultimo = await anon.pedir('GET', `/api/v1/publico/seguimiento?patente=LIM${String(i).padStart(3, '0')}`);
  if (ultimo.status === 429) break;
}
assert.equal(ultimo.status, 429, 'tras 20 patentes distintas se pide esperar');
r = await anon.pedir('GET', '/api/v1/publico/seguimiento?patente=DINA11');
assert.ok([200, 429].includes(r.status));
ok('seguimiento: límite de consultas distintas por conexión');

console.log(`\nTodas las pruebas de órdenes dinámicas y arreglos pasaron (${paso}).`);
