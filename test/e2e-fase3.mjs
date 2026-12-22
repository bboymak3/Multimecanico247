// Prueba de la fase 3 (Orden Express con fotos opcionales y seguimiento) contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase3.mjs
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

// Preparación: administrador, negocio A con 2 técnicos (manual) y negocio B.
const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F3', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel, whatsapp: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const slugA = `express-a-${sufijo}`;
const A = await negocio('Express A', slugA);
const B = await negocio('Express B', `express-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Tomás' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Tomás Técnico', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
const anon = new Cliente();

// 1. Página pública y datos del negocio.
r = await anon.pedir('GET', `/n/${slugA}/orden-express/`);
assert.equal(r.status, 200);
r = await anon.pedir('GET', `/api/v1/p/${slugA}`);
assert.equal(r.data.negocio.nombre, 'Express A'); assert.match(r.data.negocio.whatsapp, /^\+569\d{8}$/);
ok('la Orden Express del negocio carga y muestra su nombre y WhatsApp');

// 2. Obligatorios: patente, comuna, dirección, celular, marca, modelo y año.
for (const falta of ['patente', 'comuna', 'direccion', 'telefono', 'marca', 'modelo', 'anio']) {
  r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ [falta]: '' })) });
  assert.equal(r.status, 400, `sin ${falta} debe rechazarse: ${JSON.stringify(r.data)}`);
}
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base()), origen: 'https://malo.example' });
assert.equal(r.status, 403, 'otro origen');
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, base());
assert.equal(r.status, 415, 'solo formulario multipart');
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base(), [['foto_frontal', new Blob(['esto no es una foto'], { type: 'image/jpeg' }), 'falsa.jpg']]) });
assert.equal(r.status, 400, 'una foto falsa se rechaza por su contenido');
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base(), [['foto_motor', jpeg(), 'a.jpg']]) });
assert.equal(r.status, 400, 'tipo de foto desconocido');
ok('exige los 7 datos obligatorios, el mismo origen, formulario y fotos reales');

// 3. Pedido válido con 2 fotos y sin datos opcionales.
const telCliente = telAzar(71000000);
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ telefono: telCliente }), [['foto_frontal', jpeg(), 'f.jpg'], ['foto_tablero', png(), 't.png']]) });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.orden.numero, 1); assert.equal(r.data.orden.fotos, 2);
assert.match(r.data.orden.seguimiento, new RegExp(`/n/${slugA}/seguimiento/[A-Za-z0-9_-]{20,40}/$`));
assert.deepEqual(Object.keys(r.data.orden).sort(), ['fotos', 'numero', 'seguimiento'], 'la respuesta no trae datos personales');
const seguimiento = new URL(r.data.orden.seguimiento).pathname;
r = await A.pedir('GET', '/api/v1/ordenes?estado=sin_asignar');
const ord = r.data.ordenes[0];
assert.equal(ord.origen, 'express'); assert.equal(ord.n_fotos, 2); assert.equal(ord.patente, 'GHJK12'); assert.equal(ord.comuna, 'Maipú');
assert.equal(ord.cliente_nombre, `Cliente ${telCliente.slice(-4)}`); assert.equal(ord.problema, 'Sin descripción del cliente');
r = await A.pedir('GET', `/api/v1/ordenes/${ord.id}`);
assert.equal(r.data.fotos.length, 2); assert.deepEqual(r.data.fotos.map((f) => f.tipo), ['frontal', 'tablero']);
assert.match(r.data.eventos[0].detalle, /Orden Express/);
const [f1, f2] = r.data.fotos;
ok('pedido válido: número 1, 2 fotos en R2, sin asignar con 2 técnicos, respuesta sin datos personales');

// 4. Las fotos solo se ven con sesión del negocio y, para el técnico, solo en sus órdenes.
r = await A.pedir('GET', `/api/v1/fotos/${f1.id}`);
assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/jpeg'); assert.equal(r.bytes[0], 0xff);
r = await A.pedir('GET', `/api/v1/fotos/${f2.id}`);
assert.equal(r.headers.get('content-type'), 'image/png');
r = await anon.pedir('GET', `/api/v1/fotos/${f1.id}`);
assert.equal(r.status, 401);
r = await B.pedir('GET', `/api/v1/fotos/${f1.id}`);
assert.equal(r.status, 404, 'otro negocio no ve la foto');
r = await T.pedir('GET', `/api/v1/fotos/${f1.id}`);
assert.equal(r.status, 404, 'el técnico no ve fotos de órdenes que no son suyas');
r = await A.pedir('GET', `/api/v1/ordenes/${ord.id}`);
const tomas = r.data.tecnicos.find((t) => t.nombre === 'Tomás Técnico');
await A.pedir('POST', `/api/v1/ordenes/${ord.id}/asignar`, { tecnico_id: tomas.id });
r = await T.pedir('GET', `/api/v1/fotos/${f1.id}`);
assert.equal(r.status, 200, 'el técnico asignado sí la ve');
ok('fotos privadas: sin sesión 401, otro negocio 404, técnico solo en sus órdenes');

// 5. Seguimiento público con datos mínimos.
r = await anon.pedir('GET', seguimiento);
assert.equal(r.status, 200);
const token = seguimiento.split('/')[4];
r = await anon.pedir('GET', `/api/v1/p/${slugA}/seguimiento/${token}`);
assert.equal(r.data.orden.numero, 1); assert.equal(r.data.orden.estado, 'asignada'); assert.equal(r.data.orden.tecnico, 'Tomás');
const texto = JSON.stringify(r.data);
assert.ok(!texto.includes(telCliente.slice(-8)) && !texto.includes('Los Aromos'), 'el seguimiento no muestra celular ni dirección');
r = await anon.pedir('GET', `/api/v1/p/${slugA}/seguimiento/${'x'.repeat(24)}`);
assert.equal(r.status, 404);
r = await anon.pedir('GET', `/api/v1/p/express-b-${sufijo}/seguimiento/${token}`);
assert.equal(r.status, 404, 'el token no sirve en otro negocio');
ok('seguimiento público: número, estado y técnico, sin celular ni dirección; token ajeno o falso da 404');

// 6. Patente conocida con otro celular: no cambia el dueño del vehículo y queda aviso en el historial.
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ telefono: telAzar(72000000), nombre: 'Rosa Muñoz', problema: 'Se calienta el motor', fecha_deseada: '2026-12-28T09:00' })) });
assert.equal(r.status, 201);
r = await A.pedir('GET', '/api/v1/vehiculos/buscar?patente=GHJK12');
assert.equal(r.data.vehiculo.cliente_telefono, '+56' + telCliente);
r = await A.pedir('GET', '/api/v1/ordenes?q=Rosa');
assert.equal(r.data.ordenes[0].fecha_programada, '2026-12-28T09:00'); assert.equal(r.data.ordenes[0].problema, 'Se calienta el motor');
r = await A.pedir('GET', `/api/v1/ordenes/${r.data.ordenes[0].id}`);
assert.match(r.data.eventos[0].detalle, /otro cliente/);
ok('patente conocida con otro celular: el pedido entra, el dueño no cambia y queda el aviso');

// 7. Trampa para robots y límite por celular.
r = await anon.pedir('GET', '/api/v1/ordenes/resumen');
const antes = (await A.pedir('GET', '/api/v1/ordenes?estado=todas')).data.ordenes.length;
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ sitio_web: 'http://spam.example' })) });
assert.equal(r.status, 201); assert.equal(r.data.orden.numero, null);
assert.equal((await A.pedir('GET', '/api/v1/ordenes?estado=todas')).data.ordenes.length, antes, 'la trampa no crea orden');
const telRepetido = telAzar(73000000);
for (let i = 0; i < 3; i++) {
  r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ telefono: telRepetido, patente: `RP${i}${i}${i}${i}` })) });
  assert.equal(r.status, 201, JSON.stringify(r.data));
}
r = await anon.pedir('POST', `/api/v1/p/${slugA}/orden`, null, { forma: forma(base({ telefono: telRepetido })) });
assert.equal(r.status, 429, 'cuarto pedido del mismo celular en una hora');
ok('la trampa para robots no crea orden y hay límite de 3 pedidos por celular por hora');

// 8. Negocio suspendido: su Orden Express deja de funcionar.
r = await sa.pedir('GET', '/api/v1/admin/negocios');
const nb = r.data.negocios.find((n) => n.nombre === 'Express B');
await sa.pedir('POST', `/api/v1/admin/negocios/${nb.id}/estado`, { estado: 'suspendido' });
r = await anon.pedir('POST', `/api/v1/p/express-b-${sufijo}/orden`, null, { forma: forma(base()) });
assert.equal(r.status, 404);
ok('un negocio suspendido no recibe pedidos');

console.log(`\nTodas las pruebas de la fase 3 pasaron (${paso}).`);
