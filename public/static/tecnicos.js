// App de técnicos: sus órdenes asignadas, el detalle y los cambios de estado.
import { $, api, esc, fecha, mostrarError, salir } from './comun.js';
import { NOMBRE_ESTADO, textoAccion, etiquetaEstado, pesos, fechaProgramada, vehiculoTexto, linkWhatsApp, linkMapa, textoEvento, galeria, etiquetaOrigen, resumenCierre, htmlMensajes } from './ordenes-comun.js';
import { htmlTrabajo, conectarTrabajo } from './trabajo-comun.js';
import { crearCalendario, TIPOS } from './agenda-comun.js';

let filtro = 'abiertas';
$('#salir').addEventListener('click', salir);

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
    <div class="cabecera"><h2>Orden #${o.numero}</h2><button type="button" class="chico" id="volver">Volver</button></div>
    <p>${etiquetaEstado(o.estado)}</p>
    <p class="exito">${esc(aviso)}</p>
    ${r.siguientes.length ? `<div class="acciones">${r.siguientes.map((s) => `<button type="button" class="principal" data-estado="${s}">${esc(textoAccion(s))}</button>`).join('')}</div>` : ''}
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
    ${resumenCierre(o, r.items)}
    ${htmlMensajes(r.mensajes)}
    ${htmlTrabajo(r)}
    ${galeria(r.fotos)}
    <div class="acciones">
      <a href="tel:${esc(o.cliente_telefono)}">Llamar al cliente</a>
      <a href="${linkWhatsApp(o.cliente_telefono)}" target="_blank" rel="noopener">WhatsApp</a>
      ${mapa ? `<a href="${mapa}" target="_blank" rel="noopener">Cómo llegar</a>` : ''}
    </div>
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
  for (const b of box.querySelectorAll('button[data-estado]')) {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api('POST', `/api/v1/ordenes/${o.id}/estado`, { estado: b.dataset.estado });
        await abrir(o.id, `Quedó en: ${NOMBRE_ESTADO[b.dataset.estado]}.`);
      } catch (err) { mostrarError($('#msg'), err); b.disabled = false; }
    });
  }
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
  $('#hola').textContent = `Hola, ${r.usuario.nombre.split(' ')[0]}`;
  await cargar();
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
