// Administrador general: agenda y mapa de todos los negocios, solo para mirar.
// Usa los filtros de negocio, técnico y estado de la sección de órdenes.
import { $, api } from './comun.js';
import { crearCalendario, leyenda, TIPOS } from './agenda-comun.js';
import { crearMapa, opcionesComunas } from './mapa-comun.js';
import { NOMBRE_ESTADO, fechaProgramada } from './ordenes-comun.js';

function filtros(p) {
  if ($('#a-negocio').value) p.set('negocio_id', $('#a-negocio').value);
  if ($('#a-tecnico').value) p.set('tecnico_id', $('#a-tecnico').value);
  const estado = $('#a-estado').value;
  if (estado && estado !== 'todas') p.set('estado', estado);
  return p;
}

// Sin panel de la orden en el admin: se muestra un resumen.
function resumen(x) {
  const o = x.dato;
  alert(x.clase === 'orden'
    ? `${o.negocio_nombre} · OT #${o.numero}\n${NOMBRE_ESTADO[o.estado] || o.estado} · ${TIPOS[o.tipo_servicio] || 'Sin tipo'}\n${o.cliente_nombre}${o.patente ? ' · ' + o.patente : ''}\n${fechaProgramada(o.fecha_programada)} · ${o.tecnico_nombre || 'Sin técnico'}\n${[o.direccion, o.comuna].filter(Boolean).join(', ')}`
    : `${o.negocio_nombre} · ${o.titulo}\n${TIPOS[o.tipo] || o.tipo} · ${o.tecnico_nombre || 'Todo el equipo'}\n${fechaProgramada(o.inicio)}${o.fin ? ' a ' + fechaProgramada(o.fin) : ''}${o.notas ? '\n' + o.notas : ''}`);
}

$('#a-leyenda').innerHTML = leyenda();
const cal = crearCalendario($('#a-cal'), {
  cargar: (desde, hasta) => api('GET', '/api/v1/admin/agenda?' + filtros(new URLSearchParams({ desde, hasta }))),
  alAbrir: resumen,
  mostrarNegocio: true,
});
for (const id of ['#a-negocio', '#a-tecnico', '#a-estado']) $(id).addEventListener('change', () => cal.recargar());

// El mapa se crea al pedirlo, para no cargar teselas si no se usa.
let mapa = null;
let ordenesMapa = [];
$('#am-comuna').insertAdjacentHTML('beforeend', opcionesComunas());
async function cargarMapa() {
  if (!mapa) mapa = crearMapa($('#am-mapa'), { alAbrir: (o) => resumen({ clase: 'orden', dato: o }), mostrarNegocio: true });
  const p = filtros(new URLSearchParams());
  if ($('#am-desde').value) p.set('desde', $('#am-desde').value);
  if ($('#am-hasta').value) p.set('hasta', $('#am-hasta').value);
  try {
    const r = await api('GET', '/api/v1/admin/mapa?' + p);
    ordenesMapa = r.ordenes;
    if (!$('#am-desde').value) { $('#am-desde').value = r.desde; $('#am-hasta').value = r.hasta; }
  } catch (err) {
    ordenesMapa = [];
    alert(err.message);
  }
  mapa.mostrar(ordenesMapa, { comuna: $('#am-comuna').value });
}
$('#am-ver').addEventListener('click', cargarMapa);
for (const id of ['#am-desde', '#am-hasta']) $(id).addEventListener('change', () => mapa && cargarMapa());
$('#am-comuna').addEventListener('change', () => mapa && mapa.mostrar(ordenesMapa, { comuna: $('#am-comuna').value }));
for (const id of ['#a-negocio', '#a-tecnico', '#a-estado']) $(id).addEventListener('change', () => mapa && cargarMapa());
