// Prueba de la fase 2 (clientes, vehículos y órdenes) contra un servidor local (wrangler dev).
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase2.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SA_TOKEN = process.env.SA_TOKEN;
if (!SA_TOKEN) throw new Error('Falta SA_TOKEN');

class Cliente {
  constructor() { this.cookie = ''; }
  async pedir(metodo, ruta, cuerpo, { origen = BASE } = {}) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    if (origen) headers.Origin = origen;
    if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    const r = await fetch(BASE + ruta, { method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo), redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) {
      const v = sc.split(';')[0];
      this.cookie = v.endsWith('=') ? '' : v;
    }
    let data = null;
    const tipo = r.headers.get('content-type') || '';
    if (tipo.includes('json')) data = await r.json(); else await r.text();
    return { status: r.status, data, headers: r.headers };
  }
}

const tokenDe = (link) => new URL(link).searchParams.get('inv');
let paso = 0;
const ok = (msg) => console.log(`✓ ${++paso}. ${msg}`);
const sufijo = Date.now().toString(36).slice(-5);


const telAzar = (base) => '9' + String(base + Math.floor(Math.random() * 9999999));

// Preparación: administrador, negocio A (solo el dueño) y negocio B.
const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F2', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201, JSON.stringify(r.data));
async function nuevoNegocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente();
  const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel, comuna: 'Ñuñoa' }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const A = await nuevoNegocio('Taller A', `taller-a-${sufijo}`);
const B = await nuevoNegocio('Taller B', `taller-b-${sufijo}`);

// 1. Con un solo técnico activo (el dueño) la orden se asigna sola y lleva el número 1.
const telCliente = telAzar(70000000);
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'María Pérez', telefono: '+56 ' + telCliente, direccion: 'Av. Siempre Viva 123' }, vehiculo: { patente: 'ab-cd 12', marca: 'Toyota', modelo: 'Yaris', anio: '2018' }, problema: 'Cambio de pastillas de freno', monto_estimado: '$45.000' });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.orden.numero, 1); assert.equal(r.data.orden.estado, 'asignada'); assert.ok(r.data.orden.tecnico_nombre); assert.equal(r.data.orden.cliente_nuevo, true);
const o1 = r.data.orden.id;
r = await A.pedir('GET', `/api/v1/ordenes/${o1}`);
assert.equal(r.data.orden.patente, 'ABCD12'); assert.equal(r.data.orden.monto_estimado, 45000); assert.equal(r.data.orden.direccion, 'Av. Siempre Viva 123');
assert.deepEqual(r.data.eventos.map((e) => e.tipo), ['creada', 'asignada']);
ok('orden nueva: cliente y vehículo creados, patente normalizada, asignación automática con 1 técnico, número 1');

// 2. El mismo celular reutiliza al cliente; la patente se encuentra; el número avanza.
r = await A.pedir('GET', `/api/v1/clientes/buscar?telefono=${telCliente}`);
assert.equal(r.data.cliente.nombre, 'María Pérez'); assert.equal(r.data.vehiculos[0].patente, 'ABCD12');
r = await A.pedir('GET', '/api/v1/vehiculos/buscar?patente=abcd12');
assert.equal(r.data.vehiculo.cliente_nombre, 'María Pérez');
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Otro nombre', telefono: telCliente }, vehiculo: { patente: 'ABCD12' }, problema: 'Revisión general' });
assert.equal(r.status, 201); assert.equal(r.data.orden.numero, 2); assert.equal(r.data.orden.cliente_nuevo, false);
r = await A.pedir('GET', '/api/v1/clientes?q=abcd');
assert.equal(r.data.clientes.length, 1); assert.equal(r.data.clientes[0].ordenes, 2); assert.equal(r.data.clientes[0].nombre, 'María Pérez');
r = await A.pedir('POST', '/api/v1/ordenes', { vehiculo: { patente: 'abcd-12' }, problema: 'Solo con la patente' });
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.orden.cliente_por_patente, true); assert.equal(r.data.orden.cliente_nombre, 'María Pérez');
const ordenSoloPatente = r.data.orden.id;
r = await A.pedir('POST', '/api/v1/ordenes', { vehiculo: { patente: 'NUEVA1' }, problema: 'Patente nueva sin cliente' });
assert.equal(r.status, 400, 'patente nueva exige los datos del cliente');
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'X', telefono: '123' }, problema: 'Algo' });
assert.equal(r.status, 400);
// Cambio de dueño: la misma patente con el celular de otra persona pasa el vehículo al nuevo cliente.
const telNuevoDueno = telAzar(83000000);
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Nuevo Dueño', telefono: telNuevoDueno }, vehiculo: { patente: 'ABCD12' }, problema: 'Compró el auto' });
assert.equal(r.status, 201); assert.equal(r.data.orden.cliente_por_patente, false); assert.equal(r.data.orden.cliente_nombre, 'Nuevo Dueño');
r = await A.pedir('GET', '/api/v1/vehiculos/buscar?patente=ABCD12');
assert.equal(r.data.vehiculo.cliente_nombre, 'Nuevo Dueño');
const ordenCambio = r.data.vehiculo.id;
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { telefono: telCliente }, vehiculo: { patente: 'ABCD12' }, problema: 'Vuelve la dueña original' });
assert.equal(r.status, 201); assert.equal(r.data.orden.cliente_nombre, 'María Pérez');
void ordenCambio; void ordenSoloPatente;
ok('cliente por patente primero (o por celular), cambio de dueño, sin duplicar, numeración correlativa, validación');

