// Prueba del resumen del día, el tablero del admin general y "Entrar como el dueño", contra wrangler dev.
// Uso: BASE=http://127.0.0.1:8787 SA_TOKEN=<token de invitación superadmin> node test/e2e-fase8.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const SA_TOKEN = process.env.SA_TOKEN;
if (!SA_TOKEN) throw new Error('Falta SA_TOKEN');

// Cliente con varias cookies, como un navegador.
class Cliente {
  constructor() { this.jar = new Map(); }
  get cookie() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async pedir(metodo, ruta, cuerpo, { origen = BASE } = {}) {
    const headers = {};
    if (this.jar.size) headers.Cookie = this.cookie;
    if (origen) headers.Origin = origen;
    let body;
    if (cuerpo !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(cuerpo); }
    const r = await fetch(BASE + ruta, { method: metodo, headers, body, redirect: 'manual' });
    for (const sc of r.headers.getSetCookie()) {
      const [par, ...attrs] = sc.split(';');
      const i = par.indexOf('=');
      const k = par.slice(0, i).trim(); const v = par.slice(i + 1).trim();
      if (!v || attrs.some((a) => a.trim().toLowerCase() === 'max-age=0')) this.jar.delete(k); else this.jar.set(k, v);
    }
    const tipo = r.headers.get('content-type') || '';
    const data = tipo.includes('json') ? await r.json() : null;
    return { status: r.status, data, headers: r.headers };
  }
}
let paso = 0;
const ok = (m) => console.log(`✓ ${++paso}. ${m}`);
const tokenDe = (l) => new URL(l).searchParams.get('inv');
const sufijo = Date.now().toString(36).slice(-5);
const telAzar = (b) => '9' + String(b + Math.floor(Math.random() * 9999999));

const sa = new Cliente();
let r = await sa.pedir('POST', '/api/v1/registro', { inv: SA_TOKEN, usuario: { nombre: 'Admin F8', telefono: telAzar(50000000), password: 'clave1234' } });
assert.equal(r.status, 201);
async function negocio(nombre, slug) {
  const x = await sa.pedir('POST', '/api/v1/admin/invitaciones', { nota: nombre });
  const c = new Cliente(); const tel = telAzar(60000000);
  const y = await c.pedir('POST', '/api/v1/registro', { inv: tokenDe(x.data.invitacion.link), negocio: { nombre, slug, telefono: tel }, usuario: { nombre: `Dueño ${nombre}`, telefono: tel, password: 'dueno1234' } });
  assert.equal(y.status, 201, JSON.stringify(y.data));
  return c;
}
const slugA = `hoy-a-${sufijo}`, slugB = `hoy-b-${sufijo}`;
const A = await negocio('Hoy A', slugA);
const B = await negocio('Hoy B', slugB);
r = await A.pedir('POST', '/api/v1/negocio/invitaciones', { rol: 'tecnico', nota: 'Tito' });
const T = new Cliente();
r = await T.pedir('POST', '/api/v1/registro', { inv: tokenDe(r.data.invitacion.link), usuario: { nombre: 'Tito Hoy', telefono: telAzar(80000000), password: 'tecnico123' } });
assert.equal(r.status, 201);
const usA = (await A.pedir('GET', '/api/v1/negocio/usuarios')).data.usuarios;
const tito = usA.find((u) => u.nombre === 'Tito Hoy');
const nueva = (c, extra) => c.pedir('POST', '/api/v1/ordenes', { cliente: { nombre: 'Cliente Hoy', telefono: telAzar(70000000) }, problema: 'Revisión', ...extra });
const negocioA = (await sa.pedir('GET', '/api/v1/admin/negocios')).data.negocios.find((n) => n.slug === slugA);

// 1. Resumen del día del dueño.
const sinAsignar = (await nueva(A)).data.orden.id;
const conTito = (await nueva(A, { tecnico_id: tito.id })).data.orden.id;
r = await A.pedir('POST', `/api/v1/ordenes/${conTito}/cierre`, { monto_base: 30000, items: [], notas: 'Listo', pagado: false, motivo_no_pago: 'sin_efectivo' });
assert.equal(r.status, 200, JSON.stringify(r.data));
r = await A.pedir('GET', '/api/v1/negocio/hoy');
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.cifras.creadas_hoy, 2);
assert.equal(r.data.cifras.sin_asignar, 1);
assert.equal(r.data.cifras.completadas_hoy, 1);
assert.equal(r.data.ordenes[0].id, sinAsignar, 'la que espera técnico va primero');
assert.equal(r.data.tecnicos_del_mes[0].nombre, 'Tito Hoy');
assert.equal(r.data.tecnicos_del_mes[0].trabajos, 1);
assert.equal((await T.pedir('GET', '/api/v1/negocio/hoy')).status, 403, 'el técnico no lo ve');
assert.equal((await B.pedir('GET', '/api/v1/negocio/hoy')).data.cifras.creadas_hoy, 0, 'cada negocio ve lo suyo');
ok('resumen del día: órdenes de hoy, sin asignar, completadas y técnico del mes; el técnico no entra');

