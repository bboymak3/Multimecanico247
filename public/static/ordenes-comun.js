// Utilidades compartidas por el panel y la app de técnicos para mostrar órdenes.
import { esc } from './comun.js';

// Solo se usan Sin asignar, Asignada, Completada y Cancelada. Los estados antiguos se muestran como su equivalente.
export const NOMBRE_ESTADO = {
  recibida: 'Sin asignar',
  asignada: 'Asignada',
  en_camino: 'Asignada',
  en_sitio: 'Asignada',
  en_progreso: 'Asignada',
  completada: 'Completada',
  cerrada: 'Completada',
  cancelada: 'Cancelada',
};

export const COLOR_ESTADO = {
  recibida: 'roja', asignada: 'azul', en_camino: 'azul', en_sitio: 'azul', en_progreso: 'azul',
  completada: 'verde', cerrada: 'verde', cancelada: '',
};

// En el historial se conservan los nombres de los estados antiguos.
const NOMBRE_HISTORIAL = { ...NOMBRE_ESTADO, en_camino: 'En camino', en_sitio: 'En el lugar', en_progreso: 'En progreso' };

// Texto del botón que lleva a cada estado. El único cambio manual que queda es cancelar.
export function textoAccion(hacia) {
  return hacia === 'cancelada' ? 'Cancelar la orden' : NOMBRE_ESTADO[hacia];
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

// Con punto GPS se abre ese punto; si no, se busca la dirección.
export function linkMapa(direccion, comuna, o = {}) {
  if (o.lat && o.lng) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.lat},${o.lng}`)}`;
  const q = [direccion, comuna].filter(Boolean).join(', ');
  return q ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q) : null;
}

// Historial de la orden en texto simple.
export function textoEvento(e) {
  if (e.tipo === 'creada') return 'Orden creada';
  if (e.tipo === 'estado') return `${NOMBRE_HISTORIAL[e.de_estado]} → ${NOMBRE_HISTORIAL[e.a_estado]}${e.detalle ? ': ' + e.detalle : ''}`;
  return e.detalle || e.tipo;
}

const NOMBRE_FOTO = { frontal: 'Frente', trasera: 'Atrás', izquierda: 'Lado izq.', derecha: 'Lado der.', tablero: 'Tablero', otra: 'Otra' };
const NOMBRE_ETAPA = { antes: 'Antes', durante: 'Durante', despues: 'Después' };
const nombreFoto = (f) => (f.etapa && f.etapa !== 'cliente' ? NOMBRE_ETAPA[f.etapa] : NOMBRE_FOTO[f.tipo] || f.tipo);

// Miniaturas de las fotos de la orden, agrupadas: las del cliente y las del trabajo. Cada una abre la foto completa.
export function galeria(fotos) {
  if (!fotos || !fotos.length) return '';
  const grupo = (titulo, lista) => !lista.length ? '' : `<h3>${esc(titulo)} (${lista.length})</h3><div class="fotos">${lista.map((f) => `
    <a class="miniatura" href="/api/v1/fotos/${f.id}" target="_blank" rel="noopener">
      <img src="/api/v1/fotos/${f.id}" alt="${esc(nombreFoto(f))}" loading="lazy">
      <span class="nombre-slot">${esc(nombreFoto(f))}</span>
    </a>`).join('')}</div>`;
  return grupo('Fotos del cliente', fotos.filter((f) => !f.etapa || f.etapa === 'cliente')) +
    grupo('Fotos del trabajo', fotos.filter((f) => f.etapa && f.etapa !== 'cliente'));
}

const NOMBRE_PAGO = { pagado: 'Pagado', parcial: 'Pago parcial', pendiente: 'Pago pendiente' };
const NOMBRE_METODO = { efectivo: 'efectivo', transferencia: 'transferencia', tarjeta: 'tarjeta', otro: 'otro medio' };

// Resumen del cierre: qué se hizo, valor base más ítems, total final y pago.
export function resumenCierre(o, items = []) {
  if (!o.cierre_notas && !o.completada_en) return '';
  const pago = o.estado_pago === 'pagado'
    ? `Pagado${o.pago_detalle || o.metodo_pago ? ' · ' + esc(o.pago_detalle || NOMBRE_METODO[o.metodo_pago] || o.metodo_pago) : ''}`
    : `${esc(NOMBRE_PAGO[o.estado_pago] || '—')}${o.pago_detalle ? ' · ' + esc(o.pago_detalle) : ''}`;
  return `<h3>Cierre</h3>
    <dl class="datos">
      <dt>Qué se hizo</dt><dd>${esc(o.cierre_notas || '—')}</dd>
      ${o.monto_base !== null && o.monto_base !== undefined ? `<dt>Valor del servicio</dt><dd>${esc(pesos(o.monto_base))}</dd>` : ''}
      ${items.map((it) => `<dt>+ ${esc(it.concepto)}</dt><dd>${esc(pesos(it.monto))}</dd>`).join('')}
      <dt>Total final</dt><dd><b>${esc(pesos(o.monto_final))}</b></dd>
      <dt>Pago</dt><dd>${pago}</dd>
      ${o.monto_repuestos ? `<dt>Repuestos</dt><dd>${esc(pesos(o.monto_repuestos))}</dd>` : ''}
      ${o.monto_domicilio ? `<dt>Domicilio</dt><dd>${esc(pesos(o.monto_domicilio))}</dd>` : ''}
    </dl>`;
}

export function etiquetaOrigen(o) {
  if (o.origen !== 'express') return '';
  // Las que vienen de la app/directorio global (solicitud aceptada) se identifican aparte.
  // Las antiguas (link propio del negocio) conservan el nombre "Orden Express" para no romper nada.
  const etiqueta = o.solicitud_codigo ? 'Orden/Servicio/app' : 'Orden Express';
  return ` <span class="etiqueta">${etiqueta}${o.n_fotos ? ' · ' + o.n_fotos + ' fotos' : ''}</span>`;
}

// Botones que abren WhatsApp con el mensaje ya escrito. Nada se envía solo.
export function htmlMensajes(lista) {
  if (!lista || !lista.length) return '';
  const grupo = (para, titulo) => {
    const m = lista.filter((x) => x.para === para);
    return m.length ? `<p class="ayuda">${titulo}</p><div class="acciones">${m.map((x) =>
      `<a class="boton-wa" href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.titulo)}</a>`).join('')}</div>` : '';
  };
  return `<section class="mensajes"><h3>Mensajes de WhatsApp</h3>
    <p class="ayuda">Abre WhatsApp con el mensaje escrito. Lo revisas y tocas Enviar.</p>
    ${grupo('cliente', 'Al cliente')}${grupo('tecnico', 'Al técnico')}</section>`;
}
