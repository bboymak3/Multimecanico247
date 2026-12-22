// Panel: bandeja de órdenes, orden nueva y detalle con estados, asignación, edición e historial.
import { $, api, esc, fecha, mostrarError, datosFormulario } from './comun.js';
import { NOMBRE_ESTADO, textoAccion, etiquetaEstado, pesos, fechaProgramada, vehiculoTexto, linkWhatsApp, linkMapa, textoEvento, galeria, etiquetaOrigen, resumenCierre, htmlMensajes } from './ordenes-comun.js';
import { htmlTrabajo, conectarTrabajo } from './trabajo-comun.js';
import { mostrarVista } from './panel.js';

let tecnicos = [];
let dueno = null; // { telefono } del dueño de la patente encontrada en la orden nueva

// ---------- Bandeja ----------
async function cargarResumen() {
  const r = await api('GET', '/api/v1/ordenes/resumen');
  const c = r.conteo;
  const a = r.asignacion;
  $('#aviso-regla').textContent = a.modo === 'automatica'
    ? 'Tienes 1 técnico activo: cada orden nueva se le asigna sola.'
    : a.modo === 'manual'
      ? `Tienes ${a.tecnicos_activos} técnicos activos: las órdenes nuevas quedan sin asignar hasta que elijas a uno.`
      : 'No tienes técnicos activos: las órdenes nuevas quedan sin asignar.';
  const chips = [
    ['sin_asignar', `Sin asignar (${c.recibida})`],
    ['asignada', `Pendientes (${c.asignada})`],
    ['en_camino', `En camino (${c.en_camino})`],
    ['en_sitio', `En el lugar (${c.en_sitio})`],
    ['en_progreso', `En progreso (${c.en_progreso})`],
    ['completada', `Completadas (${c.completada})`],
  ];
  const actual = $('#f-estado').value;
  $('#chips').innerHTML = chips
    .map(([v, t]) => `<button type="button" data-estado="${v}" class="${v === actual ? 'activa' : ''}">${esc(t)}</button>`)
    .join('');
}

async function cargarLista() {
  const p = new URLSearchParams({ estado: $('#f-estado').value });
  const q = $('#f-q').value.trim();
  if (q) p.set('q', q);
  if ($('#f-tecnico').value) p.set('tecnico_id', $('#f-tecnico').value);
  const r = await api('GET', '/api/v1/ordenes?' + p);
  const tb = $('#lista-ordenes');
  if (!r.ordenes.length) {
    tb.innerHTML = '<tr><td colspan="6" class="vacio">No hay órdenes con este filtro.</td></tr>';
    return;
  }
  tb.innerHTML = r.ordenes.map((o) => `
    <tr class="clic" data-id="${o.id}">
      <td><b>#${o.numero}</b>${etiquetaOrigen(o)}</td>
      <td>${esc(vehiculoTexto(o))}</td>
      <td>${esc(o.cliente_nombre)}<div class="ayuda">${esc(o.cliente_telefono)}</div></td>
      <td>${etiquetaEstado(o.estado)}</td>
      <td>${esc(o.tecnico_nombre || '—')}</td>
      <td>${esc(fechaProgramada(o.fecha_programada))}</td>
    </tr>`).join('');
}

// Filtro por técnico: todos los técnicos del negocio, también los desactivados que tienen órdenes.
async function cargarFiltroTecnicos() {
  const sel = $('#f-tecnico');
  if (sel.dataset.listo) return;
  const r = await api('GET', '/api/v1/negocio/usuarios');
  const lista = r.usuarios.filter((u) => u.es_tecnico);
  sel.innerHTML = '<option value="">Todos los técnicos</option>' + lista.map((u) => `<option value="${u.id}">${esc(u.nombre)}${u.activo ? '' : ' (desactivado)'}</option>`).join('');
  sel.dataset.listo = '1';
}

export async function recargar() {
  await Promise.all([cargarResumen(), cargarLista(), cargarFiltroTecnicos().catch(() => {})]);
}

