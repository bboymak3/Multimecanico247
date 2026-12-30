// multimecanico247 multi-negocio · Worker principal: acceso, órdenes, Orden Express, cierre, finanzas y mensajes de WhatsApp.
import { errorJson, HttpError, exigirMismoOrigen, conSeguridad } from './lib/http.js';
import { leerSesion, inicioPara, cookieRenovada } from './lib/auth.js';
import * as auth from './routes/auth.js';
import * as invitaciones from './routes/invitaciones.js';
import * as registro from './routes/registro.js';
import * as negocio from './routes/negocio.js';
import * as admin from './routes/admin.js';
import * as clientes from './routes/clientes.js';
import * as ordenes from './routes/ordenes.js';
import * as express from './routes/express.js';
import * as trabajo from './routes/trabajo.js';
import * as finanzas from './routes/finanzas.js';
import * as restablecer from './routes/restablecer.js';
import * as agenda from './routes/agenda.js';
import * as publico from './routes/publico.js';
import * as solicitudes from './routes/solicitudes.js';
import { servirEstatico } from './lib/estaticos.js';
import { guardarContexto } from './lib/fondo.js';

// Tabla de rutas de la API: [método, patrón, función]. Los :parámetros se pasan en orden.
const RUTAS = [
  ['POST', '/api/v1/auth/login', auth.login],
  ['POST', '/api/v1/auth/logout', auth.logout],
  ['GET', '/api/v1/auth/yo', auth.yo],

  ['GET', '/api/v1/registro/invitacion', registro.verInvitacion],
  ['GET', '/api/v1/registro/slug', registro.revisarSlug],
  ['POST', '/api/v1/registro', registro.registrar],

  ['GET', '/api/v1/negocio', negocio.ver],
  ['GET', '/api/v1/negocio/hoy', negocio.hoy],
  ['PUT', '/api/v1/negocio', negocio.actualizar],
  ['GET', '/api/v1/negocio/usuarios', negocio.listarUsuarios],
  ['PUT', '/api/v1/negocio/usuarios/:id', negocio.actualizarUsuario],
  ['GET', '/api/v1/negocio/invitaciones', invitaciones.negocioListar],
  ['POST', '/api/v1/negocio/invitaciones', invitaciones.negocioCrear],
  ['POST', '/api/v1/negocio/invitaciones/:id/revocar', invitaciones.negocioRevocar],

  ['GET', '/api/v1/clientes/buscar', clientes.buscarPorTelefono],
  ['GET', '/api/v1/clientes', clientes.listar],
  ['POST', '/api/v1/clientes', clientes.crear],
  ['GET', '/api/v1/clientes/:id', clientes.ver],
  ['PUT', '/api/v1/clientes/:id', clientes.actualizar],
  ['POST', '/api/v1/clientes/:id/vehiculos', clientes.crearVehiculo],
  ['GET', '/api/v1/vehiculos/buscar', clientes.buscarPatente],
  ['PUT', '/api/v1/vehiculos/:id', clientes.actualizarVehiculo],

  ['GET', '/api/v1/ordenes/resumen', ordenes.resumen],
  ['GET', '/api/v1/ordenes', ordenes.listar],
  ['POST', '/api/v1/ordenes', ordenes.crear],
  ['GET', '/api/v1/ordenes/:id', ordenes.ver],
  ['PUT', '/api/v1/ordenes/:id', ordenes.actualizar],
  ['POST', '/api/v1/ordenes/:id/estado', ordenes.cambiarEstado],
  ['POST', '/api/v1/ordenes/:id/asignar', ordenes.asignar],
  ['POST', '/api/v1/ordenes/:id/notas', ordenes.agregarNota],
  ['POST', '/api/v1/ordenes/:id/fotos', trabajo.subirFoto],
  ['POST', '/api/v1/ordenes/:id/cierre', trabajo.cerrarTrabajo],

  ['GET', '/api/v1/admin/negocios', admin.listarNegocios],
  ['GET', '/api/v1/admin/tablero', admin.tablero],
  ['POST', '/api/v1/admin/negocios/:id/entrar', admin.entrarComoDueno],
  ['POST', '/api/v1/admin/vista/salir', admin.salirDeVista],
  ['GET', '/api/v1/admin/ordenes', admin.listarOrdenes],
  ['GET', '/api/v1/admin/clientes', admin.listarClientes],
  ['GET', '/api/v1/admin/tecnicos', admin.listarTecnicos],
  ['POST', '/api/v1/admin/negocios/:id/estado', admin.cambiarEstado],
  ['POST', '/api/v1/admin/negocios/:id/restablecer', restablecer.crearParaDueno],

  ['GET', '/api/v1/restablecer', restablecer.ver],
  ['POST', '/api/v1/restablecer', restablecer.cambiar],
  ['GET', '/api/v1/admin/invitaciones', invitaciones.adminListar],
  ['POST', '/api/v1/admin/invitaciones', invitaciones.adminCrear],
  ['POST', '/api/v1/admin/invitaciones/:id/revocar', invitaciones.adminRevocar],

  ['GET', '/api/v1/fotos/:id', express.verFoto],

  ['GET', '/api/v1/finanzas/resumen', finanzas.resumen],
  ['GET', '/api/v1/finanzas/por-liquidar', finanzas.porLiquidar],
  ['GET', '/api/v1/finanzas/por-cobrar', finanzas.porCobrar],
  ['GET', '/api/v1/finanzas/liquidaciones', finanzas.listarLiquidaciones],
  ['POST', '/api/v1/finanzas/liquidaciones', finanzas.liquidar],
  ['GET', '/api/v1/finanzas/liquidaciones/:id', finanzas.verLiquidacion],
  ['POST', '/api/v1/finanzas/liquidaciones/:id/anular', finanzas.anularLiquidacion],
  ['GET', '/api/v1/finanzas/adelantos', finanzas.listarAdelantos],
  ['POST', '/api/v1/finanzas/adelantos', finanzas.crearAdelanto],
  ['POST', '/api/v1/finanzas/adelantos/:id/anular', finanzas.anularAdelanto],
  ['GET', '/api/v1/finanzas/gastos', finanzas.listarGastos],
  ['POST', '/api/v1/finanzas/gastos', finanzas.crearGasto],
  ['DELETE', '/api/v1/finanzas/gastos/:id', finanzas.borrarGasto],
  ['GET', '/api/v1/mis-ganancias', finanzas.misGanancias],

  ['GET', '/api/v1/agenda', agenda.calendario],
  ['POST', '/api/v1/agenda/eventos', agenda.crearEvento],
  ['PUT', '/api/v1/agenda/eventos/:id', agenda.actualizarEvento],
  ['DELETE', '/api/v1/agenda/eventos/:id', agenda.borrarEvento],
  ['GET', '/api/v1/mapa', agenda.mapa],
  ['GET', '/api/v1/admin/agenda', agenda.adminCalendario],
  ['GET', '/api/v1/admin/mapa', agenda.adminMapa],

  ['GET', '/api/v1/p/:slug', negocio.publico],
  ['POST', '/api/v1/p/:slug/orden', express.crear],
  ['GET', '/api/v1/p/:slug/seguimiento/:token', express.seguimiento],

  // Solicitudes Express globales del directorio: el cliente pide desde mecanico247,
  // todos los técnicos reciben la notificación push y el primero que acepta gana la orden.
  ['POST', '/api/v1/publico/solicitudes', publico.crear],
  ['GET', '/api/v1/publico/seguimiento', publico.seguimiento],
  ['GET', '/api/v1/tecnicos/solicitudes', solicitudes.listar],
  ['POST', '/api/v1/tecnicos/solicitudes/:id/aceptar', solicitudes.aceptar],
  ['GET', '/api/v1/tecnicos/push/clave', solicitudes.clavePush],
  ['POST', '/api/v1/tecnicos/push/suscribir', solicitudes.suscribir],
  ['POST', '/api/v1/tecnicos/push/borrar', solicitudes.borrarPush],
];

