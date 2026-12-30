import { $, api, esc, fecha, mostrarError, copiar, datosFormulario, salir } from './comun.js';
import { etiquetaEstado, pesos, vehiculoTexto } from './ordenes-comun.js';

$('#salir').addEventListener('click', salir);

const ETIQUETA = { pendiente: 'verde', usada: '', vencida: 'roja', revocada: 'roja', activo: 'verde', suspendido: 'roja' };

let _negociosAdmin = [];
async function cargarNegocios() {
  const r = await api('GET', '/api/v1/admin/negocios');
  _negociosAdmin = r.negocios || [];
  const sel = document.getElementById('wa-elegir');
  if (sel) {
    sel.innerHTML = '<option value="">-- Seleccionar negocio --</option>' + _negociosAdmin.map(function(n){
      return '<option value="' + esc(n.slug) + '">' + esc(n.nombre) + ' (' + esc(n.slug) + ')</option>';
    }).join('');
  }
  const tb = $('#negocios');
  tb.innerHTML = r.negocios.length ? '' : '<tr><td colspan="5" class="vacio">Todavía no hay negocios.</td></tr>';
  for (const n of r.negocios) {
    const tr = document.createElement('tr');
    const links = [
      ['Panel', `${location.origin}/n/${n.slug}/`],
      ['App de técnicos', `${location.origin}/n/${n.slug}/tecnicos/`],
      ['Orden Express', `${location.origin}/n/${n.slug}/orden-express/`],
    ];
    tr.innerHTML = `<td><b>${esc(n.nombre)}</b>${n.comuna ? `<div class="ayuda">${esc(n.comuna)}</div>` : ''}
      <div class="links-negocio">${links.map(([t, u]) => `<div class="link-negocio"><a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>
        <button type="button" class="chico" data-copiar="${esc(u)}">Copiar</button></div>`).join('')}</div></td>
      <td>${esc(n.dueno || '—')}${n.dueno ? `<div class="ayuda">Entra con ${esc([n.dueno_telefono, n.dueno_email].filter(Boolean).join(' o '))}</div>
        <button type="button" class="chico restablecer">Link para cambiar contraseña</button><div class="link-clave"></div>` : ''}</td><td>${n.tecnicos_activos}</td>
      <td><span class="etiqueta ${ETIQUETA[n.estado]}">${esc(n.estado)}</span></td>
      <td><button class="chico estado-negocio" type="button">${n.estado === 'activo' ? 'Suspender' : 'Activar'}</button></td>`;
    for (const b of tr.querySelectorAll('[data-copiar]')) b.addEventListener('click', () => copiar(b.dataset.copiar, b));
    const bClave = tr.querySelector('button.restablecer');
    if (bClave) bClave.addEventListener('click', async () => {
      if (!confirm(`¿Crear un link para que ${n.dueno} elija una contraseña nueva? Vence en 2 horas y anula los links anteriores.`)) return;
      try {
        const r = await api('POST', `/api/v1/admin/negocios/${n.id}/restablecer`, {});
        const caja = tr.querySelector('.link-clave');
        const wa = r.dueno.telefono ? 'https://wa.me/' + r.dueno.telefono.replace(/\D/g, '') + '?text=' +
          encodeURIComponent(`Hola ${r.dueno.nombre.split(' ')[0]}, con este link eliges tu contraseña nueva de ${n.nombre} en multimecanico247. Vence en 2 horas: ${r.link}`) : null;
        caja.innerHTML = `<div class="link-copia"><input readonly aria-label="Link para cambiar la contraseña" value="${esc(r.link)}">
          <button type="button" class="chico">Copiar</button>${wa ? `<a class="etiqueta verde" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
          <div class="ayuda">Sirve una sola vez y vence ${esc(fecha(r.expira))}.</div>`;
        caja.querySelector('button').addEventListener('click', (e) => copiar(r.link, e.target));
        $('#msg-neg').textContent = '';
      } catch (err) { mostrarError($('#msg-neg'), err); }
    });
    tr.querySelector('button.estado-negocio').addEventListener('click', async () => {
      const nuevo = n.estado === 'activo' ? 'suspendido' : 'activo';
      if (nuevo === 'suspendido' && !confirm(`¿Suspender ${n.nombre}? Sus usuarios no podrán entrar hasta que lo actives.`)) return;
      try { await api('POST', `/api/v1/admin/negocios/${n.id}/estado`, { estado: nuevo }); cargarNegocios(); }
      catch (err) { mostrarError($('#msg-neg'), err); }
    });
    tb.appendChild(tr);
  }
  return r.negocios;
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

// ---------- Vista general: órdenes y clientes de todos los negocios (solo lectura) ----------
let tecnicos = [];
function llenarTecnicos() {
  const neg = $('#a-negocio').value;
  const actual = $('#a-tecnico').value;
  const lista = tecnicos.filter((t) => !neg || String(t.negocio_id) === neg);
  $('#a-tecnico').innerHTML = '<option value="">Todos los técnicos</option>' + lista.map((t) =>
    `<option value="${t.id}">${esc(t.nombre)}${neg ? '' : ` · ${esc(t.negocio_nombre)}`}${t.activo ? '' : ' (desactivado)'}</option>`).join('');
  if (lista.some((t) => String(t.id) === actual)) $('#a-tecnico').value = actual;
}

async function cargarFiltros(negocios) {
  $('#a-negocio').innerHTML = '<option value="">Todos los negocios</option>' + negocios.map((n) => `<option value="${n.id}">${esc(n.nombre)}</option>`).join('');
  tecnicos = (await api('GET', '/api/v1/admin/tecnicos')).tecnicos;
  llenarTecnicos();
}

async function cargarOrdenes() {
  const p = new URLSearchParams({ estado: $('#a-estado').value });
  if ($('#a-negocio').value) p.set('negocio_id', $('#a-negocio').value);
  if ($('#a-tecnico').value) p.set('tecnico_id', $('#a-tecnico').value);
  if ($('#a-q').value.trim()) p.set('q', $('#a-q').value.trim());
  try {
    const r = await api('GET', '/api/v1/admin/ordenes?' + p);
    $('#a-conteo').textContent = r.ordenes.length >= 300 ? 'Mostrando las 300 más recientes.' : `${r.ordenes.length} ${r.ordenes.length === 1 ? 'orden' : 'órdenes'}.`;
    $('#a-ordenes').innerHTML = r.ordenes.length ? r.ordenes.map((o) => `<tr>
      <td>${esc(o.negocio_nombre)}</td><td><b>#${o.numero}</b></td><td>${esc(vehiculoTexto(o))}</td>
      <td>${esc(o.cliente_nombre)}<div class="ayuda">${esc(o.cliente_telefono)}</div></td>
      <td>${etiquetaEstado(o.estado)}</td><td>${esc(o.tecnico_nombre || '—')}</td>
      <td>${o.monto_final !== null ? esc(pesos(o.monto_final)) + (o.estado_pago === 'pendiente' ? '<div class="ayuda">sin pagar</div>' : '') : '—'}</td>
      <td>${esc(fecha(o.creado_en))}</td></tr>`).join('')
      : '<tr><td colspan="8" class="vacio">No hay órdenes con este filtro.</td></tr>';
    $('#msg-ord').textContent = '';
  } catch (err) { mostrarError($('#msg-ord'), err); }
}

async function cargarClientes() {
  const p = new URLSearchParams();
  if ($('#a-negocio').value) p.set('negocio_id', $('#a-negocio').value);
  if ($('#a-qc').value.trim()) p.set('q', $('#a-qc').value.trim());
  const r = await api('GET', '/api/v1/admin/clientes?' + p);
  $('#a-conteo-c').textContent = r.clientes.length >= 300 ? 'Mostrando los 300 más recientes.' : `${r.clientes.length} ${r.clientes.length === 1 ? 'cliente' : 'clientes'}.`;
  $('#a-clientes').innerHTML = r.clientes.length ? r.clientes.map((c) => `<tr>
    <td>${esc(c.negocio_nombre)}</td><td><b>${esc(c.nombre || 'Sin nombre')}</b><div class="ayuda">${esc(c.telefono || '')} ${esc(c.comuna || '')}</div></td>
    <td>${esc(c.patentes || '—')}</td><td>${c.ordenes}</td></tr>`).join('')
    : '<tr><td colspan="4" class="vacio">No hay clientes con este filtro.</td></tr>';
}

let esperaO = null, esperaC = null;
$('#a-negocio').addEventListener('change', () => { llenarTecnicos(); cargarOrdenes(); cargarClientes(); });
$('#a-tecnico').addEventListener('change', cargarOrdenes);
$('#a-estado').addEventListener('change', cargarOrdenes);
$('#a-q').addEventListener('input', () => { clearTimeout(esperaO); esperaO = setTimeout(cargarOrdenes, 300); });
$('#a-qc').addEventListener('input', () => { clearTimeout(esperaC); esperaC = setTimeout(cargarClientes, 300); });

(async () => {
  const negocios = await cargarNegocios();
  await cargarFiltros(negocios);
  await Promise.all([cargarOrdenes(), cargarClientes()]);
})();
cargarInvitaciones();


document.getElementById('wa-elegir')?.addEventListener('change', function(e) {
  const n = _negociosAdmin.find(function(x){ return x.slug === e.target.value; });
  if (!n) return;
  const set2 = function(id,val){ const el=document.getElementById(id); if(el) el.value = val||''; };
  set2('wa-negocio', n.nombre || '');
  set2('wa-tecnico', (n.dueno || '').split(' ')[0] || n.dueno || '');
  set2('wa-usuario', n.dueno_telefono || n.telefono || (n.dueno_email || ''));
  // La contraseña nunca se rellena con el celular: es fácil de adivinar. El dueño la elige con su link.
  set2('wa-clave', '');
  set2('wa-slug', n.slug || '');
  set2('wa-telefono', (n.whatsapp || n.telefono || '').replace(/\D/g,''));
});

// Envío formal de credenciales por WhatsApp (genera mensaje y abre wa.me).
const formWaCred = document.getElementById('form-wa-cred');
formWaCred?.addEventListener('submit', (e) => {
  e.preventDefault();
  const v = (id) => (document.getElementById(id)?.value || '').trim();
  const negocio = v('wa-negocio');
  const tecnico = v('wa-tecnico');
  const usuario = v('wa-usuario');
  const clave = v('wa-clave');
  const slug = v('wa-slug').replace(/^\/+|\/+$/g,'');
  const tel = v('wa-telefono').replace(/\D/g,'');
  if (!negocio || !slug || !tel) { alert('Falta nombre del taller, slug o WhatsApp destino.'); return; }
  const base = 'https://app.mecanico247.com';
  const panel = base + '/n/' + encodeURIComponent(slug) + '/';
  const express = panel + 'orden-express/';
  const msg = 'Hola ' + (tecnico || '') + ' 👋\n' +
    'Este es el nuevo sistema creado para *' + negocio + '*.' + '\n\n' +
    '*Acceso al panel:* ' + panel + '\n' +
    '*Usuario:* ' + (usuario || '(tu usuario)') + '\n' +
    (clave ? '*Contraseña:* ' + clave + '\n' + 'Cámbiala apenas entres.' + '\n\n' : 'Para elegir tu contraseña te mando aparte un link de un solo uso.' + '\n\n') +
    '*Tu link de Orden Express (para clientes):* ' + express + '\n\n' +
    'Cualquier duda te ayudo.';
  window.open('https://wa.me/' + tel + '?text=' + encodeURIComponent(msg), '_blank');
});
