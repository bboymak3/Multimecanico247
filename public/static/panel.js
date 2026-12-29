import { $, api, esc, fecha, mostrarError, mostrarOk, copiar, datosFormulario, salir, NOMBRE_ROL, franjaVista } from './comun.js';

$('#salir').addEventListener('click', salir);
document.addEventListener('click', (e) => {
  const id = e.target.dataset && e.target.dataset.copia;
  if (id) copiar($('#' + id).value, e.target);
});

let yo = null;
const ETIQUETA = { pendiente: 'verde', usada: '', vencida: 'roja', revocada: 'roja' };

function textoRegla(a) {
  if (a.modo === 'automatica') return 'Tienes 1 técnico activo: las órdenes nuevas se le asignarán solas.';
  if (a.modo === 'manual') return `Tienes ${a.tecnicos_activos} técnicos activos: tú o un operador asignarán cada orden nueva desde el panel.`;
  return 'No tienes técnicos activos: las órdenes nuevas quedarán sin asignar.';
}

async function cargarNegocio() {
  const r = await api('GET', '/api/v1/negocio');
  yo = r.usuario;
  document.title = `${r.negocio.nombre} · multimecanico247`;
  $('#titulo').textContent = r.negocio.nombre;
  if (r.negocio.color_primario) document.documentElement.style.setProperty('--primario', r.negocio.color_primario);
  franjaVista(r.vista);
  $('#l-panel').value = r.links.panel;
  $('#l-tecnicos').value = r.links.tecnicos;
  $('#l-express').value = r.links.orden_express;
  $('#regla').textContent = textoRegla(r.asignacion);
  if (yo.rol !== 'dueno') document.querySelectorAll('.solo-dueno').forEach((el) => el.classList.add('oculto'));
  const f = $('#form-negocio');
  for (const k of ['nombre', 'telefono', 'whatsapp', 'rut', 'email', 'direccion', 'comuna', 'color_primario']) {
    if (f.elements[k]) f.elements[k].value = r.negocio[k] || (k === 'color_primario' ? '#a80000' : '');
  }
}

async function cargarUsuarios() {
  const r = await api('GET', '/api/v1/negocio/usuarios');
  $('#regla').textContent = textoRegla(r.asignacion);
  const tb = $('#usuarios');
  tb.innerHTML = '';
  for (const u of r.usuarios) {
    const esYo = yo && u.id === yo.id;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>${esc(u.nombre)}</b>${esYo ? ' (tú)' : ''}<div class="ayuda">${esc(u.telefono || '')} ${esc(u.email || '')}</div></td>
      <td>${esc(NOMBRE_ROL[u.rol] || u.rol)}</td>
      <td><input type="checkbox" class="tec" ${u.es_tecnico ? 'checked' : ''} ${yo.rol !== 'dueno' ? 'disabled' : ''} aria-label="Cuenta como técnico"></td>
      <td>${u.trabaja_solo ? '100 %<div class="ayuda">trabajas solo, todo es para ti</div>' : u.es_tecnico ? `<input type="number" class="comision angosto-num" min="0" max="100" step="1" value="${u.comision_porcentaje}" ${yo.rol !== 'dueno' ? 'disabled' : ''} aria-label="Comisión en porcentaje"> %` : '—'}</td>
      <td><span class="etiqueta ${u.activo ? 'verde' : 'roja'}">${u.activo ? 'Activo' : 'Desactivado'}</span></td>
      <td>${yo.rol === 'dueno' && !esYo ? `<button class="chico act" type="button">${u.activo ? 'Desactivar' : 'Activar'}</button>` : ''}</td>`;
    const cambiar = async (cambios) => {
      try { await api('PUT', `/api/v1/negocio/usuarios/${u.id}`, cambios); $('#msg-equipo').textContent = ''; cargarUsuarios(); }
      catch (err) { mostrarError($('#msg-equipo'), err); cargarUsuarios(); }
    };
    tr.querySelector('.tec').addEventListener('change', (e) => cambiar({ es_tecnico: e.target.checked }));
    const com = tr.querySelector('.comision');
    if (com) com.addEventListener('change', (e) => cambiar({ comision_porcentaje: Number(e.target.value) }));
    const b = tr.querySelector('.act');
    if (b) b.addEventListener('click', () => {
      if (u.activo && !confirm(`¿Desactivar a ${u.nombre}? Se cerrará su sesión.`)) return;
      cambiar({ activo: !u.activo });
    });
    tb.appendChild(tr);
  }
}

async function cargarInvitaciones() {
  if (!yo || yo.rol !== 'dueno') return;
  const r = await api('GET', '/api/v1/negocio/invitaciones');
  const tb = $('#invitaciones');
  tb.innerHTML = r.invitaciones.length ? '' : '<tr><td colspan="5" class="vacio">Sin invitaciones.</td></tr>';
  for (const i of r.invitaciones) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(i.usada_por_nombre || i.nota || '—')}</td><td>${esc(NOMBRE_ROL[i.rol])}</td><td>${fecha(i.expira)}</td>
      <td><span class="etiqueta ${ETIQUETA[i.estado]}">${esc(i.estado)}</span></td>
      <td>${i.estado === 'pendiente' ? '<button class="chico" type="button">Anular</button>' : ''}</td>`;
    const b = tr.querySelector('button');
    if (b) b.addEventListener('click', async () => { await api('POST', `/api/v1/negocio/invitaciones/${i.id}/revocar`, {}); cargarInvitaciones(); });
    tb.appendChild(tr);
  }
}