// Rutas públicas sin sesión: se llaman desde el sitio del directorio y responden con CORS acotado.
const RUTAS_PUBLICAS = new Set(['/api/v1/publico/solicitudes', '/api/v1/publico/seguimiento']);

function coincide(patron, ruta) {
  const a = patron.split('/');
  const b = ruta.split('/');
  if (a.length !== b.length) return null;
  const params = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) {
      try {
        params.push(decodeURIComponent(b[i]));
      } catch {
        return null; // %XX mal formado: la ruta no coincide
      }
    }
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

async function api(request, env, ruta) {
  // Preflight del navegador para las rutas públicas con CORS.
  if (request.method === 'OPTIONS' && [...RUTAS_PUBLICAS].some((p) => ruta.startsWith(p))) {
    return publico.preflight(request, env);
  }
  // Las rutas públicas validan ellas mismas el origen (lista cerrada de dominios propios);
  // el resto de la API exige el mismo origen (protección CSRF de siempre).
  if (!RUTAS_PUBLICAS.has(ruta)) exigirMismoOrigen(request);
  let rutaExiste = false;
  for (const [metodo, patron, fn] of RUTAS) {
    const params = coincide(patron, ruta);
    if (!params) continue;
    rutaExiste = true;
    if (metodo === request.method) return fn(request, env, ...params);
  }
  throw new HttpError(rutaExiste ? 405 : 404, rutaExiste ? 'Método no permitido.' : 'Ruta no encontrada.');
}