$('#chips').addEventListener('click', (e) => {
  const v = e.target.dataset && e.target.dataset.estado;
  if (!v) return;
  $('#f-estado').value = $('#f-estado').value === v ? 'abiertas' : v;
  recargar();
});
$('#f-estado').addEventListener('change', recargar);
$('#f-tecnico').addEventListener('change', cargarLista);
let espera = null;
$('#f-q').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(cargarLista, 300); });
$('#lista-ordenes').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) abrirOrden(Number(tr.dataset.id));
});

// ---------- Orden nueva ----------
async function cargarTecnicos() {
  const r = await api('GET', '/api/v1/negocio/usuarios');
  tecnicos = r.usuarios.filter((u) => u.activo && u.es_tecnico);
  const modo = r.asignacion.modo;
  const auto = modo === 'automatica' ? `Automático (se asigna a ${tecnicos[0] ? tecnicos[0].nombre : 'tu técnico'})` : 'Sin asignar por ahora';
  $('#o-tecnico').innerHTML = `<option value="">${esc(auto)}</option>` +
    tecnicos.map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`).join('');
}

export async function abrirFormulario(telefono = '') {
  mostrarVista('ordenes');
  const f = $('#form-orden');
  f.reset();
  $('#o-cliente-info').textContent = '';
  $('#o-patente-info').textContent = 'Escribe la patente: si ya la tienes, se completan el vehículo y su cliente.';
  $('#o-vehiculos').innerHTML = '';
  $('#msg-orden').textContent = '';
  dueno = null;
  f.classList.remove('oculto');
  $('#detalle').classList.add('oculto');
  await cargarTecnicos();
  if (telefono) {
    $('#o-telefono').value = telefono;
    await buscarCliente();
  }
  $('#o-patente').focus();
  f.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

let vehiculosCliente = [];
async function buscarCliente() {
  const tel = $('#o-telefono').value.trim();
  if (tel.replace(/\D/g, '').length < 8) return;
  if (dueno && tel.replace(/\D/g, '').slice(-8) === dueno.telefono.replace(/\D/g, '').slice(-8)) return;
  if (dueno) $('#o-patente-info').textContent = 'Este celular es de otra persona: el vehículo pasará a ese cliente.';
  const r = await api('GET', '/api/v1/clientes/buscar?telefono=' + encodeURIComponent(tel));
  if (!r.cliente) {
    $('#o-cliente-info').textContent = 'Cliente nuevo: se guardará con esta orden.';
    vehiculosCliente = [];
    $('#o-vehiculos').innerHTML = '';
    return;
  }
  const c = r.cliente;
  $('#o-nombre').value = c.nombre;
  if (!$('#o-direccion').value) $('#o-direccion').value = c.direccion || '';
  if (!$('#o-comuna').value) $('#o-comuna').value = c.comuna || '';
  if (!$('#o-email').value) $('#o-email').value = c.email || '';
  $('#o-cliente-info').textContent = `Cliente que ya tienes: ${c.nombre}.`;
  vehiculosCliente = r.vehiculos;
  $('#o-vehiculos').innerHTML = r.vehiculos
    .map((v, i) => `<button type="button" data-i="${i}">${esc([v.patente, v.marca, v.modelo].filter(Boolean).join(' · '))}</button>`)
    .join('');
}

function ponerVehiculo(v) {
  $('#o-patente').value = v.patente || '';
  $('#o-marca').value = v.marca || '';
  $('#o-modelo').value = v.modelo || '';
  $('#o-anio').value = v.anio || '';
}

$('#o-telefono').addEventListener('change', buscarCliente);
$('#o-vehiculos').addEventListener('click', (e) => {
  const i = e.target.dataset && e.target.dataset.i;
  if (i === undefined) return;
  ponerVehiculo(vehiculosCliente[Number(i)]);
  for (const b of $('#o-vehiculos').querySelectorAll('button')) b.classList.toggle('activa', b === e.target);
});
// La patente identifica al cliente: si ya existe, se completan el vehículo y su dueño.
$('#o-patente').addEventListener('change', async () => {
  const p = $('#o-patente').value.trim();
  dueno = null;
  if (p.replace(/[^a-z0-9]/gi, '').length < 4) return;
  const r = await api('GET', '/api/v1/vehiculos/buscar?patente=' + encodeURIComponent(p));
  if (!r.vehiculo) {
    $('#o-patente-info').textContent = 'Patente nueva: escribe el celular del cliente para buscarlo o crearlo.';
    return;
  }
  const v = r.vehiculo;
  ponerVehiculo(v);
  dueno = { telefono: v.cliente_telefono };
  $('#o-telefono').value = v.cliente_telefono;
  $('#o-nombre').value = v.cliente_nombre;
  if (!$('#o-direccion').value) $('#o-direccion').value = v.cliente_direccion || '';
  if (!$('#o-comuna').value) $('#o-comuna').value = v.cliente_comuna || '';
  if (!$('#o-email').value) $('#o-email').value = v.cliente_email || '';
  $('#o-patente-info').textContent = `Patente conocida: es de ${v.cliente_nombre}. La orden queda a su nombre.`;
  $('#o-cliente-info').textContent = 'Si el auto cambió de dueño, escribe el celular del nuevo dueño.';
  $('#o-vehiculos').innerHTML = '';
});
$('#btn-nueva').addEventListener('click', () => abrirFormulario());
$('#cerrar-form').addEventListener('click', () => $('#form-orden').classList.add('oculto'));

$('#form-orden').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datosFormulario(e.target);
  const boton = e.target.querySelector('button[type=submit]');
  boton.disabled = true;
  try {
    const r = await api('POST', '/api/v1/ordenes', {
      cliente: { nombre: d.nombre, telefono: d.telefono, email: d.email, direccion: d.direccion, comuna: d.comuna },
      vehiculo: d.patente ? { patente: d.patente, marca: d.marca, modelo: d.modelo, anio: d.anio } : null,
      problema: d.problema,
      direccion: d.direccion,
      comuna: d.comuna,
      fecha_programada: d.fecha_programada,
      monto_estimado: d.monto_estimado,
      tecnico_id: d.tecnico_id || null,
      notas: d.notas,
    });
    e.target.classList.add('oculto');
    $('#f-estado').value = 'abiertas';
    await recargar();
    await abrirOrden(r.orden.id, `Orden #${r.orden.numero} creada para ${r.orden.cliente_nombre}${r.orden.tecnico_nombre ? ` y asignada a ${r.orden.tecnico_nombre}` : ', sin asignar'}.`);
  } catch (err) {
    mostrarError($('#msg-orden'), err);
  } finally {
    boton.disabled = false;
  }
});

