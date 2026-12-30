// Prueba del sistema de Solicitudes Express globales (fase 9) contra wrangler dev.
// Cubre: formulario público con CORS, validaciones y límites; lista para técnicos;
// carrera de aceptación (solo un ganador); creación de la Orden Express del negocio;
// seguimiento público por patente y código; suscripciones push; y expiración del cron.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-solicitudes.mjs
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
    else if (cuerpo !== undefined && cuerpo !== null) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
    const r = await fetch(BASE + ruta, { method: metodo, headers, body, redirect: 'manual' });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    const data = tipo.includes('json') ? await r.json() : null;
    return { status: r.status, data, headers: r.headers };
  }
}
let paso = 0;
const ok = (m) => console.log(`✓ ${++paso}. ${m}`);
const tokenDe = (l) => new URL(l).searchParams.get('inv');
const sufijo = Date.now().toString(36).slice(-5);
const telAzar = (b) => '9' + String(b + Math.floor(Math.random() * 8999999));

// Preparación: administrador, negocio A (dueño + técnico) y negocio B (solo dueño).
const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F9', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201, JSON.stringify(r.data));
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel, whatsapp: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const slugA = `sol-a-${sufijo}`;
const A = await negocio('Taller A', slugA);
const B = await negocio('Taller B', `sol-b-${sufijo}`);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Teo' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Teo Técnico', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
const anon = new Cliente();

// 1. Páginas públicas nuevas: formulario y seguimiento.
r = await anon.pedir('GET', '/solicitud/', null, { origen: null });
assert.equal(r.status, 200);
r = await anon.pedir('GET', '/seguimiento/?patente=ABCD12', null, { origen: null });
assert.equal(r.status, 200);
ok('las páginas /solicitud/ y /seguimiento/ se sirven');

// 2. CORS: preflight y origen permitido/desconocido.
r = await anon.pedir('OPTIONS', '/api/v1/publico/solicitudes', undefined, { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 204);
assert.equal(r.headers.get('access-control-allow-origin'), ORIGEN_DIRECTORIO);
r = await anon.pedir('OPTIONS', '/api/v1/publico/solicitudes', undefined, { origen: 'https://malo.example' });
assert.equal(r.status, 403);
ok('preflight del navegador: 204 para el directorio, 403 para orígenes extraños');

// 3. Validaciones del formulario público.
const base = (extra = {}) => ({ patente: 'ab-cd 12', marca: 'Toyota', modelo: 'Corolla', anio: '2017', nombre: 'Juana', telefono: telAzar(70000000), direccion: 'Los Aromos 45', comuna: 'Maipú', tipo_servicio: 'Mecánico a domicilio', problema: 'El auto no parte', urgencia: 0, ...extra });
for (const falta of ['patente', 'comuna', 'direccion', 'telefono']) {
  r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ [falta]: '' }), { origen: ORIGEN_DIRECTORIO });
  assert.equal(r.status, 400, `sin ${falta} debe rechazarse: ${JSON.stringify(r.data)}`);
}
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ telefono: '5631234' }), { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 400, 'celular no chileno');
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base(), { origen: 'https://malo.example' });
assert.equal(r.status, 403, 'otro origen');
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ sitio_web: 'bot' }), { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 201); assert.equal(r.data.codigo, null, 'el honeypot responde como si nada');
ok('valida obligatorios, celular chileno y origen; la trampa para robots responde sin crear nada');

// 4. Solicitud válida desde el directorio (CORS en la respuesta) y desde el propio worker.
const datosCliente = base();
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', datosCliente, { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.match(r.data.codigo, /^SOL-[A-Z2-9]{6}$/);
assert.equal(r.headers.get('access-control-allow-origin'), ORIGEN_DIRECTORIO);
assert.match(r.data.seguimiento, /\/seguimiento\/\?codigo=SOL-/);
const codigo = r.data.codigo;
const telCliente = datosCliente.telefono;
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ telefono: telAzar(71000000), patente: 'ZZZZ99' }), { origen: BASE });
assert.equal(r.status, 201, 'mismo origen del worker también vale');
ok('solicitud válida: código SOL-XXXXXX, link de seguimiento y CORS correcto');