// 3. Con 2 técnicos la orden queda sin asignar; se asigna a mano y el técnico la avanza.
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Juan' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Juan Técnico', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
r = await A.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Pedro Soto', telefono: telAzar(81000000) }, problema: 'Batería descargada', fecha_programada: '2026-12-24T10:30' });
assert.equal(r.data.orden.estado, 'recibida'); assert.equal(r.data.orden.numero, 6);
const o3 = r.data.orden.id;
r = await A.pedir('GET', '/api/v1/ordenes/resumen');
assert.equal(r.data.conteo.recibida, 1); assert.equal(r.data.conteo.asignada, 5); assert.equal(r.data.asignacion.modo, 'manual');
r = await A.pedir('GET', '/api/v1/ordenes?estado=sin_asignar');
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o3]);
r = await A.pedir('GET', `/api/v1/ordenes/${o3}`);
const juan = r.data.tecnicos.find((t) => t.nombre === 'Juan Técnico');
assert.ok(juan); assert.equal(r.data.puede_asignar, true);
r = await T.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.equal(r.status, 404, 'el técnico no ve órdenes que no son suyas');
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/asignar`, { tecnico_id: juan.id });
assert.equal(r.data.estado, 'asignada');
r = await T.pedir('GET', '/api/v1/ordenes');
assert.deepEqual(r.data.ordenes.map((o) => o.id), [o3], 'el técnico solo ve las suyas');
r = await T.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.deepEqual(r.data.siguientes, ['en_camino', 'en_sitio']); assert.equal(r.data.puede_asignar, false);
for (const e of ['en_camino', 'en_sitio', 'en_progreso']) {
  r = await T.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: e });
  assert.equal(r.status, 200, `${e}: ${JSON.stringify(r.data)}`);
}
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: 'completada' });
assert.equal(r.status, 409, 'a completada se llega con el cierre del trabajo');
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/cierre`, { notas: 'Batería nueva instalada', estado_pago: 'pagado', metodo_pago: 'efectivo', monto_cobrado: 60000 });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: 'cerrada' });
assert.equal(r.status, 409, 'el técnico no cierra');
r = await T.pedir('POST', `/api/v1/ordenes/${o3}/notas`, { texto: 'Se cambió la batería' });
assert.equal(r.status, 201);
r = await A.pedir('POST', `/api/v1/ordenes/${o3}/estado`, { estado: 'cerrada' });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/ordenes/${o3}`);
assert.equal(r.data.orden.estado, 'cerrada'); assert.ok(r.data.orden.cerrada_en); assert.deepEqual(r.data.siguientes, []);
assert.equal(r.data.eventos.filter((e) => e.tipo === 'estado').length, 5); assert.ok(r.data.eventos.some((e) => e.tipo === 'nota'));
ok('2 técnicos = manual: bandeja sin asignar, asignación, el técnico ve solo lo suyo y avanza; solo el dueño cierra');

// 4. Reglas de estados: saltos no permitidos, cancelar con motivo, quitar técnico.
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: 'completada' });
assert.equal(r.status, 409, 'no se salta de asignada a completada');
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/asignar`, { tecnico_id: null });
assert.equal(r.data.estado, 'recibida');
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: 'cancelada' });
assert.equal(r.status, 400, 'cancelar pide motivo');
r = await A.pedir('POST', `/api/v1/ordenes/${o1}/estado`, { estado: 'cancelada', nota: 'El cliente desistió' });
assert.equal(r.status, 200);
r = await A.pedir('PUT', `/api/v1/ordenes/${o1}`, { problema: 'Nuevo texto' });
assert.equal(r.status, 409, 'no se edita una orden cancelada');
r = await A.pedir('GET', '/api/v1/ordenes?estado=abiertas');
assert.ok(!r.data.ordenes.some((o) => o.id === o1));
ok('estados: no se saltan pasos, cancelar exige motivo, quitar técnico vuelve a recibida, cerradas no se editan');

