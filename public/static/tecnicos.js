// App de técnicos: sus órdenes asignadas, el detalle, los cambios de estado y las solicitudes Express.
import { $, api, esc, fecha, mostrarError, salir, franjaVista } from './comun.js';
import { etiquetaEstado, pesos, fechaProgramada, vehiculoTexto, linkWhatsApp, linkMapa, textoEvento, galeria, etiquetaOrigen, resumenCierre, htmlMensajes } from './ordenes-comun.js';
import { htmlTrabajo, conectarTrabajo } from './trabajo-comun.js';
import { crearCalendario, TIPOS } from './agenda-comun.js';

let filtro = 'abiertas';
$('#salir').addEventListener('click', salir);

// ── Solicitudes Express globales (del directorio mecanico247) ─

function hace(iso) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  return fecha(iso);
}

async function cargarSolicitudes() {
  const box = $('#solicitudes');
  try {
    const r = await api('GET', '/api/v1/tecnicos/solicitudes');
    actualizarBotonPush();
    if (!r.solicitudes.length) {
      box.innerHTML = '<p class="vacio">No hay solicitudes abiertas ahora mismo. Cuando un cliente pida un servicio en el directorio, aparecerá aquí y te llegará la notificación.</p>';
      return;
    }
    box.innerHTML = r.solicitudes.map((s) => `
      <div class="tarjeta-orden tarjeta-solicitud" data-id="${s.id}">
        <b>${s.urgencia ? '🚨 URGENTE · ' : ''}${esc(s.tipo_servicio || 'Servicio')}</b>
        <span class="linea">${esc(s.comuna)} · ${esc(s.patente)}${s.marca || s.modelo ? ' · ' + esc([s.marca, s.modelo].filter(Boolean).join(' ')) : ''}</span>
        ${s.problema ? `<span class="linea problema">${esc(s.problema)}</span>` : ''}
        <span class="linea cuando">${hace(s.creado_en)} · vence ${fecha(s.expira_en)}</span>
        <div class="acciones"><button type="button" class="primario aceptar" data-aceptar="${s.id}">Aceptar y crear mi orden</button></div>
      </div>`).join('');
    const destacada = new URLSearchParams(location.search).get('solicitud');
    if (destacada) {
      const el = box.querySelector(`[data-id="${CSS.escape(destacada)}"]`);
      if (el) {
        el.style.outline = '3px solid #dc2626';
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  } catch (err) {
    box.innerHTML = `<p class="vacio">No se pudieron cargar las solicitudes.</p>`;
  }
}

async function aceptarSolicitud(id, boton) {
  if (boton) boton.disabled = true;
  try {
    const r = await api('POST', `/api/v1/tecnicos/solicitudes/${id}/aceptar`, {});
    const o = r.orden;
    $('#msg-sol').className = 'exito';
    $('#msg-sol').textContent = `¡Orden #${o.numero} creada para ti! Cliente: ${o.cliente} · ${o.direccion}, ${o.comuna}. Te llamamos si escribió teléfono: ${o.telefono}.`;
    // La URL de la notificación llega como <worker>/n/<slug>/tecnicos/?orden=<id>
    if (o.app) {
      history.replaceState(null, '', o.app);
      const ordenId = new URL(o.app, location.origin).searchParams.get('orden');
      if (ordenId) setTimeout(() => abrir(Number(ordenId)), 600);
    }
    await cargarSolicitudes();
  } catch (err) {
    $('#msg-sol').className = 'error';
    $('#msg-sol').textContent = err.message;
    if (String(err.message).includes('tomó') || String(err.message).includes('disponible')) await cargarSolicitudes();
    else if (boton) boton.disabled = false;
  }
}

$('#solicitudes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aceptar]');
  if (b) aceptarSolicitud(Number(b.dataset.aceptar), b);
});

// ── Notificaciones push en este teléfono (Android/iOS/escritorio) ─

function b64urlAUint8(b64) {
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function actualizarBotonPush() {
  const btn = $('#push-btn');
  const msg = $('#push-msg');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    btn.textContent = 'Avisos no disponibles';
    btn.disabled = true;
    return;
  }
  if (Notification.permission === 'denied') {
    btn.textContent = 'Avisos bloqueados';
    btn.disabled = true;
    msg.classList.remove('oculto');
    msg.textContent = 'Activa las notificaciones de multimecanico247 en los ajustes del navegador.';
    return;
  }
  if (Notification.permission !== 'granted') return; // el botón queda en "Activar avisos"
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      btn.textContent = 'Avisos activos ✓';
      btn.disabled = true;
      msg.classList.remove('oculto');
      msg.textContent = 'Recibirás las solicitudes nuevas en este teléfono.';
    }
  } catch { /* sin service worker todavía */ }
}

