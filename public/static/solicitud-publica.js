// Formulario público de solicitud Express global: crea la solicitud y muestra el código de seguimiento.
import { $, esc, mostrarError, datosFormulario } from './comun.js';

const form = $('#form-solicitud');

// Ubicación opcional del cliente, igual que en la Orden Express.
$('#s-ubicacion').addEventListener('click', async () => {
  const msg = $('#s-ubicacion-msg');
  if (!navigator.geolocation) { msg.textContent = 'Tu navegador no puede compartir la ubicación.'; return; }
  msg.textContent = 'Pidiendo tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    (p) => {
      $('#s-lat').value = p.coords.latitude;
      $('#s-lng').value = p.coords.longitude;
      msg.textContent = 'Ubicación lista. Se envía solo si envías el pedido.';
    },
    () => { msg.textContent = 'No se pudo obtener la ubicación. Puedes seguir sin ella.'; },
    { enableHighAccuracy: true, timeout: 8000 }
  );
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = $('#enviar');
  const msg = $('#msg');
  boton.disabled = true;
  msg.textContent = '';
  try {
    const r = await fetch('/api/v1/publico/solicitudes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datosFormulario(form)),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok === false) throw new Error(d.error || 'No se pudo enviar la solicitud.');
    $('#listo-texto').innerHTML = d.notificados > 0
      ? `Avisamos a <b>${esc(String(d.notificados))}</b> técnico${d.notificados === 1 ? '' : 's'} con notificación. Tu código de seguimiento es <b>${esc(d.codigo || '')}</b>. Cuando alguien acepte, verás su nombre y el número de tu orden aquí.`
      : `Tu código de seguimiento es <b>${esc(d.codigo || '')}</b>. Los técnicos conectados ven tu solicitud en su app.`;
    $('#listo-seguimiento').href = d.seguimiento || `/seguimiento/?codigo=${encodeURIComponent(d.codigo || '')}`;
    form.classList.add('oculto');
    $('#listo').classList.remove('oculto');
    window.scrollTo(0, 0);
  } catch (err) {
    mostrarError(msg, err);
    boton.disabled = false;
  }
});


// Grúa: si el cliente indica que no da partida / batería, ofrecer contacto directo.
const tipoSel = document.getElementById('s-tipo');
const modalGrua = document.getElementById('modal-grua');
const cerrarGrua = document.getElementById('cerrar-grua');
function abrirGruaSiCorresponde() {
  const v = (tipoSel?.value || '').toLowerCase();
  if (v.includes('no da partida') || v.includes('bater')) {
    modalGrua?.classList.remove('oculto');
    modalGrua?.setAttribute('aria-hidden', 'false');
  }
}
tipoSel?.addEventListener('change', abrirGruaSiCorresponde);
cerrarGrua?.addEventListener('click', () => {
  modalGrua?.classList.add('oculto');
  modalGrua?.setAttribute('aria-hidden', 'true');
});
modalGrua?.addEventListener('click', (e) => {
  if (e.target === modalGrua) cerrarGrua?.click();
});
