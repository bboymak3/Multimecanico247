// Seguimiento público por patente o código: muestra el estado de la solicitud
// y de la orden Express que se creó al aceptarla. Se actualiza solo cada 30 segundos.
import { $, esc, fecha } from './comun.js';

const ESTADO_SOLICITUD = {
  recibida: 'Recibida',
  notificada: 'Notificada a los técnicos',
  aceptada: 'Aceptada por un técnico',
  expirada: 'Expiró sin aceptación',
  cancelada: 'Cancelada',
};
const ESTADO_ORDEN = {
  recibida: 'Sin asignar', asignada: 'Asignada', en_camino: 'Técnico en camino', en_sitio: 'Técnico en el lugar',
  en_progreso: 'En progreso', completada: 'Trabajo terminado', cerrada: 'Cerrada', cancelada: 'Cancelada',
};
// Pasos que ve el cliente: pedido recibido → técnicos notificados → técnico asignado → trabajo terminado.
const PASOS = [
  ['recibida', 'Recibimos tu solicitud'],
  ['notificada', 'Técnicos notificados'],
  ['aceptada', 'Técnico aceptó tu solicitud'],
  ['completada', 'Trabajo terminado'],
];

let ultima = null;
let temp = null;

function pasoActual(d) {
  if (d.solicitud.estado === 'expirada') return 1;
  if (d.solicitud.estado === 'cancelada') return 0;
  if (!d.orden) return d.solicitud.estado === 'notificada' ? 1 : 0;
  if (['completada', 'cerrada'].includes(d.orden.estado)) return 3;
  if (['asignada', 'en_camino', 'en_sitio', 'en_progreso'].includes(d.orden.estado)) return 2;
  return 1;
}

function pintar(d) {
  const sol = d.solicitud;
  const idx = pasoActual(d);
  $('#caja-titulo').textContent = `Solicitud ${sol.codigo}`;
  const filas = [
    ['Patente', 'patente'],
    ['Tipo de servicio', 'tipo_servicio'],
    ['Comuna', 'comuna'],
    ['Enviada', 'creado_en'],
  ]
    .filter(([k]) => true)
    .map(([k, v]) => `<dt>${k}</dt><dd>${esc(fecha(sol[v]))}</dd>`)
    .join('');
  $('#caja-contenido').innerHTML = `
    ${sol.urgencia ? '<p class="aviso-urgente">Marcada como URGENTE por el cliente</p>' : ''}
    <dl class="datos">
      <dt>Estado</dt><dd><b>${esc(ESTADO_SOLICITUD[sol.estado] || sol.estado)}</b></dd>
      <dt>Tipo de servicio</dt><dd>${esc(sol.tipo_servicio || '—')}</dd>
      <dt>Comuna</dt><dd>${esc(sol.comuna || '—')}</dd>
      <dt>Enviada</dt><dd>${esc(fecha(sol.creado_en))}</dd>
    </dl>
    ${d.orden ? `
      <h3>Tu orden de trabajo Express</h3>
      <dl class="datos">
        <dt>Orden</dt><dd><b>#${esc(String(d.orden.numero))}</b></dd>
        <dt>Estado</dt><dd><b>${esc(ESTADO_ORDEN[d.orden.estado] || d.orden.estado)}</b></dd>
        <dt>Taller</dt><dd>${esc(d.orden.negocio || '—')}</dd>
        ${d.orden.tecnico ? `<dt>Técnico</dt><dd>${esc(d.orden.tecnico)}</dd>` : ''}
        <dt>Actualizada</dt><dd>${esc(fecha(d.orden.actualizado_en || d.orden.creado_en))}</dd>
      </dl>` : sol.estado === 'expirada'
      ? '<p class="ayuda">Ningún técnico pudo aceptar esta solicitud a tiempo. Puedes enviar una nueva cuando quieras.</p>'
      : '<p class="ayuda">Cuando un técnico acepte, aquí aparecerán su nombre y el número de tu orden.</p>'}
    ${sol.estado === 'cancelada' ? '<p>Esta solicitud fue cancelada.</p>' : `
    <ol class="pasos">${PASOS.map(([, t], i) => `<li class="${i <= idx ? 'hecho' : ''} ${i === idx ? 'actual' : ''}">${esc(t)}</li>`).join('')}</ol>`}`;
  $('#caja').classList.remove('oculto');
}

async function buscar(patente, codigo, silencioso = false) {
  const q = codigo ? `codigo=${encodeURIComponent(codigo)}` : `patente=${encodeURIComponent(patente)}`;
  const r = await fetch(`/api/v1/publico/seguimiento?${q}`, { headers: { 'Accept': 'application/json' } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) {
    if (silencioso) return false;
    $('#msg-buscar').textContent = d.error || 'No encontramos solicitudes con ese dato.';
    $('#msg-buscar').className = 'error';
    return false;
  }
  ultima = d;
  pintar(d);
  return true;
}

// Refresco automático mientras la solicitud sigue abierta.
function programarRefresco() {
  clearTimeout(temp);
  temp = setTimeout(async () => {
    if (!ultima) return;
    const antes = JSON.stringify(ultima);
    const ok = await buscar(
      ultima.solicitud.codigo ? null : $('#b-patente').value.trim(),
      ultima.solicitud.codigo,
      true
    ).catch(() => false);
    if (ok && JSON.stringify(ultima) !== antes) pintar(ultima);
    if (ultima && ['expirada', 'cancelada'].includes(ultima.solicitud.estado)) return;
    programarRefresco();
  }, 30000);
}

$('#buscar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const patente = $('#b-patente').value.trim();
  const codigo = $('#b-codigo').value.trim();
  $('#msg-buscar').textContent = '';
  if (!patente && !codigo) {
    $('#msg-buscar').textContent = 'Escribe tu patente o tu código de seguimiento.';
    $('#msg-buscar').className = 'error';
    return;
  }
  const ok = await buscar(patente ? patente : null, codigo ? codigo : null).catch(() => false);
  if (ok) programarRefresco();
});

// Si llega con ?patente=… o ?codigo=… (desde el formulario o un link), busca de una vez.
(async () => {
  const p = new URLSearchParams(location.search);
  const patente = p.get('patente');
  const codigo = p.get('codigo');
  if (patente) { $('#b-patente').value = patente; }
  if (codigo) { $('#b-codigo').value = codigo; }
  if (patente || codigo) {
    const ok = await buscar(patente, codigo).catch(() => false);
    if (ok) programarRefresco();
  }
})();
