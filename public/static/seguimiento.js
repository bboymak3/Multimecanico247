// Seguimiento público de una Orden Express: muestra solo el número, el estado y la fecha.
import { $, api, esc, fecha } from './comun.js';
import { NOMBRE_ESTADO, fechaProgramada } from './ordenes-comun.js';

const PASOS = [
  ['recibida', 'Recibimos tu pedido'],
  ['asignada', 'Técnico asignado'],
  ['completada', 'Trabajo terminado'],
];
// Los estados antiguos se muestran como su paso equivalente.
const PASO = { recibida: 'recibida', asignada: 'asignada', en_camino: 'asignada', en_sitio: 'asignada', en_progreso: 'asignada', completada: 'completada', cerrada: 'completada' };

(async () => {
  const [, , slug, , token] = location.pathname.split('/');
  const caja = $('#caja');
  try {
    const r = await api('GET', `/api/v1/p/${encodeURIComponent(slug)}/seguimiento/${encodeURIComponent(token)}`);
    const o = r.orden;
    $('#titulo').textContent = r.negocio.nombre;
    document.title = `Pedido N° ${o.numero} · ${r.negocio.nombre}`;
    document.documentElement.style.setProperty('--primario', r.negocio.color_primario || '#a80000');
    const estado = PASO[o.estado] || o.estado;
    const indice = PASOS.findIndex(([e]) => e === estado);
    const wa = r.negocio.whatsapp ? 'https://wa.me/' + r.negocio.whatsapp.replace(/\D/g, '') + '?text=' + encodeURIComponent(`Hola, consulto por mi pedido N° ${o.numero}.`) : null;
    caja.innerHTML = `
      <h2>Pedido N° ${o.numero}</h2>
      <dl class="datos">
        <dt>Estado</dt><dd><b>${esc(o.estado === 'cancelada' ? 'Cancelado' : o.estado === 'recibida' ? 'Recibido' : NOMBRE_ESTADO[o.estado])}</b></dd>
        ${o.patente ? `<dt>Vehículo</dt><dd>${esc(o.patente)}</dd>` : ''}
        ${o.fecha_programada ? `<dt>Fecha</dt><dd>${esc(fechaProgramada(o.fecha_programada))}</dd>` : ''}
        ${o.tecnico ? `<dt>Técnico</dt><dd>${esc(o.tecnico)}</dd>` : ''}
        <dt>Actualizado</dt><dd>${esc(fecha(o.actualizado_en))}</dd>
      </dl>
      ${o.estado === 'cancelada' ? '<p>Este pedido fue cancelado. Si es un error, escríbenos.</p>' : `
      <ol class="pasos">${PASOS.map(([, t], i) => `<li class="${i <= indice ? 'hecho' : ''} ${i === indice ? 'actual' : ''}">${esc(t)}</li>`).join('')}</ol>`}
      ${wa ? `<div class="acciones"><a class="principal" href="${wa}" target="_blank" rel="noopener">Escribir por WhatsApp</a></div>` : ''}`;
  } catch {
    caja.innerHTML = '<p>No encontramos ese pedido. Revisa el link que recibiste.</p>';
  }
})();
