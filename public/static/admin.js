import { $, api, esc, fecha, mostrarError, copiar, datosFormulario, salir } from './comun.js';

$('#salir').addEventListener('click', salir);

const ETIQUETA = { pendiente: 'verde', usada: '', vencida: 'roja', revocada: 'roja', activo: 'verde', suspendido: 'roja' };

async function cargarNegocios() {
  const r = await api('GET', '/api/v1/admin/negocios');
  const tb = $('#negocios');
  tb.innerHTML = r.negocios.length ? '' : '<tr><td colspan="5" class="vacio">Todavía no hay negocios.</td></tr>';
  for (const n of r.negocios) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>${esc(n.nombre)}</b><div class="ayuda">/n/${esc(n.slug)}/ · ${esc(n.comuna || '')}</div></td>
      <td>${esc(n.dueno || '—')}</td><td>${n.tecnicos_activos}</td>
      <td><span class="etiqueta ${ETIQUETA[n.estado]}">${esc(n.estado)}</span></td>
      <td><button class="chico" type="button">${n.estado === 'activo' ? 'Suspender' : 'Activar'}</button></td>`;
    tr.querySelector('button').addEventListener('click', async () => {
      const nuevo = n.estado === 'activo' ? 'suspendido' : 'activo';
      if (nuevo === 'suspendido' && !confirm(`¿Suspender ${n.nombre}? Sus usuarios no podrán entrar hasta que lo actives.`)) return;
      try { await api('POST', `/api/v1/admin/negocios/${n.id}/estado`, { estado: nuevo }); cargarNegocios(); }
      catch (err) { mostrarError($('#msg-neg'), err); }
    });
    tb.appendChild(tr);
  }
}

async function cargarInvitaciones() {
  const r = await api('GET', '/api/v1/admin/invitaciones');
  const tb = $('#invitaciones');
  tb.innerHTML = r.invitaciones.length ? '' : '<tr><td colspan="4" class="vacio">Sin invitaciones.</td></tr>';
  for (const i of r.invitaciones) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(i.nota || '—')}${i.negocio_creado ? `<div class="ayuda">Creó: ${esc(i.negocio_creado)}</div>` : ''}</td>
      <td>${fecha(i.expira)}</td><td><span class="etiqueta ${ETIQUETA[i.estado]}">${esc(i.estado)}</span></td>
      <td>${i.estado === 'pendiente' ? '<button class="chico" type="button">Anular</button>' : ''}</td>`;
    const b = tr.querySelector('button');
    if (b) b.addEventListener('click', async () => { await api('POST', `/api/v1/admin/invitaciones/${i.id}/revocar`, {}); cargarInvitaciones(); });
    tb.appendChild(tr);
  }
}

$('#form-inv').addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datosFormulario(e.target);
  try {
    const r = await api('POST', '/api/v1/admin/invitaciones', { nota: d.nota, dias: Number(d.dias) });
    $('#link').value = r.invitacion.link;
    $('#wa').href = 'https://wa.me/?text=' + encodeURIComponent('Te invito a registrar tu negocio en multimecanico247: ' + r.invitacion.link);
    $('#nuevo-link').classList.remove('oculto');
    $('#msg-inv').textContent = '';
    e.target.reset();
    cargarInvitaciones();
  } catch (err) { mostrarError($('#msg-inv'), err); }
});
$('#copiar').addEventListener('click', (e) => copiar($('#link').value, e.target));

cargarNegocios();
cargarInvitaciones();
