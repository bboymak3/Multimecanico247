// Panel: lista de clientes, ficha con vehículos y órdenes, y edición.
import { $, api, esc, fecha, mostrarError, datosFormulario } from './comun.js';
import { etiquetaEstado, linkWhatsApp } from './ordenes-comun.js';

async function cargarLista() {
  const q = $('#c-q').value.trim();
  const r = await api('GET', '/api/v1/clientes' + (q ? '?q=' + encodeURIComponent(q) : ''));
  const tb = $('#lista-clientes');
  if (!r.clientes.length) {
    tb.innerHTML = `<tr><td colspan="4" class="vacio">${q ? 'Nadie coincide con la búsqueda.' : 'Aún no tienes clientes. Se guardan solos al crear una orden.'}</td></tr>`;
    return;
  }
  tb.innerHTML = r.clientes.map((c) => `
    <tr class="clic" data-id="${c.id}">
      <td><b>${esc(c.patentes || '—')}</b></td>
      <td>${esc(c.nombre)}${c.comuna ? `<div class="ayuda">${esc(c.comuna)}</div>` : ''}</td>
      <td>${esc(c.telefono)}</td>
      <td>${c.ordenes}</td>
    </tr>`).join('');
}

function formVehiculo(v) {
  v = v || {};
  return `
    <div class="fila">
      <div><label>Patente</label><input name="patente" maxlength="10" value="${esc(v.patente || '')}" required></div>
      <div><label>Marca</label><input name="marca" maxlength="40" value="${esc(v.marca || '')}"></div>
    </div>
    <div class="fila">
      <div><label>Modelo</label><input name="modelo" maxlength="60" value="${esc(v.modelo || '')}"></div>
      <div><label>Año</label><input name="anio" inputmode="numeric" maxlength="4" value="${esc(v.anio || '')}"></div>
    </div>
    <label>Color</label><input name="color" maxlength="30" value="${esc(v.color || '')}">`;
}

async function abrirCliente(id, aviso = '') {
  const r = await api('GET', `/api/v1/clientes/${id}`);
  const c = r.cliente;
  const box = $('#ficha');
  box.innerHTML = `
    <div class="cabecera"><h2>${esc(c.nombre)}</h2><button type="button" class="chico" id="f-cerrar">Cerrar</button></div>
    <p class="exito">${esc(aviso)}</p>
    <div class="acciones">
      <button type="button" class="principal" id="f-orden">Nueva orden para este cliente</button>
      <a href="${linkWhatsApp(c.telefono)}" target="_blank" rel="noopener">WhatsApp</a>
      <a href="tel:${esc(c.telefono)}">Llamar</a>
    </div>
    <details>
      <summary>Editar datos del cliente</summary>
      <form id="f-editar" novalidate>
        <div class="fila">
          <div><label>Nombre</label><input name="nombre" maxlength="80" value="${esc(c.nombre)}" required></div>
          <div><label>Celular</label><input name="telefono" inputmode="tel" value="${esc(c.telefono)}" required></div>
        </div>
        <div class="fila">
          <div><label>Email</label><input name="email" type="email" value="${esc(c.email || '')}"></div>
          <div><label>RUT</label><input name="rut" value="${esc(c.rut || '')}"></div>
        </div>
        <div class="fila">
          <div><label>Dirección</label><input name="direccion" maxlength="160" value="${esc(c.direccion || '')}"></div>
          <div><label>Comuna</label><input name="comuna" maxlength="60" value="${esc(c.comuna || '')}"></div>
        </div>
        <label>Notas</label><textarea name="notas" rows="2" maxlength="1000">${esc(c.notas || '')}</textarea>
        <button class="primario" type="submit">Guardar cliente</button>
      </form>
    </details>
    <div id="f-msg" class="error" role="alert"></div>

    <h3>Vehículos</h3>
    <div class="tabla-scroll"><table><tbody>
      ${r.vehiculos.length ? r.vehiculos.map((v, i) => `
        <tr><td><b>${esc(v.patente)}</b></td><td>${esc([v.marca, v.modelo, v.anio, v.color].filter(Boolean).join(' · ') || '—')}</td>
        <td><button type="button" class="chico" data-editar="${i}">Editar</button></td></tr>`).join('')
        : '<tr><td class="vacio">Sin vehículos.</td></tr>'}
    </tbody></table></div>
    <form id="f-vehiculo" class="oculto" novalidate>
      <h3 id="f-vehiculo-titulo">Vehículo</h3>
      <div id="f-vehiculo-campos"></div>
      <button class="primario" type="submit">Guardar vehículo</button>
    </form>
    <button type="button" class="chico" id="f-nuevo-vehiculo">+ Agregar vehículo</button>

    <h3>Órdenes</h3>
    <div class="tabla-scroll"><table><tbody>
      ${r.ordenes.length ? r.ordenes.map((o) => `
        <tr class="clic" data-orden="${o.id}"><td><b>#${o.numero}</b></td><td>${esc(o.problema.slice(0, 70))}</td>
        <td>${etiquetaEstado(o.estado)}</td><td class="ayuda">${esc(fecha(o.creado_en))}</td></tr>`).join('')
        : '<tr><td class="vacio">Sin órdenes todavía.</td></tr>'}
    </tbody></table></div>`;
  box.classList.remove('oculto');
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const msg = $('#f-msg');
  let vehiculoEditado = null;
  $('#f-cerrar').addEventListener('click', () => box.classList.add('oculto'));
  $('#f-orden').addEventListener('click', () => document.dispatchEvent(new CustomEvent('nueva-orden', { detail: c.telefono })));
  $('#f-editar').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('PUT', `/api/v1/clientes/${c.id}`, datosFormulario(e.target));
      await cargarLista();
      await abrirCliente(c.id, 'Cliente guardado.');
    } catch (err) { mostrarError(msg, err); }
  });
  const fv = $('#f-vehiculo');
  const abrirFormVehiculo = (v) => {
    vehiculoEditado = v || null;
    $('#f-vehiculo-titulo').textContent = v ? `Editar ${v.patente}` : 'Vehículo nuevo';
    $('#f-vehiculo-campos').innerHTML = formVehiculo(v);
    fv.classList.remove('oculto');
  };
  $('#f-nuevo-vehiculo').addEventListener('click', () => abrirFormVehiculo(null));
  for (const b of box.querySelectorAll('[data-editar]')) b.addEventListener('click', () => abrirFormVehiculo(r.vehiculos[Number(b.dataset.editar)]));
  fv.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const d = datosFormulario(e.target);
      if (vehiculoEditado) await api('PUT', `/api/v1/vehiculos/${vehiculoEditado.id}`, d);
      else await api('POST', `/api/v1/clientes/${c.id}/vehiculos`, d);
      await cargarLista();
      await abrirCliente(c.id, 'Vehículo guardado.');
    } catch (err) { mostrarError(msg, err); }
  });
  for (const tr of box.querySelectorAll('tr[data-orden]')) {
    tr.addEventListener('click', () => document.dispatchEvent(new CustomEvent('abrir-orden', { detail: Number(tr.dataset.orden) })));
  }
}

$('#lista-clientes').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) abrirCliente(Number(tr.dataset.id));
});
let espera = null;
$('#c-q').addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(cargarLista, 300); });
document.addEventListener('vista', (e) => { if (e.detail === 'clientes') cargarLista(); });