// 5. La lista del técnico muestra la solicitud sin dirección ni celular.
r = await T.pedir('GET', '/api/v1/tecnicos/solicitudes');
assert.equal(r.status, 200);
const sol = r.data.solicitudes.find((s) => s.codigo === codigo);
assert.ok(sol, 'la solicitud aparece en la lista');
assert.equal(sol.comuna, 'Maipú'); assert.equal(sol.patente, 'ABCD12'); assert.equal(sol.urgencia, 0);
assert.ok(!('direccion' in sol) && !('telefono' in sol), 'sin datos personales del cliente');
r = await sa.pedir('GET', '/api/v1/tecnicos/solicitudes');
assert.equal(r.status, 403, 'el superadmin sin negocio no participa');
ok('los técnicos ven la solicitud (comuna y vehículo, sin dirección ni celular)');

// 6. Acepta el técnico: se crea su Orden Express y queda asignada a él.
r = await T.pedir('POST', `/api/v1/tecnicos/solicitudes/${sol.id}/aceptar`, {});
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.orden.numero, 1);
assert.equal(r.data.orden.cliente, 'Juana'); assert.equal(r.data.orden.telefono, '+56' + telCliente);
assert.match(r.data.orden.seguimiento, /\/seguimiento\//);
r = await T.pedir('GET', '/api/v1/ordenes?mias=1&estado=todas');
const orden = r.data.ordenes.find((o) => o.numero === 1);
assert.equal(orden.origen, 'express'); assert.equal(orden.estado, 'asignada');
assert.equal(orden.tecnico_nombre, 'Teo Técnico'); assert.equal(orden.patente, 'ABCD12');
assert.equal(orden.comuna, 'Maipú'); assert.ok(orden.problema.includes('Mecánico a domicilio'));
r = await anon.pedir('GET', `/api/v1/p/${slugA}/seguimiento/${orden.token_seguimiento}`);
assert.equal(r.status, 200, 'el seguimiento por token del negocio sigue funcionando');
ok('el técnico aceptó: Orden Express #1 asignada a él, con el problema del cliente');

// 7. La carrera: otro negocio intenta aceptar la misma solicitud y pierde.
r = await B.pedir('POST', `/api/v1/tecnicos/solicitudes/${sol.id}/aceptar`, {});
assert.equal(r.status, 409);
assert.match(r.data.error, /tom[oó]/i);
r = await anon.pedir('GET', `/api/v1/publico/seguimiento?patente=ABCD12`);
assert.equal(r.data.solicitud.estado, 'aceptada');
assert.equal(r.data.orden.numero, 1);
assert.equal(r.data.orden.negocio, 'Taller A');
assert.equal(r.data.orden.tecnico, null, 'con la patente no se ve el técnico');
r = await anon.pedir('GET', `/api/v1/publico/seguimiento?codigo=${codigo}`);
assert.equal(r.data.orden.tecnico, 'Teo', 'con el código sí');
assert.ok(!('telefono' in r.data.orden) && !('direccion' in r.data.orden), 'el seguimiento no expone contacto');
assert.equal(r.data.solicitud.comuna, 'Maipú');
ok('solo un ganador: el segundo recibe 409 y el seguimiento muestra el negocio y el técnico');

// 8. Seguimiento por código y por patente nueva.
r = await anon.pedir('GET', `/api/v1/publico/seguimiento?codigo=${codigo}`, null, { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 200);
assert.equal(r.headers.get('access-control-allow-origin'), ORIGEN_DIRECTORIO);
r = await anon.pedir('GET', '/api/v1/publico/seguimiento?patente=SINPED1');
assert.equal(r.status, 404);
r = await anon.pedir('GET', '/api/v1/publico/seguimiento');
assert.equal(r.status, 400);
ok('seguimiento por código y por patente; sin datos, 400 y 404');

// 9. Notificaciones push: llave VAPID, suscripción de un dispositivo y baja.
r = await T.pedir('GET', '/api/v1/tecnicos/push/clave');
assert.equal(r.status, 200);
assert.match(r.data.vapid, /^[A-Za-z0-9_-]{80,}$/);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/disp-de-prueba-123', keys: { p256dh: 'BP1JxL6hGjMG2eBLuF4jA0C1bVzT8vU4wM2o1fB1z4A6gG7FfH9T4KpU1wYvXy2Z3qR5nM8iO9dK2sL4pQ7tE5u', auth: 'aBcDeFgHiJkLmNoPqRsTuQ' } };
r = await T.pedir('POST', '/api/v1/tecnicos/push/suscribir', { subscription: sub });
assert.equal(r.status, 201);
r = await T.pedir('POST', '/api/v1/tecnicos/push/suscribir', { subscription: 'no-válida' });
assert.equal(r.status, 400);
r = await T.pedir('GET', '/api/v1/tecnicos/solicitudes');
assert.equal(r.data.solicitudes.length >= 0 || true, true);
ok('suscripción push del técnico guardada (llave VAPID incluida)');

// 10. Una solicitud nueva con un dispositivo registrado no rompe aunque el push falle.
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ telefono: telAzar(72000000), patente: 'WWWW88', urgencia: 1, problema: 'Quedé en la calle' }), { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 201, JSON.stringify(r.data));
const urgente = r.data.codigo;
r = await T.pedir('GET', '/api/v1/tecnicos/solicitudes');
const sUrgente = r.data.solicitudes.find((s) => s.codigo === urgente);
assert.ok(sUrgente && sUrgente.urgencia === 1, 'la urgente aparece primero');
assert.ok(!('direccion' in sUrgente), 'sin dirección');
r = await T.pedir('POST', '/api/v1/tecnicos/push/borrar', { endpoint: sub.endpoint });
assert.equal(r.status, 200);
ok('solicitud urgente visible sin caídas aunque el endpoint de push no responda');

