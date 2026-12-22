// Pantalla de inicio del panel: resumen del día en tarjetas grandes.
import { $, api, esc } from './comun.js';
import { etiquetaEstado, pesos, vehiculoTexto, fechaProgramada } from './ordenes-comun.js';
import { mostrarVista } from './panel.js';

const caja = $('#inicio');

function fechaLarga(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, 12)).toLocaleDateString('es-CL', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
}

function cuadro({ titulo, valor, nota = '', clase = '', ir = '' }) {
  const etiqueta = ir ? 'button' : 'div';
  return `<${etiqueta} ${ir ? `type="button" data-ir="${esc(ir)}"` : ''} class="cuadro ${clase}">
    <span class="cuadro-titulo">${esc(titulo)}</span><b class="cuadro-valor">${esc(valor)}</b>${nota ? `<span class="cuadro-nota">${esc(nota)}</span>` : ''}
  </${etiqueta}>`;
}

function filaOrden(o) {
  const cuando = o.fecha_programada ? fechaProgramada(o.fecha_programada) : 'Sin fecha';
  return `<button type="button" class="tarjeta-orden" data-orden="${o.id}">
    <b>#${o.numero}</b> ${etiquetaEstado(o.estado)}
    <span class="linea">${esc(o.cliente_nombre)} · ${esc(vehiculoTexto(o))}</span>
    <span class="linea">${esc(cuando)}${o.comuna ? ' · ' + esc(o.comuna) : ''} · ${esc(o.tecnico_nombre || 'Sin técnico')}</span>
  </button>`;
}

export async function cargarInicio() {
  let r;
  try { r = await api('GET', '/api/v1/negocio/hoy'); }
  catch (err) { caja.innerHTML = `<p class="error">${esc(err.message)}</p>`; return; }
  // Finanzas es solo del dueño: si no corresponde, el inicio se muestra sin las cifras de plata.
  const fin = await api('GET', `/api/v1/finanzas/resumen?mes=${r.mes}`).catch(() => null);
  const c = r.cifras;
  const top = r.tecnicos_del_mes[0];

  caja.innerHTML = `
    <section class="hoy-cabecera">
      <span class="hoy-fecha">${esc(fechaLarga(r.fecha))}</span>
      <h2>Resumen del día</h2>
    </section>
    <div class="cuadros">
      ${cuadro({ titulo: 'Órdenes de hoy', valor: String(c.creadas_hoy + c.programadas_hoy), nota: `${c.creadas_hoy} recibidas · ${c.programadas_hoy} programadas`, clase: 'azul' })}
      ${cuadro({ titulo: 'Sin asignar', valor: String(c.sin_asignar), nota: c.sin_asignar ? 'Toca para asignarlas' : 'Todo asignado', clase: c.sin_asignar ? 'rojo' : 'verde', ir: 'sin_asignar' })}
      ${cuadro({ titulo: 'Asignadas', valor: String(c.asignadas), nota: `${c.completadas_hoy} completadas hoy`, ir: 'asignada' })}
      ${fin ? cuadro({ titulo: 'Por cobrar', valor: pesos(fin.por_cobrar.total), nota: `${fin.por_cobrar.ordenes} ${fin.por_cobrar.ordenes === 1 ? 'orden' : 'órdenes'}`, clase: 'naranja', ir: 'finanzas' }) : ''}
      ${fin ? cuadro({ titulo: 'Ganancia del mes', valor: pesos(fin.utilidad), nota: `${fin.ordenes_terminadas} trabajos terminados`, clase: 'verde', ir: 'finanzas' }) : ''}
      ${cuadro({ titulo: 'Técnico del mes', valor: top ? top.nombre : '—', nota: top ? `${top.trabajos} ${top.trabajos === 1 ? 'trabajo' : 'trabajos'} completados` : 'Aún no hay trabajos este mes', clase: 'morado' })}
    </div>
    <button type="button" class="primario" id="i-nueva">+ Nueva orden</button>
    <section class="tarjeta">
      <h2>Para hoy</h2>
      <p class="ayuda">Programadas para hoy, recibidas hoy y las que esperan técnico.</p>
      ${r.ordenes.length ? `<div class="lista-hoy">${r.ordenes.map(filaOrden).join('')}</div>` : '<p class="vacio">No hay órdenes para hoy.</p>'}
    </section>`;
}

caja.addEventListener('click', (e) => {
  const orden = e.target.closest('[data-orden]');
  if (orden) { document.dispatchEvent(new CustomEvent('abrir-orden', { detail: Number(orden.dataset.orden) })); return; }
  if (e.target.closest('#i-nueva')) { mostrarVista('ordenes'); $('#btn-nueva').click(); return; }
  const ir = e.target.closest('[data-ir]');
  if (!ir) return;
  if (ir.dataset.ir === 'finanzas') { mostrarVista('finanzas'); return; }
  mostrarVista('ordenes');
  const chip = document.querySelector(`#chips button[data-estado="${ir.dataset.ir}"]`);
  if (chip) chip.click();
});

document.addEventListener('vista', (e) => { if (e.detail === 'inicio') cargarInicio(); });
cargarInicio();
