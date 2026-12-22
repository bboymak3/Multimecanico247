// Panel: agenda (calendario de órdenes y eventos) y mapa de órdenes del negocio.
import { $, api, esc, datosFormulario, mostrarError } from './comun.js';
import { crearCalendario, leyenda, hoyChile } from './agenda-comun.js';
import { crearMapa, opcionesComunas } from './mapa-comun.js';
import { abrirOrden } from './panel-ordenes.js';
import { mostrarVista } from './panel.js';

let tecnicos = [];
let calendario = null;
let mapa = null;
let eventoEditado = null;

async function cargarTecnicos() {
  if (tecnicos.length) return;
  const r = await api('GET', '/api/v1/negocio/usuarios');
  tecnicos = r.usuarios.filter((u) => u.es_tecnico);
  const opciones = tecnicos.map((t) => `<option value="${t.id}">${esc(t.nombre)}${t.activo ? '' : ' (desactivado)'}</option>`).join('');
  for (const id of ['#ag-tecnico', '#mp-tecnico']) $(id).insertAdjacentHTML('beforeend', opciones);
  $('#ev-tecnico').insertAdjacentHTML('beforeend', tecnicos.filter((t) => t.activo).map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`).join(''));
}

// ---------- Agenda ----------
const verOrden = async (id) => { mostrarVista('ordenes'); await abrirOrden(id); };

function abrirEvento(e = null, fecha = '') {
  eventoEditado = e;
  const f = $('#form-evento');
  f.reset();
  $('#ev-msg').textContent = '';
  $('#ev-titulo-form').textContent = e ? 'Editar evento' : 'Nuevo evento';
  $('#ev-borrar').classList.toggle('oculto', !e);
  if (e) {
    f.elements.titulo.value = e.titulo;
    f.elements.tipo.value = e.tipo;
    f.elements.tecnico_id.value = e.tecnico_id || '';
    f.elements.inicio.value = e.inicio.length > 10 ? e.inicio : e.inicio + 'T09:00';
    f.elements.fin.value = e.fin ? (e.fin.length > 10 ? e.fin : e.fin + 'T18:00') : '';
    f.elements.notas.value = e.notas || '';
  } else {
    f.elements.inicio.value = `${fecha || hoyChile()}T09:00`;
  }
  f.classList.remove('oculto');
  f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  f.elements.titulo.focus();
}

// Mover a otro día conserva la hora y, en los eventos, su duración.
async function mover(x, dia) {
  if (x.clase === 'orden') {
    const f = x.dato.fecha_programada;
    await api('PUT', `/api/v1/ordenes/${x.id}`, { fecha_programada: dia + f.slice(10) });
    return;
  }
  const e = x.dato;
  const dias = Math.round((Date.parse(dia) - Date.parse(x.fecha)) / 86400000);
  const correr = (s) => {
    if (!s) return s;
    const d = new Date(Date.parse(s.slice(0, 10)) + dias * 86400000).toISOString().slice(0, 10);
    return d + s.slice(10);
  };
  await api('PUT', `/api/v1/agenda/eventos/${e.id}`, { ...e, inicio: correr(e.inicio), fin: correr(e.fin) });
}

function iniciarAgenda() {
  $('#ag-leyenda').innerHTML = leyenda();
  calendario = crearCalendario($('#ag-cal'), {
    cargar: (desde, hasta) => {
      const p = new URLSearchParams({ desde, hasta });
      for (const [k, id] of [['tecnico_id', '#ag-tecnico'], ['tipo', '#ag-tipo'], ['estado', '#ag-estado']]) if ($(id).value) p.set(k, $(id).value);
      return api('GET', '/api/v1/agenda?' + p);
    },
    alAbrir: (x) => (x.clase === 'orden' ? verOrden(x.id) : abrirEvento(x.dato)),
    alMover: mover,
  });
  for (const id of ['#ag-tecnico', '#ag-tipo', '#ag-estado']) $(id).addEventListener('change', () => calendario.recargar());
}

$('#ag-nuevo').addEventListener('click', () => abrirEvento());
$('#ev-cerrar').addEventListener('click', () => $('#form-evento').classList.add('oculto'));
$('#form-evento').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datosFormulario(e.target);
  const cuerpo = { titulo: d.titulo, tipo: d.tipo, tecnico_id: d.tecnico_id || null, inicio: d.inicio, fin: d.fin || null, notas: d.notas || null };
  try {
    if (eventoEditado) await api('PUT', `/api/v1/agenda/eventos/${eventoEditado.id}`, cuerpo);
    else await api('POST', '/api/v1/agenda/eventos', cuerpo);
    e.target.classList.add('oculto');
    await calendario.irA(d.inicio.slice(0, 10));
  } catch (err) { mostrarError($('#ev-msg'), err); }
});
$('#ev-borrar').addEventListener('click', async () => {
  if (!eventoEditado || !confirm(`¿Borrar el evento "${eventoEditado.titulo}"?`)) return;
  try {
    await api('DELETE', `/api/v1/agenda/eventos/${eventoEditado.id}`);
    $('#form-evento').classList.add('oculto');
    await calendario.recargar();
  } catch (err) { mostrarError($('#ev-msg'), err); }
});

// ---------- Mapa ----------
let ordenesMapa = [];
async function cargarMapa() {
  const p = new URLSearchParams();
  for (const [k, id] of [['desde', '#mp-desde'], ['hasta', '#mp-hasta'], ['estado', '#mp-estado'], ['tecnico_id', '#mp-tecnico']]) if ($(id).value) p.set(k, $(id).value);
  try {
    const r = await api('GET', '/api/v1/mapa?' + p);
    ordenesMapa = r.ordenes;
    if (!$('#mp-desde').value) { $('#mp-desde').value = r.desde; $('#mp-hasta').value = r.hasta; }
  } catch (err) {
    ordenesMapa = [];
    alert(err.message);
  }
  mapa.mostrar(ordenesMapa, { comuna: $('#mp-comuna').value });
}

function iniciarMapa() {
  $('#mp-comuna').insertAdjacentHTML('beforeend', opcionesComunas());
  mapa = crearMapa($('#mp-mapa'), { alAbrir: (o) => verOrden(o.id) });
  for (const id of ['#mp-estado', '#mp-desde', '#mp-hasta', '#mp-tecnico']) $(id).addEventListener('change', cargarMapa);
  $('#mp-comuna').addEventListener('change', () => mapa.mostrar(ordenesMapa, { comuna: $('#mp-comuna').value }));
  cargarMapa();
}

document.addEventListener('vista', async (e) => {
  if (e.detail !== 'agenda' && e.detail !== 'mapa') return;
  await cargarTecnicos().catch(() => {});
  if (e.detail === 'agenda') { if (!calendario) iniciarAgenda(); else calendario.recargar(); }
  if (e.detail === 'mapa') { if (!mapa) iniciarMapa(); else { mapa.ajustar(); cargarMapa(); } }
});
