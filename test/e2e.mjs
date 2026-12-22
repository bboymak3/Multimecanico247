// Prueba de punta a punta contra un servidor local (wrangler dev).
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e.mjs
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

// Pantallas y protección básica
const anon = new Cliente();
let r = await anon.pedir('GET', '/');
assert.equal(r.status, 302); assert.match(r.headers.get('location'), /\/login\/$/);
r = await anon.pedir('GET', '/login/');
assert.equal(r.status, 200); assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
r = await anon.pedir('GET', '/_p/panel/');
assert.equal(r.status, 404);
r = await anon.pedir('GET', '/admin/');
assert.equal(r.status, 302);
ok('pantallas: raíz redirige a login, CSP presente, pantallas internas y admin protegidos');

// Administrador general
const sa = new Cliente();
r = await sa.pedir('GET', `/api/v1/registro/invitacion?inv=${SA_TOKEN}`);
assert.equal(r.data.tipo, 'superadmin');
const datosSa = { inv: SA_TOKEN, usuario: { nombre: 'Admin Prueba', telefono: '9' + String(10000000 + Math.floor(Math.random() * 89999999)), password: 'clave1234' } };
r = await sa.pedir('POST', '/api/v1/registro', datosSa, { origen: null });
assert.equal(r.status, 403, 'sin Origin debe rechazarse');
r = await sa.pedir('POST', '/api/v1/registro', datosSa, { origen: 'https://malo.example' });
assert.equal(r.status, 403, 'otro origen debe rechazarse');
r = await sa.pedir('POST', '/api/v1/registro', datosSa);
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.redirect, '/admin/'); assert.ok(sa.cookie);
r = await sa.pedir('POST', '/api/v1/registro', datosSa);
assert.equal(r.status, 404, 'la invitación no se puede reutilizar');
r = await sa.pedir('GET', '/admin/');
assert.equal(r.status, 200);
ok('superadmin: registro con invitación, CSRF por Origin, invitación de un solo uso');

// Negocio 1
r = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: 'Taller uno', dias: 7 });
assert.equal(r.status, 201); const invN1 = tokenDe(r.data.invitacion.link);
const d1 = new Cliente();
r = await d1.pedir('GET', `/api/v1/registro/slug?inv=${invN1}&slug=admin`);
assert.equal(r.data.disponible, false);
const slug1 = `taller-uno-${sufijo}`;
r = await d1.pedir('GET', `/api/v1/registro/slug?inv=${invN1}&slug=${slug1}`);
assert.equal(r.data.disponible, true);
const tel1 = '9' + String(20000000 + Math.floor(Math.random() * 79999999));
const base1 = { inv: invN1, negocio: { nombre: 'Taller Uno', slug: slug1, telefono: tel1, rut: '11.111.111-2', comuna: 'Maipú' }, usuario: { nombre: 'Dueña Uno', telefono: tel1, password: 'dueno1234' } };
r = await d1.pedir('POST', '/api/v1/registro', base1);
assert.equal(r.status, 400, 'RUT inválido debe rechazarse'); assert.match(r.data.error, /RUT/);
base1.negocio.rut = '11.111.111-1';
r = await d1.pedir('POST', '/api/v1/registro', { ...base1, usuario: { ...base1.usuario, password: 'corta' } });
assert.equal(r.status, 400);
r = await d1.pedir('POST', '/api/v1/registro', base1);
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.redirect, `/n/${slug1}/`);
r = await d1.pedir('GET', '/api/v1/negocio');
assert.equal(r.data.negocio.rut, '11111111-1'); assert.equal(r.data.asignacion.modo, 'automatica');
assert.match(r.data.links.orden_express, new RegExp(`/n/${slug1}/orden-express/$`));
r = await d1.pedir('GET', `/n/${slug1}/`);
assert.equal(r.status, 200);
ok('negocio: registro con validación de RUT y contraseña, links propios, regla con 1 técnico = automática');

// Técnico del negocio 1
r = await d1.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Pedro' });
assert.equal(r.status, 201); const invT = tokenDe(r.data.invitacion.link);
const t1 = new Cliente();
r = await t1.pedir('GET', `/api/v1/registro/invitacion?inv=${invT}`);
assert.equal(r.data.tipo, 'usuario'); assert.equal(r.data.negocio_nombre, 'Taller Uno');
r = await t1.pedir('POST', '/api/v1/registro', { inv: invT, usuario: { nombre: 'Pedro', telefono: tel1, password: 'tecnico123' } });
assert.equal(r.status, 409, 'celular duplicado');
const telT = '9' + String(30000000 + Math.floor(Math.random() * 69999999));
r = await t1.pedir('POST', '/api/v1/registro', { inv: invT, usuario: { nombre: 'Pedro', telefono: telT, password: 'tecnico123' } });
assert.equal(r.status, 201, JSON.stringify(r.data)); assert.equal(r.data.redirect, `/n/${slug1}/tecnicos/`);
r = await t1.pedir('GET', '/api/v1/negocio');
assert.equal(r.status, 403, 'el técnico no ve los datos del negocio');
r = await t1.pedir('GET', `/n/${slug1}/`);
assert.equal(r.status, 302); assert.match(r.headers.get('location'), /\/tecnicos\/$/);
r = await t1.pedir('GET', `/n/${slug1}/tecnicos/`);
assert.equal(r.status, 200);
r = await d1.pedir('GET', '/api/v1/negocio/usuarios');
assert.equal(r.data.asignacion.modo, 'manual'); assert.equal(r.data.asignacion.tecnicos_activos, 2);
const yoD1 = r.data.usuarios.find((u) => u.rol === 'dueno');
r = await d1.pedir('PUT', `/api/v1/negocio/usuarios/${yoD1.id}`, { es_tecnico: false });
assert.equal(r.data.asignacion.modo, 'automatica');
r = await d1.pedir('PUT', `/api/v1/negocio/usuarios/${yoD1.id}`, { activo: false });
assert.equal(r.status, 400, 'no puede desactivarse a sí mismo');
ok('técnico: invitación del dueño, permisos por rol, regla 2 técnicos = manual, dueño puede no contar como técnico');