// Sirve una pantalla (HTML estático de /public) con cabeceras de seguridad.
async function pantalla(request, env, carpeta) {
  const url = new URL(`/_p/${carpeta}/`, request.url);
  const r = await servirEstatico(env, new Request(url, { method: 'GET', headers: request.headers }));
  return conSeguridad(r, { html: true });
}

function redirigir(request, ruta) {
  return Response.redirect(new URL(ruta, request.url).toString(), 302);
}

function aLogin(request) {
  const u = new URL(request.url);
  return redirigir(request, `/login/?next=${encodeURIComponent(u.pathname)}`);
}

async function paginas(request, env, ruta) {
  // Formulario público de solicitud de servicio (desde el directorio mecanico247).
  if (ruta === '/solicitud' || ruta === '/solicitud/') {
    if (ruta === '/solicitud') return redirigir(request, '/solicitud/');
    return pantalla(request, env, 'solicitud');
  }

  // Seguimiento público por patente o código: /seguimiento/?patente=ABCD12
  if (ruta === '/seguimiento' || ruta === '/seguimiento/') {
    if (ruta === '/seguimiento') return redirigir(request, '/seguimiento/' + new URL(request.url).search);
    return pantalla(request, env, 'seguimiento-express');
  }

  // Seguimiento público de una Orden Express: /n/<slug>/seguimiento/<token>/
  const sg = ruta.match(/^\/n\/([a-z0-9-]{3,40})\/seguimiento\/([A-Za-z0-9_-]{20,40})\/?$/);
  if (sg) {
    if (!ruta.endsWith('/')) return redirigir(request, ruta + '/');
    return pantalla(request, env, 'seguimiento');
  }

  // Rutas de cada negocio: /n/<slug>/, /n/<slug>/tecnicos/, /n/<slug>/orden-express/
  const m = ruta.match(/^\/n\/([a-z0-9-]{3,40})(\/(?:tecnicos|orden-express)?)?\/?$/);
  if (m) {
    const slug = m[1];
    const seccion = (m[2] || '/').replace(/\//g, '');
    if (!ruta.endsWith('/')) return redirigir(request, ruta + '/');

    if (seccion === 'orden-express') return pantalla(request, env, 'express');

    const s = await leerSesion(env, request);
    if (!s || !s.negocio || s.negocio.slug !== slug) {
      // El administrador general sin una vista abierta de este negocio vuelve a su panel.
      return s && (s.usuario.rol === 'superadmin' || s.vista) ? redirigir(request, '/admin/') : aLogin(request);
    }
    if (seccion === 'tecnicos') return pantalla(request, env, 'tecnicos');
    if (s.usuario.rol === 'tecnico') return redirigir(request, `/n/${slug}/tecnicos/`);
    return pantalla(request, env, 'panel');
  }

  if (ruta === '/admin' || ruta === '/admin/') {
    const s = await leerSesion(env, request);
    if (!s || s.usuario.rol !== 'superadmin') return aLogin(request);
    if (ruta === '/admin') return redirigir(request, '/admin/');
    return pantalla(request, env, 'admin');
  }

  if (ruta === '/login' || ruta === '/login/') {
    if (ruta === '/login') return redirigir(request, '/login/');
    return pantalla(request, env, 'login');
  }
  if (ruta === '/restablecer' || ruta === '/restablecer/') {
    if (ruta === '/restablecer') return redirigir(request, '/restablecer/' + new URL(request.url).search);
    return pantalla(request, env, 'restablecer');
  }
  if (ruta === '/registro' || ruta === '/registro/') {
    if (ruta === '/registro') return redirigir(request, '/registro/' + new URL(request.url).search);
    return pantalla(request, env, 'registro');
  }

  if (ruta === '/') {
    const s = await leerSesion(env, request);
    if (!s) return redirigir(request, '/login/');
    return redirigir(request, inicioPara(s.usuario, s.negocio || {}));
  }

  // Las pantallas internas solo se sirven a través de las rutas de arriba.
  let decodificada = ruta;
  try { decodificada = decodeURIComponent(ruta); } catch { /* se sirve como 404 abajo */ }
  if (ruta.startsWith('/_p/') || decodificada.startsWith('/_p/') || decodificada.includes('/../')) {
    return new Response('No encontrado', { status: 404 });
  }

  // Archivos estáticos (CSS, JS, íconos).
  const r = await servirEstatico(env, request);
  return conSeguridad(r);
}

export default {
  async fetch(request, env, ctx) {
    guardarContexto(request, ctx);
    const ruta = new URL(request.url).pathname;
    try {
      const r = ruta.startsWith('/api/') ? await api(request, env, ruta) : await paginas(request, env, ruta);
      const cookie = cookieRenovada(request);
      if (!cookie || r.headers.has('Set-Cookie')) return r;
      const conCookie = new Response(r.body, r);
      conCookie.headers.append('Set-Cookie', cookie);
      return conCookie;
    } catch (err) {
      if (ruta.startsWith('/api/')) {
        const r = errorJson(err);
        // Errores de rutas públicas con CORS para que el directorio pueda leerlos.
        const origen = request.headers.get('Origin');
        if (RUTAS_PUBLICAS.has(ruta) && origen && publico.origenesPermitidos(env).has(origen)) {
          r.headers.set('Access-Control-Allow-Origin', origen);
          r.headers.append('Vary', 'Origin');
        }
        return r;
      }
      console.error('Error en página:', err && err.stack ? err.stack : err);
      return new Response('Ocurrió un error. Intenta de nuevo.', { status: 500 });
    }
  },

  // Cron (si algún día se agrega un trigger): vence las solicitudes sin aceptación
  // y limpia el registro anti-abuso. Hoy el vencimiento corre perezosamente al
  // consultar (ver expirarVencidas en routes/solicitudes.js).
  async scheduled(event, env) {
    const { expirarVencidas } = await import('./routes/solicitudes.js');
    const vencidas = await expirarVencidas(env);
    const { limpiarIntentos } = await import('./lib/push.js');
    await limpiarIntentos(env);
    console.log('cron: solicitudes vencidas:', vencidas);
  },
};

