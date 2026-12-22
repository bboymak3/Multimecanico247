// Prueba de la vista general del administrador (órdenes y clientes de todos los negocios) y del filtro por técnico.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-admin-vista.mjs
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
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin Vista', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const A = await negocio('Vista A', `vista-a-${sufijo}`);
const B = await negocio('Vista B', `vista-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Ana' });
r = await new Cliente().pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Ana Vista', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
const usA = (await A.pedir('GET', '/api/v1/negocio/usuarios')).data.usuarios;
const ana = usA.find((u) => u.nombre === 'Ana Vista');
const duenoA = usA.find((u) => u.rol === 'dueno');
const nueva = (c, nombre, patente, extra = {}) => c.pedir('POST', '/api/v1/ordenes', { cliente: { nombre, telefono: telAzar(70000000) }, vehiculo: { patente }, problema: 'Revisión', ...extra });
const oA1 = (await nueva(A, 'Carla Uno', 'AAAA11', { tecnico_id: ana.id })).data.orden.id;
const oA2 = (await nueva(A, 'Diego Dos', 'BBBB22', { tecnico_id: duenoA.id })).data.orden.id;
const oB1 = (await nueva(B, 'Elena Tres', 'CCCC33')).data.orden.id;
const negs = (await sa.pedir('GET', '/api/v1/admin/negocios')).data.negocios;
const idA = negs.find((n) => n.nombre === 'Vista A').id, idB = negs.find((n) => n.nombre === 'Vista B').id;

// 1. El administrador ve las órdenes de todos los negocios, con filtros.
r = await sa.pedir('GET', '/api/v1/admin/ordenes');
assert.equal(r.status, 200);
const ids = r.data.ordenes.map((o) => o.id);
for (const id of [oA1, oA2, oB1]) assert.ok(ids.includes(id));
r = await sa.pedir('GET', `/api/v1/admin/ordenes?negocio_id=${idA}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id).sort(), [oA1, oA2].sort());
assert.ok(r.data.ordenes.every((o) => o.negocio_nombre === 'Vista A'));
r = await sa.pedir('GET', `/api/v1/admin/ordenes?tecnico_id=${ana.id}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [oA1]);
assert.equal(r.data.ordenes[0].tecnico_nombre, 'Ana Vista');
r = await sa.pedir('GET', `/api/v1/admin/ordenes?negocio_id=${idB}&estado=abiertas`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [oB1]);
r = await sa.pedir('GET', '/api/v1/admin/ordenes?q=cccc33');
assert.deepEqual(r.data.ordenes.map((o) => o.id), [oB1], 'busca por patente');
r = await sa.pedir('GET', '/api/v1/admin/ordenes?estado=inventado');
assert.equal(r.status, 400);
ok('admin general: órdenes de todos los negocios, por negocio, por técnico, por estado y por patente');

// 2. Clientes de todos los negocios y técnicos para el filtro.
r = await sa.pedir('GET', `/api/v1/admin/clientes?negocio_id=${idB}`);
assert.deepEqual(r.data.clientes.map((c) => c.nombre), ['Elena Tres']);
assert.equal(r.data.clientes[0].patentes, 'CCCC33');
r = await sa.pedir('GET', '/api/v1/admin/clientes?q=Carla');
assert.ok(r.data.clientes.some((c) => c.nombre === 'Carla Uno' && c.negocio_nombre === 'Vista A'));
r = await sa.pedir('GET', '/api/v1/admin/tecnicos');
assert.ok(r.data.tecnicos.some((t) => t.id === ana.id && t.negocio_nombre === 'Vista A'));
ok('admin general: clientes de todos los negocios con su negocio, y la lista de técnicos para filtrar');

// 3. Nadie más entra a la vista general.
for (const ruta of ['/api/v1/admin/ordenes', '/api/v1/admin/clientes', '/api/v1/admin/tecnicos']) {
  assert.equal((await A.pedir('GET', ruta)).status, 403, 'el dueño no ve la vista general');
  assert.equal((await new Cliente().pedir('GET', ruta)).status, 401, 'sin sesión no entra');
}
ok('el dueño de un negocio y alguien sin sesión no entran a la vista general');

// 4. Panel del negocio: filtro por técnico, solo dentro de su negocio.
r = await A.pedir('GET', `/api/v1/ordenes?estado=todas&tecnico_id=${ana.id}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [oA1]);
r = await A.pedir('GET', `/api/v1/ordenes?estado=todas&tecnico_id=${duenoA.id}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [oA2]);
r = await B.pedir('GET', `/api/v1/ordenes?estado=todas&tecnico_id=${ana.id}`);
assert.deepEqual(r.data.ordenes, [], 'otro negocio no ve órdenes de esa técnica');
ok('panel del negocio: filtra las órdenes por técnico sin ver otros negocios');

// 5. Rutas internas y direcciones mal formadas no muestran nada.
for (const ruta of ['/_p/admin/', '/%5Fp/admin/', '/%5fp/panel/index.html', '/static/..%2F_p/admin/']) {
  const x = await fetch(BASE + ruta, { redirect: 'manual' });
  assert.equal(x.status, 404, `${ruta} no se sirve`);
}
r = await sa.pedir('GET', '/api/v1/ordenes/%E0%A4%A');
assert.equal(r.status, 404, '% mal formado en la API da 404, no un error interno');
r = await sa.pedir('POST', `/api/v1/ordenes/${oA1}/monto`, { decision: 'aprobar' });
assert.equal(r.status, 404, 'la aprobación de monto antigua ya no existe');
ok('rutas internas, direcciones mal formadas y la aprobación de monto antigua no responden');

// 6. Link de un solo uso para que el dueño cambie su contraseña.
const filaA = (await sa.pedir('GET', '/api/v1/admin/negocios')).data.negocios.find((n) => n.id === idA);
assert.ok(filaA.dueno_telefono && filaA.dueno_telefono.startsWith('+569'), 'el admin ve con qué celular entra el dueño');
assert.equal((await A.pedir('POST', `/api/v1/admin/negocios/${idA}/restablecer`, {})).status, 403, 'el dueño no crea links');
const viejo = (await sa.pedir('POST', `/api/v1/admin/negocios/${idA}/restablecer`, {})).data.link;
r = await sa.pedir('POST', `/api/v1/admin/negocios/${idA}/restablecer`, {});
assert.equal(r.status, 201);
assert.equal(r.data.dueno.telefono, filaA.dueno_telefono);
assert.ok(!JSON.stringify(r.data).includes('password'), 'nunca se devuelve una contraseña');
const tk = new URL(r.data.link).searchParams.get('t');
const tkViejo = new URL(viejo).searchParams.get('t');
const anon = new Cliente();
assert.equal((await anon.pedir('GET', `/api/v1/restablecer?t=${tkViejo}`)).status, 404, 'el link anterior queda anulado');
r = await anon.pedir('GET', `/api/v1/restablecer?t=${tk}`);
assert.equal(r.status, 200); assert.equal(r.data.negocio, 'Vista A');
assert.equal((await anon.pedir('POST', '/api/v1/restablecer', { t: tk, password: 'corta' })).status, 400, 'contraseña débil');
r = await anon.pedir('POST', '/api/v1/restablecer', { t: tk, password: 'NuevaClave2027' });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal((await anon.pedir('POST', '/api/v1/restablecer', { t: tk, password: 'OtraClave2027' })).status, 404, 'el link sirve una sola vez');
assert.equal((await A.pedir('GET', '/api/v1/negocio')).status, 401, 'se cierran las sesiones abiertas del dueño');
assert.equal((await new Cliente().pedir('POST', '/api/v1/auth/login', { usuario: filaA.dueno_telefono, password: 'dueno1234' })).status, 401, 'la contraseña vieja ya no sirve');
r = await new Cliente().pedir('POST', '/api/v1/auth/login', { usuario: filaA.dueno_telefono, password: 'NuevaClave2027' });
assert.equal(r.status, 200, 'entra con la contraseña nueva');
assert.match(r.data.redirect, new RegExp(`/n/vista-a-${sufijo}/`));
ok('link de un solo uso: el dueño elige su contraseña nueva, la vieja deja de servir y se cierran sus sesiones');

console.log(`\nTodas las pruebas de la vista general pasaron (${paso}).`);