// Negocio 2 y aislamiento entre negocios
r = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: 'Taller dos' });
const invN2 = tokenDe(r.data.invitacion.link);
const d2 = new Cliente();
const slug2 = `taller-dos-${sufijo}`;
const tel2 = '9' + String(40000000 + Math.floor(Math.random() * 59999999));
r = await d2.pedir('POST', '/api/v1/registro', { inv: invN2, negocio: { nombre: 'Taller Dos', slug: slug2, telefono: tel2 }, usuario: { nombre: 'Dueño Dos', telefono: tel2, password: 'dueno2345' } });
assert.equal(r.status, 201, JSON.stringify(r.data));
r = await d2.pedir('GET', `/n/${slug1}/`);
assert.equal(r.status, 302, 'no puede abrir el panel de otro negocio');
r = await d1.pedir('GET', '/api/v1/negocio/usuarios');
const pedro = r.data.usuarios.find((u) => u.nombre === 'Pedro');
r = await d2.pedir('PUT', `/api/v1/negocio/usuarios/${pedro.id}`, { activo: false });
assert.equal(r.status, 404, 'no puede tocar usuarios de otro negocio');
r = await d2.pedir('GET', '/api/v1/negocio/usuarios');
assert.equal(r.data.usuarios.length, 1);
ok('aislamiento: un dueño no ve ni modifica nada de otro negocio');

// Login y límite de intentos
const l = new Cliente();
r = await l.pedir('POST', '/api/v1/auth/login', { usuario: telT, password: 'tecnico123' });
assert.equal(r.status, 200); assert.equal(r.data.redirect, `/n/${slug1}/tecnicos/`);
for (let i = 0; i < 5; i++) {
  r = await l.pedir('POST', '/api/v1/auth/login', { usuario: tel2, password: 'mala-clave-1' });
  assert.equal(r.status, 401);
}
r = await l.pedir('POST', '/api/v1/auth/login', { usuario: tel2, password: 'dueno2345' });
assert.equal(r.status, 429, 'tras 5 fallos se bloquea aunque la clave sea correcta');
r = await l.pedir('POST', '/api/v1/auth/login', { usuario: 'nadie@ejemplo.cl', password: 'x1234567' });
assert.equal(r.status, 401);
ok('login: por celular, redirección por rol, bloqueo tras 5 intentos fallidos');

// Desactivar técnico cierra su sesión
r = await d1.pedir('PUT', `/api/v1/negocio/usuarios/${pedro.id}`, { activo: false });
assert.equal(r.status, 200);
r = await t1.pedir('GET', '/api/v1/auth/yo');
assert.equal(r.status, 401, 'la sesión del técnico desactivado se cierra');
ok('desactivar a un técnico cierra su sesión');

// Suspensión de negocio y página pública
r = await d2.pedir('GET', `/api/v1/p/${slug1}`);
assert.equal(r.status, 200); assert.deepEqual(Object.keys(r.data.negocio).sort(), ['color_primario', 'nombre', 'whatsapp'], 'solo datos públicos del negocio');
const negs = (await sa.pedir('GET', '/api/v1/admin/negocios')).data.negocios;
const n1 = negs.find((n) => n.slug === slug1);
r = await d1.pedir('POST', `/api/v1/admin/negocios/${n1.id}/estado`, { estado: 'suspendido' });
assert.equal(r.status, 403, 'un dueño no puede usar rutas del administrador');
r = await sa.pedir('POST', `/api/v1/admin/negocios/${n1.id}/estado`, { estado: 'suspendido' });
assert.equal(r.status, 200);
r = await d1.pedir('GET', '/api/v1/negocio');
assert.equal(r.status, 401, 'sesiones del negocio suspendido quedan cerradas');
r = await anon.pedir('GET', `/api/v1/p/${slug1}`);
assert.equal(r.status, 404);
r = await anon.pedir('GET', `/n/${slug1}/orden-express/`);
assert.equal(r.status, 200);
r = await sa.pedir('POST', `/api/v1/admin/negocios/${n1.id}/estado`, { estado: 'activo' });
assert.equal(r.status, 200);
ok('suspensión: cierra sesiones y oculta la página pública; solo el administrador puede hacerlo');

// Cierre de sesión
r = await d2.pedir('POST', '/api/v1/auth/logout', {});
assert.equal(r.status, 200);
r = await d2.pedir('GET', '/api/v1/auth/yo');
assert.equal(r.status, 401);
ok('logout borra la sesión');

console.log(`\nTodas las pruebas pasaron (${paso}).`);
