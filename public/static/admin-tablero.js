// Tablero del administrador general: cifras de todos los negocios, actividad reciente y "Entrar como el dueño".
import { $, api, esc, fecha, mostrarError } from './comun.js';
import { pesos, textoEvento } from './ordenes-comun.js';

const caja = $('#tablero');

function cuadro(titulo, valor, nota = '', clase = '') {
  return `<div class="cuadro ${clase}"><span class="cuadro-titulo">${esc(titulo)}</span><b class="cuadro-valor">${esc(valor)}</b>${nota ? `<span class="cuadro-nota">${esc(nota)}</span>` : ''}</div>`;
}

function tarjetaNegocio(n) {
  return `<article class="negocio-tablero">
    <div class="cabecera"><div><b>${esc(n.nombre)}</b> <span class="etiqueta ${n.estado === 'activo' ? 'verde' : 'roja'}">${esc(n.estado)}</span>
      <div class="ayuda">${esc([n.dueno, n.comuna].filter(Boolean).join(' · ') || '—')}</div></div></div>
    <div class="mini-cifras">
      <span><b>${n.hoy}</b>hoy</span>
      <span><b>${n.abiertas}</b>abiertas</span>
      <span class="${n.sin_asignar ? 'alerta' : ''}"><b>${n.sin_asignar}</b>sin asignar</span>
      <span><b>${n.completadas_mes}</b>del mes</span>
    </div>
    <div class="negocio-pie"><span>Ingresos del mes <b>${esc(pesos(n.ingresos_mes))}</b></span>
      <span class="ayuda">${n.ultima_actividad ? 'Última actividad ' + esc(fecha(n.ultima_actividad)) : 'Sin actividad todavía'}</span></div>
    ${n.dueno ? `<button type="button" class="boton-entrar" data-entrar="${n.id}" data-nombre="${esc(n.nombre)}">Entrar como el dueño</button>` : ''}
  </article>`;
}

export async function cargarTablero() {
  let r;
  try { r = await api('GET', '/api/v1/admin/tablero'); }
  catch (err) { caja.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  const t = r.totales;
  caja.innerHTML = `
    <div class="cuadros">
      ${cuadro('Negocios', String(t.negocios), `${t.activos} activos`, 'azul')}
      ${cuadro('Órdenes de hoy', String(t.hoy), `${t.abiertas} abiertas en total`)}
      ${cuadro('Sin asignar', String(t.sin_asignar), t.sin_asignar ? 'Esperan técnico' : 'Todo asignado', t.sin_asignar ? 'rojo' : 'verde')}
      ${cuadro('Ingresos del mes', pesos(t.ingresos_mes), `${t.completadas_mes} trabajos completados`, 'verde')}
    </div>
    <p class="error" id="msg-tablero" role="alert"></p>
    <div class="negocios-tablero">${r.negocios.length ? r.negocios.map(tarjetaNegocio).join('') : '<p class="vacio">Todavía no hay negocios.</p>'}</div>
    <h3>Actividad reciente</h3>
    ${r.actividad.length ? `<ul class="historial">${r.actividad.map((e) => `<li><b>${esc(e.negocio_nombre)}</b> · Orden #${e.numero}: ${esc(textoEvento(e))}
      <span class="cuando">${esc(fecha(e.creado_en))}${e.usuario_nombre ? ' · ' + esc(e.usuario_nombre) : ''}</span></li>`).join('')}</ul>` : '<p class="vacio">Sin actividad todavía.</p>'}
    <h3>Entradas como dueño</h3>
    ${r.entradas.length ? `<ul class="historial">${r.entradas.map((v) => `<li>${esc(v.admin_nombre)} entró a <b>${esc(v.negocio_nombre)}</b> como ${esc(v.dueno_nombre)}
      · ${v.cambios} ${v.cambios === 1 ? 'cambio' : 'cambios'}
      <span class="cuando">${esc(fecha(v.creado_en))} · ${v.terminado_en ? 'salió ' + esc(fecha(v.terminado_en)) : 'abierta hasta ' + esc(fecha(v.expira))}</span></li>`).join('')}</ul>` : '<p class="vacio">Nadie ha entrado como dueño todavía.</p>'}`;
}

caja.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-entrar]');
  if (!b) return;
  if (!confirm(`¿Entrar a ${b.dataset.nombre} como su dueño? Verás y podrás usar su panel por 2 horas, y quedará registrado. Tu sesión de administrador sigue abierta.`)) return;
  b.disabled = true;
  try {
    const r = await api('POST', `/api/v1/admin/negocios/${b.dataset.entrar}/entrar`, {});
    location.href = r.redirect;
  } catch (err) { mostrarError($('#msg-tablero'), err); b.disabled = false; }
});

cargarTablero();
$('#t-recargar').addEventListener('click', cargarTablero);
