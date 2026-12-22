// Mapa de órdenes con Leaflet (alojado en /static/vendor) y teselas de OpenStreetMap.
// Las órdenes con punto GPS van en su punto; las demás, en el centro de su comuna, agrupadas con un número.
// No se envía ninguna dirección a servicios externos.
import { esc } from './comun.js';
import { NOMBRE_ESTADO, fechaProgramada } from './ordenes-comun.js';
import { COMUNAS_RM, buscarComuna } from './comunas-rm.js';

const COLOR = {
  recibida: '#dc3545', asignada: '#0d6efd', en_camino: '#0d6efd', en_sitio: '#fd7e14',
  en_progreso: '#6f42c1', completada: '#28a745', cerrada: '#198754', cancelada: '#6c757d',
};
const CENTRO = [-33.4489, -70.6693];

export const opcionesComunas = () =>
  [...COMUNAS_RM].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).map((c) => `<option value="${esc(c.nombre)}">${esc(c.nombre)}</option>`).join('');

function tarjeta(o, mostrarNegocio) {
  return `<div class="mapa-ot">
    <b>OT #${o.numero}</b> <span class="etiqueta">${esc(NOMBRE_ESTADO[o.estado] || o.estado)}</span>
    ${mostrarNegocio ? `<div class="ayuda">${esc(o.negocio_nombre)}</div>` : ''}
    <div>${esc(o.cliente_nombre)}${o.patente ? ' · ' + esc(o.patente) : ''}</div>
    <div class="ayuda">${esc(fechaProgramada(o.fecha_programada || o.creado_en.slice(0, 16)))} · ${esc(o.tecnico_nombre || 'Sin técnico')}</div>
    <div class="ayuda">${esc([o.direccion, o.comuna].filter(Boolean).join(', ') || 'Sin dirección')}${o.lat ? ' · punto GPS' : ''}</div>
    <button type="button" class="chico" data-ver-ot="${o.id}">Ver OT</button></div>`;
}

// caja: elemento con el mapa y la lista. alAbrir(orden) al tocar "Ver OT".
export function crearMapa(caja, { alAbrir, mostrarNegocio = false }) {
  caja.innerHTML = `<div class="mapa"></div><p class="ayuda mapa-resumen"></p><div class="mapa-lista"></div>`;
  const L = window.L;
  const zona = caja.querySelector('.mapa');
  let mapa = null;
  let capa = null;
  let ordenesActuales = [];
  if (L) {
    mapa = L.map(zona, { zoomControl: true }).setView(CENTRO, 10);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, attribution: '&copy; colaboradores de OpenStreetMap',
    }).addTo(mapa);
    capa = L.layerGroup().addTo(mapa);
  } else {
    zona.innerHTML = '<p class="vacio">No se pudo cargar el mapa.</p>';
  }

  caja.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ver-ot]');
    if (!b) return;
    const o = ordenesActuales.find((x) => String(x.id) === b.dataset.verOt);
    if (o && alAbrir) alAbrir(o);
  });

  function mostrar(ordenes, { comuna = '' } = {}) {
    const conComuna = ordenes.map((o) => ({ o, c: buscarComuna(o.comuna, o.direccion) }));
    const visibles = comuna ? conComuna.filter((x) => x.c && x.c.nombre === comuna) : conComuna;
    ordenesActuales = visibles.map((x) => x.o);
    let exactas = 0;
    let porComuna = 0;
    let sinUbicar = 0;
    const grupos = {};
    const puntos = [];
    for (const { o, c } of visibles) {
      if (o.lat && o.lng) { exactas++; puntos.push([o.lat, o.lng]); }
      else if (c) { porComuna++; (grupos[c.nombre] = grupos[c.nombre] || { c, ordenes: [] }).ordenes.push(o); }
      else sinUbicar++;
    }
    if (capa) {
      capa.clearLayers();
      for (const { o } of visibles) {
        if (!(o.lat && o.lng)) continue;
        L.circleMarker([o.lat, o.lng], { radius: 9, color: '#fff', weight: 2, fillColor: COLOR[o.estado] || '#6c757d', fillOpacity: 0.95 })
          .bindPopup(tarjeta(o, mostrarNegocio), { maxWidth: 280 }).addTo(capa);
      }
      for (const { c, ordenes: os } of Object.values(grupos)) {
        puntos.push([c.lat, c.lng]);
        const icono = L.divIcon({ className: 'mapa-grupo', html: `<span>${os.length}</span>`, iconSize: [34, 34] });
        L.marker([c.lat, c.lng], { icon: icono, title: `${c.nombre}: ${os.length} órdenes` })
          .bindPopup(`<div class="mapa-popup"><b>${esc(c.nombre)}</b> · ${os.length} ${os.length === 1 ? 'orden' : 'órdenes'}${os.map((o) => tarjeta(o, mostrarNegocio)).join('')}</div>`, { maxWidth: 300, maxHeight: 320 })
          .addTo(capa);
      }
      if (puntos.length) mapa.fitBounds(puntos, { padding: [30, 30], maxZoom: 14 });
      else mapa.setView(CENTRO, 10);
      setTimeout(() => mapa.invalidateSize(), 50);
    }
    caja.querySelector('.mapa-resumen').textContent = visibles.length
      ? `${visibles.length} ${visibles.length === 1 ? 'orden' : 'órdenes'}: ${exactas} en su punto GPS, ${porComuna} en el centro de su comuna` +
        (sinUbicar ? `, ${sinUbicar} sin comuna reconocida (están en la lista).` : '.')
      : 'No hay órdenes con estos filtros.';
    caja.querySelector('.mapa-lista').innerHTML = visibles.map((x) => tarjeta(x.o, mostrarNegocio)).join('');
  }

  return { mostrar, ajustar: () => mapa && setTimeout(() => mapa.invalidateSize(), 50) };
}
