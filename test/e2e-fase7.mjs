// Prueba de la fase 7 (calendario, eventos propios, mapa y GPS al cerrar) contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase7.mjs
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
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F7', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const slugA = `agenda-a-${sufijo}`;
const A = await negocio('Agenda A', slugA);
const B = await negocio('Agenda B', `agenda-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Ana' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Ana Agenda', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
const usA = (await A.pedir('GET', '/api/v1/negocio/usuarios')).data.usuarios;
const ana = usA.find((u) => u.nombre === 'Ana Agenda');
const duenoA = usA.find((u) => u.rol === 'dueno');
const mes = '2027-03';
const nueva = (c, extra) => c.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente Agenda', telefono: telAzar(70000000) }, problema: 'Revisión', ...extra });

// 1. Tipo de servicio en la orden: se guarda, se valida y se edita.
r = await nueva(A, { tipo_servicio: 'volar' });
assert.equal(r.status, 400, 'tipo desconocido');
r = await nueva(A, { tipo_servicio: 'domicilio', fecha_programada: `${mes}-10T10:30`, comuna: 'Maipú', tecnico_id: ana.id, vehiculo: { patente: 'AGEN01' } });
assert.equal(r.status, 201, JSON.stringify(r.data));
const o1 = r.data.orden.id;
const o2 = (await nueva(A, { tipo_servicio: 'taller', fecha_programada: `${mes}-12T09:00`, comuna: 'Ñuñoa', tecnico_id: duenoA.id })).data.orden.id;
const o3 = (await nueva(A, { comuna: 'La Florida' })).data.orden.id; // sin fecha: no sale en el calendario
r = await A.pedir('PUT', `/api/v1/ordenes/${o2}`, { tipo_servicio: 'inspeccion' });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.equal(r.data.orden.tipo_servicio, 'inspeccion');
ok('tipo de servicio: se valida, se guarda al crear y se edita');

// 2. Calendario del negocio: órdenes con fecha y filtros.
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31`);
assert.equal(r.status, 200);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1, o2], 'solo las que tienen fecha, en orden');
assert.equal(r.data.puede_editar, true);
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31&tecnico_id=${ana.id}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1]);
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31&tipo=inspeccion`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o2]);
r = await A.pedir('GET', `/api/v1/agenda?desde=2027-01-01&hasta=2027-12-31`);
assert.equal(r.status, 400, 'rango de más de 100 días');
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-20&hasta=${mes}-01`);
assert.equal(r.status, 400, 'hasta antes de desde');
// Reprogramar (lo que hace arrastrar en el calendario).
r = await A.pedir('PUT', `/api/v1/ordenes/${o1}`, { fecha_programada: `${mes}-15T10:30` });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-15&hasta=${mes}-15`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1]);
ok('calendario: órdenes con fecha, filtros por técnico y tipo, rangos válidos y reprogramar');

// 3. Eventos propios: crear, editar, borrar; el técnico ve los suyos y los de todo el equipo.
r = await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'X', inicio: `${mes}-05T09:00` });
assert.equal(r.status, 400, 'título muy corto');
r = await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Curso de frenos', tipo: 'otro', inicio: `${mes}-05T09:00`, fin: `${mes}-04T09:00` });
assert.equal(r.status, 400, 'termina antes de empezar');
const e1 = (await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Día libre de Ana', tipo: 'bloqueo', tecnico_id: ana.id, inicio: `${mes}-20T00:00`, fin: `${mes}-21T23:59` })).data.evento.id;
const e2 = (await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Reunión del equipo', inicio: `${mes}-08T18:00` })).data.evento.id;
const e3 = (await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Cita del dueño', tecnico_id: duenoA.id, inicio: `${mes}-09T11:00` })).data.evento.id;
r = await A.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Ajeno', inicio: `${mes}-09T11:00`, tecnico_id: 999999 });
assert.equal(r.status, 400, 'técnico de otro negocio');
r = await A.pedir('PUT', `/api/v1/agenda/eventos/${e2}`, { titulo: 'Reunión del equipo', inicio: `${mes}-08T19:00`, notas: 'En el taller' });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31`);
assert.deepEqual(r.data.eventos.map((e) => e.id).sort(), [e1, e2, e3].sort());
assert.equal(r.data.eventos.find((e) => e.id === e2).inicio, `${mes}-08T19:00`);
r = await T.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31`);
assert.equal(r.status, 200);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1], 'la técnica ve solo sus órdenes');
assert.deepEqual(r.data.eventos.map((e) => e.id).sort(), [e1, e2].sort(), 'y los eventos suyos o del equipo, no los del dueño');
assert.equal(r.data.puede_editar, false);
assert.equal((await T.pedir('POST', '/api/v1/agenda/eventos', { titulo: 'Mío', inicio: `${mes}-09T11:00` })).status, 403, 'la técnica no crea eventos');
assert.equal((await B.pedir('PUT', `/api/v1/agenda/eventos/${e2}`, { titulo: 'Robo', inicio: `${mes}-08T19:00` })).status, 404, 'otro negocio no edita');
assert.equal((await B.pedir('DELETE', `/api/v1/agenda/eventos/${e2}`)).status, 404, 'otro negocio no borra');
assert.equal((await A.pedir('DELETE', `/api/v1/agenda/eventos/${e3}`)).status, 200);
r = await A.pedir('GET', `/api/v1/agenda?desde=${mes}-01&hasta=${mes}-31`);
assert.equal(r.data.eventos.length, 2);
ok('eventos propios: crear, editar y borrar; la técnica ve los suyos y los del equipo; otros negocios no tocan nada');

// 4. GPS al cerrar la orden: lo guarda el técnico; si no hay o está fuera de Chile, se cierra igual.
for (const e of ['en_camino', 'en_sitio']) await T.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: e });
r = await T.pedir('POST', `/api/v1/ordenes/${o1}/cierre`, { monto_base: 30000, notas: 'Listo', pagado: true, metodo_pago: 'efectivo', ubicacion: { lat: -33.5110123, lng: -70.7600456 } });
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.ubicacion_guardada, true);
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.orden.lat, -33.511012); assert.equal(r.data.orden.lng, -70.760046); assert.equal(r.data.orden.ubicacion_origen, 'cierre');
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/asignar`, { tecnico_id: ana.id });
for (const e of ['en_camino', 'en_sitio']) await T.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: e });
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/cierre`, { monto_base: 10000, notas: 'Listo', pagado: true, metodo_pago: 'efectivo', ubicacion: { lat: 48.85, lng: 2.35 } });
assert.equal(r.status, 200); assert.equal(r.data.ubicacion_guardada, false, 'fuera de Chile no se guarda');
r = await A.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.equal(r.data.orden.lat, null);
ok('GPS al cerrar: se guarda el punto del técnico; uno inválido se descarta y la orden se cierra igual');

// 5. Mapa: órdenes del rango con su punto o su comuna; la técnica ve solo las suyas.
r = await A.pedir('GET', `/api/v1/mapa?desde=${mes}-01&hasta=${mes}-31`);
assert.equal(r.status, 200);
assert.deepEqual(r.data.ordenes.map((o) => o.id).sort(), [o1, o2].sort());
const p1 = r.data.ordenes.find((o) => o.id === o1);
assert.equal(p1.lat, -33.511012); assert.equal(p1.comuna, 'Maipú');
assert.equal(r.data.ordenes.find((o) => o.id === o2).comuna, 'Ñuñoa');
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
r = await A.pedir('GET', `/api/v1/mapa?desde=${hoy}&hasta=${hoy}`);
assert.ok(r.data.ordenes.some((o) => o.id === o3), 'sin fecha programada cuenta el día en que se creó');
r = await T.pedir('GET', `/api/v1/mapa?desde=${mes}-01&hasta=${mes}-31`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1]);
r = await B.pedir('GET', `/api/v1/mapa?desde=${mes}-01&hasta=${mes}-31`);
assert.deepEqual(r.data.ordenes, [], 'otro negocio no ve el mapa ajeno');
ok('mapa: punto GPS o comuna, la técnica solo ve lo suyo y otro negocio nada');

// 6. Orden Express: el cliente comparte su ubicación (opcional) y queda como domicilio.
const f = new FormData();
for (const [k, v] of Object.entries({ patente: 'EXPR77', marca: 'Kia', modelo: 'Rio', anio: '2018', direccion: 'Calle 9', comuna: 'Puente Alto', telefono: telAzar(73000000), lat: '-33.6094', lng: '-70.5894' })) f.append(k, v);
r = await new Cliente().pedir('POST', `/api/v1/p/${slugA}/orden`, undefined, { forma: f });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await A.pedir('GET', `/api/v1/ordenes?estado=todas&q=EXPR77`);
const ox = (await A.pedir('GET', `/api/v1/ordenes/${r.data.ordenes[0].id}`)).data.orden;
assert.equal(ox.tipo_servicio, 'domicilio'); assert.equal(ox.lat, -33.6094); assert.equal(ox.ubicacion_origen, 'cliente');
ok('Orden Express: la ubicación compartida por el cliente se guarda y la orden queda como domicilio');

// 7. Administrador general: agenda y mapa de todos los negocios, con filtro; nadie más entra.
const negs = (await sa.pedir('GET', '/api/v1/admin/negocios')).data.negocios;
const idA = negs.find((n) => n.nombre === 'Agenda A').id;
r = await sa.pedir('GET', `/api/v1/admin/agenda?desde=${mes}-01&hasta=${mes}-31&negocio_id=${idA}`);
assert.equal(r.status, 200);
assert.deepEqual(r.data.ordenes.map((o) => o.id).sort(), [o1, o2].sort());
assert.equal(r.data.eventos.length, 2); assert.equal(r.data.puede_editar, false);
assert.equal(r.data.ordenes[0].negocio_nombre, 'Agenda A');
r = await sa.pedir('GET', `/api/v1/admin/mapa?desde=${mes}-01&hasta=${mes}-31&negocio_id=${idA}&tecnico_id=${ana.id}`);
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o1]);
for (const ruta of ['/api/v1/admin/agenda', '/api/v1/admin/mapa']) {
  assert.equal((await A.pedir('GET', ruta)).status, 403);
  assert.equal((await new Cliente().pedir('GET', ruta)).status, 401);
}
assert.equal((await new Cliente().pedir('GET', '/api/v1/agenda')).status, 401);
assert.equal((await new Cliente().pedir('GET', '/api/v1/mapa')).status, 401);
ok('admin general: agenda y mapa de todos los negocios con filtros; el dueño y alguien sin sesión no entran');

console.log(`\nTodas las pruebas de la fase 7 pasaron (${paso}).`);
