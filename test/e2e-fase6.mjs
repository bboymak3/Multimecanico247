// Prueba de la fase 6 (mensajes de WhatsApp ya escritos) contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase6.mjs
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

const textoDe = (link) => decodeURIComponent(new URL(link).searchParams.get('text'));
const numeroDe = (link) => new URL(link).pathname.slice(1);
const clave = (r, k) => r.data.mensajes.find((m) => m.clave === k);

const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F6', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const slugA = `mensajes-a-${sufijo}`;
const A = await negocio('Taller Mensajes', slugA);
const B = await negocio('Otro Taller', `mensajes-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Ana' });
const T = new Cliente(); const telAna = telAzar(80000000);
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Ana Técnica', telefono: telAna, password: 'tecnico123' } });
assert.equal(r.status, 201);
const ana = (await A.pedir('GET', '/api/v1/negocio/usuarios')).data.usuarios.find((u) => u.nombre === 'Ana Técnica');

// 1. Orden recibida: mensaje al cliente con el link de seguimiento, que funciona.
const telCli = telAzar(70000000);
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'María Pérez', telefono: telCli }, vehiculo: { patente: 'ab-cd 12', marca: 'Toyota', modelo: 'Yaris', anio: '2018' }, direccion: 'Los Aromos 45', comuna: 'Maipú', problema: 'Frenos', monto_estimado: 45000 });
assert.equal(r.status, 201, JSON.stringify(r.data));
const o1 = r.data.orden.id;
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
let m = clave(r, 'recibida');
assert.ok(m, 'hay mensaje de orden recibida');
assert.equal(numeroDe(m.link), '56' + telCli, 'va al teléfono del cliente');
let t = textoDe(m.link);
assert.match(t, /^Hola María, somos Taller Mensajes\. Recibimos tu orden N° 1 para tu Toyota Yaris 2018 \(ABCD12\)\./);
const seguir = t.match(/https?:\/\/\S+\/seguimiento\/([A-Za-z0-9_-]+)\//);
assert.ok(seguir, 'incluye el link de seguimiento');
const s1 = await new Cliente().pedir('GET', `/api/v1/p/${slugA}/seguimiento/${seguir[1]}`);
assert.equal(s1.status, 200); assert.equal(s1.data.orden.numero, 1);
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(textoDe(clave(r, 'recibida').link), t, 'el link de seguimiento no cambia');
assert.equal(clave(r, 'en_camino'), undefined); assert.equal(clave(r, 'tecnico'), undefined);
ok('orden recibida: mensaje al cliente con su link de seguimiento, que abre el estado del pedido');

// 2. Asignada: aviso al técnico con patente, dirección y comuna; al cliente, técnico en camino.
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/asignar`, { tecnico_id: ana.id });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
m = clave(r, 'tecnico');
assert.equal(numeroDe(m.link), '56' + telAna, 'va al teléfono de la técnica');
t = textoDe(m.link);
for (const parte of ['Hola Ana, tienes una orden nueva en Taller Mensajes: N° 1.', 'Patente: ABCD12', 'Vehículo: Toyota Yaris 2018', 'Dirección: Los Aromos 45, Maipú', 'Problema: Frenos', `/n/${slugA}/tecnicos/`]) assert.ok(t.includes(parte), parte);
assert.match(textoDe(clave(r, 'en_camino').link), /^Hola María, Ana, de Taller Mensajes, va en camino a Los Aromos 45, Maipú para atender tu Toyota Yaris 2018 \(ABCD12\)\./);
ok('al asignar: aviso a la técnica con patente, dirección y comuna, y "técnico en camino" al cliente');

// 3. La técnica ve solo los mensajes al cliente de su orden.
r = await T.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.deepEqual(r.data.mensajes.map((x) => x.clave), ['en_camino']);
ok('la técnica ve "técnico en camino" para su orden, sin el aviso a sí misma ni los del dueño');

// 4. Terminada sin pago: total final y recordatorio de pago; aparece en Por cobrar.
for (const e of ['en_camino', 'en_sitio']) await T.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: e });
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { monto_base: 40000, items: [{ concepto: 'Pastillas', monto: 25000 }], notas: 'Listo', pagado: false, motivo_no_pago: 'sin_efectivo' });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.deepEqual(r.data.mensajes.map((x) => x.clave), ['terminada', 'pago']);
assert.match(textoDe(clave(r, 'terminada').link), /terminamos el trabajo de tu Toyota Yaris 2018 \(ABCD12\) \(orden N° 1\)\. Total: \$65\.000\. Quedó pendiente el pago\./);
assert.match(textoDe(clave(r, 'pago').link), /Quedó pendiente el pago de \$65\.000 por el trabajo de tu Toyota Yaris 2018 \(ABCD12\) \(orden N° 1\)\./);
r = await A.pedir('GET', '/api/v1/finanzas/por-cobrar');
assert.equal(r.status, 200); assert.equal(r.data.ordenes.length, 1); assert.equal(r.data.total, 65000);
assert.equal(numeroDe(r.data.ordenes[0].recordatorio), '56' + telCli);
r = await T.pedir('GET', '/api/v1/finanzas/por-cobrar');
assert.equal(r.status, 403, 'la técnica no ve lo que deben los clientes');
r = await T.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.deepEqual(r.data.mensajes.map((x) => x.clave), ['terminada']);
ok('terminada sin pago: "trabajo terminado" con el total y recordatorio de pago, también en Por cobrar');

// 5. Orden pagada: sin recordatorio; orden cancelada: sin mensajes; otro negocio no ve nada.
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Pedro Soto', telefono: telAzar(71000000) }, vehiculo: { patente: 'XY-ZZ 99' }, problema: 'Batería', tecnico_id: ana.id });
const o2 = r.data.orden.id;
for (const e of ['en_camino', 'en_sitio']) await T.pedir('POST', `/api/v1/ordenes/${o2}/estado`, { estado: e });
r = await T.pedir('POST', `/api/v1/ordenes/${o2}/cierre`, { monto_base: 30000, items: [], notas: 'Listo', pagado: true, metodo_pago: 'efectivo' });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.deepEqual(r.data.mensajes.map((x) => x.clave), ['terminada']);
assert.match(textoDe(clave(r, 'terminada').link), /^Hola Pedro, terminamos el trabajo de tu XYZZ99 \(orden N° 2\)\. Total: \$30\.000\. Pago recibido\./);
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Luis', telefono: telAzar(72000000) }, problema: 'Otro' });
const o3 = r.data.orden.id;
await A.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: 'cancelada', nota: 'Desistió' });
r = await A.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.deepEqual(r.data.mensajes, []);
r = await B.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.status, 404);
r = await B.pedir('GET', '/api/v1/finanzas/por-cobrar');
assert.equal(r.data.ordenes.length, 0);
r = await A.pedir('GET', '/api/v1/finanzas/por-cobrar');
assert.equal(r.data.ordenes.length, 1, 'la orden pagada no aparece por cobrar');
ok('pagada sin recordatorio, cancelada sin mensajes, y otro negocio no ve órdenes ni cobros ajenos');

console.log(`\nTodas las pruebas de la fase 6 pasaron (${paso}).`);