$('#form-invitar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datosFormulario(e.target);
  try {
    const r = await api('POST', '/api/v1/negocio/invitaciones', { rol: d.rol, nota: d.nota });
    $('#link').value = r.invitacion.link;
    $('#wa').href = 'https://wa.me/?text=' + encodeURIComponent('Te invito a unirte a nuestro equipo en multimecanico247: ' + r.invitacion.link);
    $('#nuevo-link').classList.remove('oculto');
    $('#msg-inv').textContent = '';
    cargarInvitaciones();
  } catch (err) { mostrarError($('#msg-inv'), err); }
});

$('#form-negocio').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('PUT', '/api/v1/negocio', datosFormulario(e.target));
    mostrarOk($('#msg-negocio'), 'Cambios guardados.');
    cargarNegocio();
  } catch (err) { mostrarError($('#msg-negocio'), err); }
});

(async () => {
  await cargarNegocio();
  await cargarUsuarios();
  await cargarInvitaciones();
})();

// Pestañas del panel: Inicio, Órdenes, Agenda, Mapa, Clientes, Finanzas y Mi negocio.
let vistaActual = 'inicio';
let moduloTecnico = null;
const VISTAS = ['inicio', 'ordenes', 'agenda', 'mapa', 'clientes', 'finanzas', 'trabajo', 'negocio'];

async function asegurarModuloTecnico() {
  if (moduloTecnico) return moduloTecnico;
  const { montarModuloTecnico } = await import('./tecnicos-modulo.js');
  moduloTecnico = montarModuloTecnico({ root: document, prefijo: 'tm-', standalone: false });
  await moduloTecnico.iniciar();
  return moduloTecnico;
}

export function mostrarVista(nombre) {
  if (nombre === vistaActual) return;
  vistaActual = nombre;
  for (const b of document.querySelectorAll('.pestanas button')) b.classList.toggle('activa', b.dataset.vista === nombre);
  for (const v of VISTAS) {
    const el = $('#vista-' + v);
    if (el) el.classList.toggle('oculto', v !== nombre);
  }
  if (nombre === 'trabajo') asegurarModuloTecnico().catch((err) => console.error('modulo tecnico', err));
  document.dispatchEvent(new CustomEvent('vista', { detail: nombre }));
}
for (const b of document.querySelectorAll('.pestanas button')) b.addEventListener('click', () => mostrarVista(b.dataset.vista));

// Deep-link: ?vista=trabajo&orden=123 (desde notificación / enlace directo)
(() => {
  const p = new URLSearchParams(location.search);
  const vista = p.get('vista');
  if (vista === 'trabajo') {
    vistaActual = 'trabajo';
    for (const b of document.querySelectorAll('.pestanas button')) b.classList.toggle('activa', b.dataset.vista === 'trabajo');
    for (const v of VISTAS) { const el = $('#vista-' + v); if (el) el.classList.toggle('oculto', v !== 'trabajo'); }
    asegurarModuloTecnico().catch((err) => console.error('modulo tecnico', err));
  }
})();