// ---------- Detalle ----------
export async function abrirOrden(id, aviso = '') {
  mostrarVista('ordenes');
  const r = await api('GET', `/api/v1/ordenes/${id}`);
  const o = r.orden;
  const mapa = linkMapa(o.direccion, o.comuna);
  const box = $('#detalle');
  box.innerHTML = `
    <div class="cabecera"><h2>Orden #${o.numero} ${etiquetaEstado(o.estado)}${etiquetaOrigen(o)}</h2><button type="button" class="chico" id="d-cerrar">Cerrar</button></div>
    <p class="exito" id="d-aviso">${esc(aviso)}</p>
    <dl class="datos">
      <dt>Cliente</dt><dd>${esc(o.cliente_nombre)} · ${esc(o.cliente_telefono)}</dd>
      <dt>Vehículo</dt><dd>${esc(vehiculoTexto(o))}</dd>
      <dt>Dirección</dt><dd>${esc([o.direccion, o.comuna].filter(Boolean).join(', ') || '—')}</dd>
      <dt>Problema</dt><dd>${esc(o.problema)}</dd>
      <dt>Programada</dt><dd>${esc(fechaProgramada(o.fecha_programada))}</dd>
      <dt>Monto estimado</dt><dd>${esc(pesos(o.monto_estimado))}</dd>
      <dt>Técnico</dt><dd>${esc(o.tecnico_nombre || 'Sin asignar')}</dd>
      ${o.notas ? `<dt>Notas</dt><dd>${esc(o.notas)}</dd>` : ''}
    </dl>
    ${r.puede_decidir_monto ? `
      <div class="aviso-monto">El técnico propone un monto final de <b>${esc(pesos(o.monto_propuesto))}</b> (estimado ${esc(pesos(o.monto_estimado))}).
        <div class="acciones"><button type="button" class="principal" data-monto="aprobar">Aprobar ${esc(pesos(o.monto_propuesto))}</button><button type="button" data-monto="rechazar">Rechazar</button></div>
      </div>` : ''}
    ${resumenCierre(o, r.items)}
    ${htmlMensajes(r.mensajes)}
    ${galeria(r.fotos)}
    <div class="acciones">
      <a href="${linkWhatsApp(o.cliente_telefono)}" target="_blank" rel="noopener">WhatsApp al cliente</a>
      <a href="tel:${esc(o.cliente_telefono)}">Llamar</a>
      ${mapa ? `<a href="${mapa}" target="_blank" rel="noopener">Ver en el mapa</a>` : ''}
    </div>
    ${r.puede_asignar ? `
      <h3>Técnico</h3>
      <div class="link-copia">
        <select id="d-tecnico">${r.tecnicos.map((t) => `<option value="${t.id}" ${t.id === o.tecnico_id ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select>
        <button type="button" id="d-asignar">${o.tecnico_id ? 'Cambiar' : 'Asignar'}</button>
        ${r.puede_quitar_tecnico ? '<button type="button" id="d-quitar">Quitar</button>' : ''}
      </div>
      ${r.tecnicos.length ? '' : '<p class="ayuda">No tienes técnicos activos. Invítalos desde Mi negocio.</p>'}` : ''}
    ${r.siguientes.length ? `
      <h3>Cambiar estado</h3>
      <div class="acciones">${r.siguientes.map((s) => `<button type="button" data-estado="${s}" class="${s === 'cancelada' ? '' : 'principal'}">${esc(textoAccion(o.estado, s))}</button>`).join('')}</div>` : ''}
    <div id="d-msg" class="error" role="alert"></div>
    ${htmlTrabajo(r)}
    ${r.puede_editar_dinero && ['completada', 'cerrada'].includes(o.estado) ? `
      <details>
        <summary>Repuestos y domicilio (para la liquidación del técnico)</summary>
        <form id="d-dinero" novalidate>
          <p class="ayuda">Del total final, los repuestos no dan comisión al técnico y el domicilio es 100 % para él.</p>
          <div class="fila">
            <div><label for="e-repuestos">Repuestos (CLP)</label><input id="e-repuestos" name="monto_repuestos" inputmode="numeric" value="${o.monto_repuestos ?? ''}"></div>
            <div><label for="e-domicilio">Domicilio (CLP)</label><input id="e-domicilio" name="monto_domicilio" inputmode="numeric" value="${o.monto_domicilio ?? ''}"></div>
          </div>
          <button class="primario" type="submit">Guardar</button>
        </form>
      </details>` : ''}
    ${o.liquidacion_id ? '<p class="ayuda">Esta orden ya se liquidó al técnico.</p>' : ''}
    ${r.puede_editar ? `
      <details>
        <summary>Editar datos de la orden</summary>
        <form id="d-editar" novalidate>
          <label for="e-problema">Problema o servicio</label><textarea id="e-problema" name="problema" rows="3" maxlength="2000">${esc(o.problema)}</textarea>
          <div class="fila">
            <div><label for="e-direccion">Dirección</label><input id="e-direccion" name="direccion" maxlength="160" value="${esc(o.direccion || '')}"></div>
            <div><label for="e-comuna">Comuna</label><input id="e-comuna" name="comuna" maxlength="60" value="${esc(o.comuna || '')}"></div>
          </div>
          <div class="fila">
            <div><label for="e-fecha">Fecha y hora programada</label><input id="e-fecha" name="fecha_programada" type="datetime-local" value="${esc(o.fecha_programada && o.fecha_programada.length > 10 ? o.fecha_programada : o.fecha_programada ? o.fecha_programada + 'T09:00' : '')}"></div>
            <div><label for="e-monto">Monto estimado (CLP)</label><input id="e-monto" name="monto_estimado" inputmode="numeric" value="${o.monto_estimado ?? ''}"></div>
          </div>
          <label for="e-notas">Notas internas</label><textarea id="e-notas" name="notas" rows="2" maxlength="2000">${esc(o.notas || '')}</textarea>
          <button class="primario" type="submit">Guardar cambios</button>
        </form>
      </details>` : ''}
    <h3>Historial</h3>
    <ul class="historial">${r.eventos.map((e) => `<li>${esc(textoEvento(e))}<span class="cuando">${esc(fecha(e.creado_en))}${e.usuario_nombre ? ' · ' + esc(e.usuario_nombre) : ''}</span></li>`).join('')}</ul>
    <form id="d-nota" class="link-copia" novalidate>
      <input name="texto" maxlength="1000" placeholder="Agregar una nota al historial" aria-label="Nota">
      <button type="submit">Agregar</button>
    </form>`;
  box.classList.remove('oculto');
  $('#form-orden').classList.add('oculto');
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const msg = $('#d-msg');
  const trasCambio = async (texto) => { await recargar(); await abrirOrden(o.id, texto); };
  $('#d-cerrar').addEventListener('click', () => { box.classList.add('oculto'); });
  conectarTrabajo(box, r, (texto) => trasCambio(texto));
  for (const b of box.querySelectorAll('button[data-monto]')) {
    b.addEventListener('click', async () => {
      try {
        await api('POST', `/api/v1/ordenes/${o.id}/monto`, { decision: b.dataset.monto });
        await trasCambio(b.dataset.monto === 'aprobar' ? 'Monto aprobado.' : 'Monto rechazado; queda el estimado.');
      } catch (err) { mostrarError(msg, err); }
    });
  }
  for (const b of box.querySelectorAll('.acciones button[data-estado]')) {
    b.addEventListener('click', async () => {
      const a = b.dataset.estado;
      let nota = null;
      if (a === 'cancelada') {
        nota = prompt('¿Por qué se cancela esta orden?');
        if (!nota) return;
      }
      if (a === 'cerrada' && !confirm(`¿Cerrar la orden #${o.numero}? Ya no se podrá editar.`)) return;
      try {
        await api('POST', `/api/v1/ordenes/${o.id}/estado`, { estado: a, nota });
        await trasCambio(`Quedó en: ${NOMBRE_ESTADO[a]}.`);
      } catch (err) { mostrarError(msg, err); }
    });
  }
  if ($('#d-asignar')) {
    $('#d-asignar').addEventListener('click', async () => {
      try {
        await api('POST', `/api/v1/ordenes/${o.id}/asignar`, { tecnico_id: Number($('#d-tecnico').value) });
        await trasCambio('Técnico asignado.');
      } catch (err) { mostrarError(msg, err); }
    });
  }
  if ($('#d-quitar')) {
    $('#d-quitar').addEventListener('click', async () => {
      try {
        await api('POST', `/api/v1/ordenes/${o.id}/asignar`, { tecnico_id: null });
        await trasCambio('Se quitó el técnico. La orden quedó sin asignar.');
      } catch (err) { mostrarError(msg, err); }
    });
  }
  if ($('#d-dinero')) {
    $('#d-dinero').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('PUT', `/api/v1/ordenes/${o.id}`, datosFormulario(e.target));
        await trasCambio('Repuestos y domicilio guardados.');
      } catch (err) { mostrarError(msg, err); }
    });
  }
  if ($('#d-editar')) {
    $('#d-editar').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r2 = await api('PUT', `/api/v1/ordenes/${o.id}`, datosFormulario(e.target));
        await trasCambio(r2.cambios.length ? 'Cambios guardados.' : 'No había cambios.');
      } catch (err) { mostrarError(msg, err); }
    });
  }
  $('#d-nota').addEventListener('submit', async (e) => {
    e.preventDefault();
    const texto = e.target.elements.texto.value.trim();
    if (!texto) return;
    try {
      await api('POST', `/api/v1/ordenes/${o.id}/notas`, { texto });
      await abrirOrden(o.id, 'Nota agregada.');
    } catch (err) { mostrarError(msg, err); }
  });
}

document.addEventListener('vista', (e) => { if (e.detail === 'ordenes') recargar(); });
document.addEventListener('abrir-orden', (e) => abrirOrden(e.detail));
document.addEventListener('nueva-orden', (e) => abrirFormulario(e.detail || ''));
recargar();