async function activarPush() {
  const btn = $('#push-btn');
  const msg = $('#push-msg');
  btn.disabled = true;
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Este navegador no soporta notificaciones push.');
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') throw new Error('No diste permiso para las notificaciones. Sin problema: las solicitudes igual aparecen en la lista.');
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const c = await api('GET', '/api/v1/tecnicos/push/clave');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlAUint8(c.vapid) });
    }
    await api('POST', '/api/v1/tecnicos/push/suscribir', { subscription: sub.toJSON() });
    btn.textContent = 'Avisos activos ✓';
    msg.classList.remove('oculto');
    msg.textContent = 'Listo: recibirás las solicitudes nuevas en este teléfono, aunque la app esté cerrada.';
  } catch (err) {
    btn.disabled = false;
    btn.textContent = 'Activar avisos';
    msg.classList.remove('oculto');
    msg.textContent = err.message;
  }
}

$('#push-btn').addEventListener('click', activarPush);

// El service worker avisa cuando se acepta una solicitud desde la notificación.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.tipo === 'solicitud-aceptada') { cargarSolicitudes(); cargar(); }
    if (e.data && e.data.tipo === 'abrir-solicitud') cargarSolicitudes();
  });
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

async function cargarGanancias() {
  const r = await api('GET', '/api/v1/mis-ganancias');
  const p = r.por_cobrar;
  $('#g-cifras').innerHTML = [
    ['Por cobrar', pesos(p.total)], ['Adelantos', pesos(p.adelantos)], ['Neto a recibir', pesos(p.neto)],
  ].map(([n, v]) => `<div class="cifra"><span>${esc(n)}</span><b>${esc(v)}</b></div>`).join('');
  $('#g-nota').textContent = (r.trabaja_solo ? 'Trabajas solo, así que todo es para ti (100 %). ' : `Tu comisión es ${r.comision_porcentaje} % de la mano de obra, más el domicilio. `) + `${p.ordenes} ${p.ordenes === 1 ? 'orden terminada' : 'órdenes terminadas'} por pagar` +
    (p.sin_monto ? `, y ${p.sin_monto} sin monto final.` : '.');
  $('#g-pagos').innerHTML = r.liquidaciones.length
    ? r.liquidaciones.map((l) => `<tr><td>${esc(fecha(l.creado_en))}</td><td>${l.ordenes} órdenes</td><td><b>${esc(pesos(l.neto))}</b>${l.total_adelantos ? `<div class="ayuda">menos ${esc(pesos(l.total_adelantos))} de adelantos</div>` : ''}</td></tr>`).join('')
    : '<tr><td class="vacio">Aún no tienes pagos registrados.</td></tr>';
}

async function cargar() {
  cargarGanancias().catch(() => { $('#ganancias').classList.add('oculto'); });
  const r = await api('GET', `/api/v1/ordenes?mias=1&estado=${filtro}`);
  const box = $('#ordenes');
  if (!r.ordenes.length) {
    box.innerHTML = `<p class="vacio">${filtro === 'abiertas' ? 'No tienes órdenes pendientes.' : 'Aún no tienes órdenes.'}</p>`;
    return;
  }
  box.innerHTML = r.ordenes.map((o) => `
    <button type="button" class="tarjeta-orden" data-id="${o.id}">
      <b>#${o.numero}</b> ${etiquetaEstado(o.estado)}${etiquetaOrigen(o)}
      <span class="linea">${esc(o.cliente_nombre)} · ${esc(vehiculoTexto(o))}</span>
      <span class="linea">${esc([o.direccion, o.comuna].filter(Boolean).join(', ') || 'Sin dirección')}</span>
      <span class="linea">${esc(fechaProgramada(o.fecha_programada))}</span>
    </button>`).join('');
}

