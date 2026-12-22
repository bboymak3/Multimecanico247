// Utilidades compartidas por el panel y la app de técnicos para mostrar órdenes.
import { esc } from './comun.js';

export const NOMBRE_ESTADO = {
  recibida: 'Sin asignar',
  asignada: 'Pendiente de visita',
  en_camino: 'En camino',
  en_sitio: 'En el lugar',
  en_progreso: 'En progreso',
  completada: 'Completada',
  cerrada: 'Cerrada',
  cancelada: 'Cancelada',
};

export const COLOR_ESTADO = {
  recibida: 'roja', asignada: 'azul', en_camino: 'azul', en_sitio: 'azul', en_progreso: 'amarilla',
  completada: 'verde', cerrada: '', cancelada: '',
};

// Texto del botón que lleva a cada estado, según desde dónde se parte.
export function textoAccion(desde, hacia) {
  if (hacia === 'asignada') return 'Volver a pendiente';
  if (hacia === 'en_progreso' && desde === 'completada') return 'Reabrir';
  return {
    en_camino: 'Voy en camino', en_sitio: 'Llegué al lugar', en_progreso: 'Empezar el trabajo',
    completada: 'Marcar completada', cerrada: 'Cerrar la orden', cancelada: 'Cancelar la orden',
  }[hacia] || NOMBRE_ESTADO[hacia];
}

export function etiquetaEstado(estado) {
  return `<span class="etiqueta ${COLOR_ESTADO[estado] || ''}">${esc(NOMBRE_ESTADO[estado] || estado)}</span>`;
}

export function pesos(n) {
  if (n === null || n === undefined || n === '') return '—';
  return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 }).format(n);
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
// La fecha programada se guarda tal como se escribió (hora local del negocio), sin zona horaria.
export function fechaProgramada(s) {
  if (!s) return '—';
  const [f, h] = s.split('T');
  const [a, m, d] = f.split('-').map(Number);
  return `${d} ${MESES[m - 1]} ${a}${h ? ' · ' + h : ''}`;
}

export function vehiculoTexto(o) {
  if (!o.patente) return '—';
  return [o.patente, o.marca, o.modelo, o.anio].filter(Boolean).join(' · ');
}

export function linkWhatsApp(telefono) {
  return 'https://wa.me/' + String(telefono || '').replace(/\D/g, '');
}

export function linkMapa(direccion, comuna) {
  const q = [direccion, comuna].filter(Boolean).join(', ');
  return q ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q) : null;
}

// Historial de la orden en texto simple.
export function textoEvento(e) {
  if (e.tipo === 'creada') return 'Orden creada';
  if (e.tipo === 'estado') return `${NOMBRE_ESTADO[e.de_estado]} → ${NOMBRE_ESTADO[e.a_estado]}${e.detalle ? ': ' + e.detalle : ''}`;
  return e.detalle || e.tipo;
}

const NOMBRE_FOTO = { frontal: 'Frente', trasera: 'Atrás', izquierda: 'Lado izq.', derecha: 'Lado der.', tablero: 'Tablero', otra: 'Otra' };

// Miniaturas de las fotos de la orden; cada una abre la foto completa.
export function galeria(fotos) {
  if (!fotos || !fotos.length) return '';
  return `<h3>Fotos del cliente (${fotos.length})</h3><div class="fotos">${fotos.map((f) => `
    <a class="miniatura" href="/api/v1/fotos/${f.id}" target="_blank" rel="noopener">
      <img src="/api/v1/fotos/${f.id}" alt="${esc(NOMBRE_FOTO[f.tipo] || f.tipo)}" loading="lazy">
      <span class="nombre-slot">${esc(NOMBRE_FOTO[f.tipo] || f.tipo)}</span>
    </a>`).join('')}</div>`;
}

export function etiquetaOrigen(o) {
  if (o.origen !== 'express') return '';
  return ` <span class="etiqueta">Orden Express${o.n_fotos ? ' · ' + o.n_fotos + ' fotos' : ''}</span>`;
}