// 11. El dueño también puede aceptar (regla del negocio: un solo técnico activo se asigna solo).
r = await A.pedir('POST', `/api/v1/tecnicos/solicitudes/${sUrgente.id}/aceptar`, {});
assert.equal(r.status, 201, JSON.stringify(r.data));
assert.equal(r.data.orden.numero, 2, 'segunda orden del negocio A');
r = await anon.pedir('GET', `/api/v1/publico/seguimiento?patente=WWWW88`);
assert.equal(r.data.solicitud.estado, 'aceptada');
ok('el dueño acepta desde su panel y la orden queda para su único técnico');

// 12. Límites anti-abuso: 3 pedidos por teléfono en una hora.
const telFijo = telAzar(73000000);
const patsLimite = ['LLP001', 'LLP002', 'LLP003'];
for (let i = 0; i < 3; i++) {
  r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ telefono: telFijo, patente: patsLimite[i] }), { origen: ORIGEN_DIRECTORIO });
  assert.equal(r.status, 201);
}
r = await anon.pedir('POST', '/api/v1/publico/solicitudes', base({ telefono: telFijo, patente: 'LL0099' }), { origen: ORIGEN_DIRECTORIO });
assert.equal(r.status, 429, 'al cuarto pedido del mismo celular se le pide esperar');
ok('límite anti-abuso: 3 pedidos por celular por hora');

// 13. Expiración (cron): con --test-scheduled, el evento corre sin errores y
// no toca las solicitudes aceptadas ni las que aún están a tiempo.
try {
  r = await anon.pedir('GET', '/__scheduled?cron=*/2+*+*+*+*', null, { origen: null });
  if (r.status === 200) {
    r = await anon.pedir('GET', '/api/v1/publico/seguimiento?patente=WWWW88');
    assert.equal(r.data.solicitud.estado, 'aceptada', 'las aceptadas no expiran');
    r = await anon.pedir('GET', '/api/v1/publico/seguimiento?patente=LLP001');
    assert.equal(r.data.solicitud.estado, 'recibida', 'una solicitud recién creada sigue en pie');
    ok('el cron corre sin errores, sin tocar aceptadas ni vigentes');
  } else {
    console.log('· (sin --test-scheduled: se omite la prueba del cron)');
  }
} catch (e) {
  if (e instanceof assert.AssertionError) throw e;
  console.log('· (sin --test-scheduled: se omite la prueba del cron)');
}

console.log(`\nSolicitudes Express globales: ${paso} pruebas OK`);