// 2. Tablero de todos los negocios.
r = await sa.pedir('GET', '/api/v1/admin/tablero');
assert.equal(r.status, 200);
const tA = r.data.negocios.find((n) => n.slug === slugA);
assert.equal(tA.hoy, 2);
assert.equal(tA.sin_asignar, 1);
assert.equal(tA.completadas_mes, 1);
assert.equal(tA.ingresos_mes, 30000);
assert.ok(r.data.totales.negocios >= 2);
assert.ok(r.data.actividad.length > 0);
assert.equal((await A.pedir('GET', '/api/v1/admin/tablero')).status, 403);
ok('tablero: cifras por negocio, totales y actividad; solo el admin general');

// 3. Entrar como el dueño: cookie aparte, la sesión del admin sigue igual.
assert.equal((await A.pedir('POST', `/api/v1/admin/negocios/${negocioA.id}/entrar`, {})).status, 403, 'un dueño no puede');
assert.equal((await sa.pedir('POST', `/api/v1/admin/negocios/${negocioA.id}/entrar`, {}, { origen: 'https://otro.example' })).status, 403, 'otro origen no');
const sesionAdmin = sa.jar.get('gp_sesion');
r = await sa.pedir('POST', `/api/v1/admin/negocios/${negocioA.id}/entrar`, {});
assert.equal(r.status, 200, JSON.stringify(r.data));
assert.equal(r.data.redirect, `/n/${slugA}/`);
assert.ok(sa.jar.get('gp_vista'), 'cookie de la vista');
assert.equal(sa.jar.get('gp_sesion'), sesionAdmin, 'la sesión del admin no cambia');
r = await sa.pedir('GET', '/api/v1/negocio');
assert.equal(r.status, 200);
assert.equal(r.data.negocio.slug, slugA);
assert.equal(r.data.usuario.rol, 'dueno');
assert.equal(r.data.vista.negocio, 'Hoy A');
assert.equal((await sa.pedir('GET', '/api/v1/auth/yo')).data.vista.negocio, 'Hoy A');
assert.equal((await sa.pedir('GET', '/api/v1/admin/negocios')).status, 200, 'su panel de admin sigue funcionando');
assert.equal((await sa.pedir('GET', `/n/${slugA}/`)).status, 200);
r = await sa.pedir('GET', `/n/${slugB}/`);
assert.equal(r.status, 302);
assert.ok(r.headers.get('location').endsWith('/admin/'), 'otro negocio lo devuelve a su panel');
assert.equal((await sa.pedir('GET', '/admin/')).status, 200);
assert.equal((await sa.pedir('GET', '/api/v1/finanzas/resumen')).status, 200, 've lo mismo que el dueño');
ok('entrar como el dueño: ve el panel de ese negocio con permisos de dueño y su sesión de admin sigue viva');

// 4. Cada cambio queda registrado.
r = await nueva(sa);
assert.equal(r.status, 201);
r = await sa.pedir('GET', '/api/v1/admin/tablero');
const entrada = r.data.entradas[0];
assert.equal(entrada.negocio_nombre, 'Hoy A');
assert.equal(entrada.admin_nombre, 'Admin F8');
assert.equal(entrada.cambios, 1);
assert.equal(entrada.terminado_en, null);
ok('registro: la entrada y cada cambio hecho como el dueño');

// 5. La cookie de la vista sola no sirve, ni en manos de otra persona.
const robada = sa.jar.get('gp_vista');
const solo = new Cliente(); solo.jar.set('gp_vista', robada);
assert.equal((await solo.pedir('GET', '/api/v1/negocio')).status, 401);
B.jar.set('gp_vista', robada);
r = await B.pedir('GET', '/api/v1/negocio');
assert.equal(r.data.negocio.slug, slugB, 'otro usuario sigue siendo él mismo');
assert.equal(r.data.vista, null);
B.jar.delete('gp_vista');
ok('seguridad: la vista solo vale junto con la sesión del mismo admin');

// 6. Volver a mi panel: termina la vista y no se puede reusar.
r = await sa.pedir('POST', '/api/v1/admin/vista/salir', {});
assert.equal(r.status, 200);
assert.equal(r.data.redirect, '/admin/');
assert.equal(sa.jar.get('gp_vista'), undefined);
assert.equal((await sa.pedir('GET', '/api/v1/negocio')).status, 403, 'ya no es el dueño');
sa.jar.set('gp_vista', robada);
assert.equal((await sa.pedir('GET', '/api/v1/negocio')).status, 403, 'la cookie vieja ya no sirve');
sa.jar.delete('gp_vista');
r = await sa.pedir('GET', '/api/v1/admin/tablero');
assert.ok(r.data.entradas[0].terminado_en, 'la entrada queda cerrada');
ok('volver a mi panel: termina la vista y la cookie vieja ya no sirve');

// 7. Salir del todo cierra las dos.
await sa.pedir('POST', `/api/v1/admin/negocios/${negocioA.id}/entrar`, {});
const v2 = sa.jar.get('gp_vista'); const s2 = sa.jar.get('gp_sesion');
r = await sa.pedir('POST', '/api/v1/auth/logout', {});
assert.equal(r.status, 200);
assert.equal(sa.jar.size, 0, 'se borran las dos cookies');
const viejo = new Cliente(); viejo.jar.set('gp_sesion', s2); viejo.jar.set('gp_vista', v2);
assert.equal((await viejo.pedir('GET', '/api/v1/negocio')).status, 401);
ok('cerrar sesión: termina la sesión del admin y la vista');

console.log(`\nTodas las pruebas de la fase 8 pasaron (${paso}).`);