// 5. Edición de la orden deja historial; el técnico no edita ni crea ni ve clientes.
r = await A.pedir('GET', '/api/v1/ordenes?q=2');
const o2 = r.data.ordenes.find((o) => o.numero === 2).id;
r = await A.pedir('PUT', `/api/v1/ordenes/${o2}`, { problema: 'Revisión general y alineación', monto_estimado: 30000, fecha_programada: '2026-12-26' });
assert.deepEqual(r.data.cambios.sort(), ['fecha_programada', 'monto_estimado', 'problema']);
r = await A.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.equal(r.data.eventos.at(-1).tipo, 'edicion');
r = await T.pedir('PUT', `/api/v1/ordenes/${o3}`, { problema: 'otro' });
assert.equal(r.status, 403);
r = await T.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Z', telefono: telAzar(82000000) }, problema: 'Algo raro' });
assert.equal(r.status, 403);
r = await T.pedir('GET', '/api/v1/clientes');
assert.equal(r.status, 403);
ok('edición con historial; el técnico no edita órdenes, no crea órdenes y no ve la lista de clientes');

// 6. Aislamiento: el negocio B no ve nada del A y numera desde 1.
r = await B.pedir('GET', `/api/v1/ordenes/${o2}`);
assert.equal(r.status, 404);
r = await B.pedir('GET', '/api/v1/ordenes?estado=todas');
assert.equal(r.data.ordenes.length, 0);
r = await A.pedir('GET', `/api/v1/clientes/buscar?telefono=${telCliente}`);
const idCliente = r.data.cliente.id;
r = await B.pedir('GET', `/api/v1/clientes/${idCliente}`);
assert.equal(r.status, 404);
r = await B.pedir('POST', `/api/v1/ordenes/${o2}/estado`, { estado: 'cancelada', nota: 'x' });
assert.equal(r.status, 404);
r = await B.pedir('POST', '/api/v1/ordenes', { cliente_id: idCliente, problema: 'Intento cruzado' });
assert.equal(r.status, 404, 'no puede usar clientes de otro negocio');
r = await B.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'María Pérez', telefono: telCliente }, vehiculo: { patente: 'ABCD12' }, problema: 'Mismo cliente en otro taller' });
assert.equal(r.status, 201); assert.equal(r.data.orden.numero, 1); assert.equal(r.data.orden.cliente_nuevo, true);
ok('aislamiento: otro negocio no ve ni cambia órdenes o clientes ajenos, y numera desde 1');

// 7. Ficha del cliente con vehículos y órdenes; editar cliente y vehículo.
r = await A.pedir('GET', `/api/v1/clientes/${idCliente}`);
assert.equal(r.data.vehiculos.length, 1); assert.equal(r.data.ordenes.length, 4);
r = await A.pedir('PUT', `/api/v1/clientes/${idCliente}`, { nombre: 'María Pérez Soto', telefono: telCliente, email: 'MARIA@EJEMPLO.CL' });
assert.equal(r.status, 200);
r = await A.pedir('POST', `/api/v1/clientes/${idCliente}/vehiculos`, { patente: 'ABCD12' });
assert.equal(r.status, 409, 'patente repetida');
r = await A.pedir('POST', `/api/v1/clientes/${idCliente}/vehiculos`, { patente: 'XY1234', marca: 'Kia' });
assert.equal(r.status, 201);
r = await A.pedir('PUT', `/api/v1/vehiculos/${r.data.vehiculo.id}`, { patente: 'XY1234', marca: 'Kia', modelo: 'Rio', anio: 2020 });
assert.equal(r.status, 200);
r = await A.pedir('GET', `/api/v1/clientes/${idCliente}`);
assert.equal(r.data.cliente.email, 'maria@ejemplo.cl'); assert.equal(r.data.vehiculos.length, 2);
ok('ficha del cliente con vehículos y órdenes; edición de cliente y vehículo; patente única por negocio');

// 8. Pantallas: panel y app de técnicos cargan para cada rol.
r = await A.pedir('GET', `/n/taller-a-${sufijo}/`);
assert.equal(r.status, 200);
r = await T.pedir('GET', `/n/taller-a-${sufijo}/tecnicos/`);
assert.equal(r.status, 200);
ok('pantallas del panel y de técnicos responden');

console.log(`\nTodas las pruebas de la fase 2 pasaron (${paso}).`);