async function abrir(id, aviso = '') {
  const r = await api('GET', `/api/v1/ordenes/${id}`);
  const o = r.orden;
  const mapa = linkMapa(o.direccion, o.comuna, o);
  const box = $('#detalle');
  box.innerHTML = `
    <div class="cabecera"><h2>Orden #${o.numero}</h2><button type="button" class="chico" id="volver">‹ Mis órdenes</button></div>
    <p>${etiquetaEstado(o.estado)}</p>
    <p class="exito">${esc(aviso)}</p>
    <div id="msg" class="error" role="alert"></div>
    <dl class="datos">
      <dt>Cliente</dt><dd>${esc(o.cliente_nombre)}</dd>
      <dt>Vehículo</dt><dd>${esc(vehiculoTexto(o))}</dd>
      <dt>Dirección</dt><dd>${esc([o.direccion, o.comuna].filter(Boolean).join(', ') || '—')}</dd>
      <dt>Problema</dt><dd>${esc(o.problema)}</dd>
      <dt>Programada</dt><dd>${esc(fechaProgramada(o.fecha_programada))}</dd>
      <dt>Tipo de servicio</dt><dd>${esc(TIPOS[o.tipo_servicio] || 'Sin tipo')}</dd>
      <dt>Monto estimado</dt><dd>${esc(pesos(o.monto_estimado))}</dd>
      ${o.notas ? `<dt>Notas</dt><dd>${esc(o.notas)}</dd>` : ''}
    </dl>
    <div class="acciones contacto">
      <a href="tel:${esc(o.cliente_telefono)}">Llamar al cliente</a>
      <a href="${linkWhatsApp(o.cliente_telefono)}" target="_blank" rel="noopener">WhatsApp</a>
      ${mapa ? `<a href="${mapa}" target="_blank" rel="noopener">Cómo llegar</a>` : ''}
    </div>
    ${resumenCierre(o, r.items)}
    ${htmlMensajes(r.mensajes)}
    ${htmlTrabajo(r)}
    ${galeria(r.fotos)}
    <h3>Historial</h3>
    <ul class="historial">${r.eventos.map((e) => `<li>${esc(textoEvento(e))}<span class="cuando">${esc(fecha(e.creado_en))}${e.usuario_nombre ? ' · ' + esc(e.usuario_nombre) : ''}</span></li>`).join('')}</ul>
    <form id="nota" class="link-copia" novalidate>
      <input name="texto" maxlength="1000" placeholder="Agregar una nota" aria-label="Nota">
      <button type="submit">Agregar</button>
    </form>`;
  $('#lista').classList.add('oculto');
  box.classList.remove('oculto');
  window.scrollTo(0, 0);

  $('#volver').addEventListener('click', async () => {
    box.classList.add('oculto');
    $('#lista').classList.remove('oculto');
    await cargar();
  });
  conectarTrabajo(box, r, (aviso) => abrir(o.id, aviso));
  $('#nota').addEventListener('submit', async (e) => {
    e.preventDefault();
    const texto = e.target.elements.texto.value.trim();
    if (!texto) return;
    try {
      await api('POST', `/api/v1/ordenes/${o.id}/notas`, { texto });
      await abrir(o.id, 'Nota agregada.');
    } catch (err) { mostrarError($('#msg'), err); }
  });
}

$('#ordenes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-id]');
  if (b) abrir(Number(b.dataset.id));
});
for (const b of document.querySelectorAll('[data-filtro]')) {
  b.addEventListener('click', () => {
    filtro = b.dataset.filtro;
    for (const x of document.querySelectorAll('[data-filtro]')) x.classList.toggle('activa', x === b);
    cargar();
  });
}
$('#recargar').addEventListener('click', cargar);

(async () => {
  const r = await api('GET', '/api/v1/auth/yo');
  $('#titulo').textContent = r.negocio ? r.negocio.nombre : 'App de técnicos';
  franjaVista(r.vista);
  $('#hola').textContent = `Hola, ${r.usuario.nombre.split(' ')[0]}`;
  await cargar();
  cargarSolicitudes();
  // Si se llegó con ?orden=<id> (desde una notificación aceptada), abre esa orden directo.
  const pedirOrden = new URLSearchParams(location.search).get('orden');
  if (pedirOrden) abrir(Number(pedirOrden));
  crearCalendario($('#t-cal'), {
    vista: 'lista',
    cargar: (desde, hasta) => api('GET', `/api/v1/agenda?desde=${desde}&hasta=${hasta}`),
    alAbrir: (x) => {
      if (x.clase === 'orden') return abrir(x.id);
      const e = x.dato;
      alert(`${e.titulo}\n${TIPOS[e.tipo] || e.tipo} · ${fechaProgramada(e.inicio)}${e.fin ? ' a ' + fechaProgramada(e.fin) : ''}${e.notas ? '\n' + e.notas : ''}`);
    },
  });
})();
