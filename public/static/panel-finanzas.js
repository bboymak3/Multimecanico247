// Panel: finanzas del negocio (solo el dueño): resumen del mes, pago a técnicos, adelantos, gastos e historial.
import { $, api, esc, fecha, mostrarError, datosFormulario } from './comun.js';
import { pesos } from './ordenes-comun.js';

const CATEGORIA = { combustible: 'Combustible', repuestos: 'Repuestos', herramientas: 'Herramientas', arriendo: 'Arriendo', sueldos: 'Sueldos', servicios: 'Servicios', publicidad: 'Publicidad', otros: 'Otros' };
const ESTADO_ADELANTO = { pendiente: ['Pendiente', 'amarilla'], descontado: ['Descontado', 'verde'], anulado: ['Anulado', ''] };
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());

function cifra(nombre, valor, clase = '') {
  return `<div class="cifra ${clase}"><span>${esc(nombre)}</span><b>${esc(valor)}</b></div>`;
}

async function cargarResumen() {
  const r = await api('GET', '/api/v1/finanzas/resumen?mes=' + encodeURIComponent($('#fz-mes').value));
  $('#fz-cifras').innerHTML = [
    cifra('Ingresos del mes', pesos(r.ingresos)),
    cifra('Cobrado', pesos(r.cobrado)),
    cifra('Por cobrar (hoy)', `${pesos(r.por_cobrar.total)} · ${r.por_cobrar.ordenes}`),
    ...(r.trabaja_solo && !r.pago_tecnicos ? [] : [cifra('Pago a técnicos', pesos(r.pago_tecnicos))]),
    cifra('Repuestos', pesos(r.repuestos)),
    cifra('Gastos', pesos(r.gastos)),
    cifra(r.trabaja_solo ? 'Tu ganancia estimada' : 'Utilidad estimada', pesos(r.utilidad), 'destacada'),
  ].join('');
  $('#fz-tecnicos').innerHTML = r.por_tecnico.length
    ? r.por_tecnico.map((t) => `<tr><td>${esc(t.nombre)}</td><td>${t.ordenes}</td><td>${esc(pesos(t.generado))}</td><td>${esc(pesos(t.a_pagar))}</td></tr>`).join('')
    : '<tr><td colspan="4" class="vacio">No hay órdenes terminadas este mes.</td></tr>';
}

async function cargarCobrar() {
  const r = await api('GET', '/api/v1/finanzas/por-cobrar');
  $('#fz-cobrar').innerHTML = r.ordenes.length
    ? r.ordenes.map((o) => `<tr><td>#${o.numero}</td><td>${esc(o.cliente_nombre)}${o.patente ? `<div class="ayuda">${esc(o.patente)}</div>` : ''}</td>
        <td>${esc(pesos(o.saldo))}</td>
        <td>${o.recordatorio ? `<a class="boton-wa" href="${esc(o.recordatorio)}" target="_blank" rel="noopener">Recordar el pago</a>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="4" class="vacio">Ningún cliente tiene pagos pendientes.</td></tr>';
}

async function cargarLiquidar() {
  const r = await api('GET', '/api/v1/finanzas/por-liquidar');
  const box = $('#fz-liquidar');
  if (!r.tecnicos.length) {
    box.innerHTML = '<p class="vacio">No hay nada pendiente de pagar.</p>';
    return;
  }
  box.innerHTML = r.tecnicos.map((t) => `
    <div class="liq" data-tecnico="${t.tecnico_id}">
      <div class="cabecera"><h3>${esc(t.nombre)} · ${esc(String(t.comision_porcentaje))} %${t.trabaja_solo ? ' (trabajas solo)' : ''}</h3></div>
      ${t.ordenes.length ? `<div class="tabla-scroll"><table>
        <thead><tr><th></th><th>N°</th><th>Cliente</th><th>Total</th><th>Repuestos</th><th>Base</th><th>Comisión</th><th>Domicilio</th></tr></thead>
        <tbody>${t.ordenes.map((o) => `<tr>
          <td><input type="checkbox" checked data-orden="${o.id}" data-pago="${o.pago}" aria-label="Incluir orden ${o.numero}"></td>
          <td>#${o.numero}</td><td>${esc(o.cliente_nombre)}${o.patente ? `<div class="ayuda">${esc(o.patente)}</div>` : ''}</td>
          <td>${esc(pesos(o.monto_final))}</td><td>${esc(pesos(o.monto_repuestos))}</td><td>${esc(pesos(o.base))}</td>
          <td>${esc(pesos(o.comision))}</td><td>${esc(pesos(o.monto_domicilio))}</td></tr>`).join('')}</tbody>
      </table></div>` : '<p class="vacio">Sin órdenes por pagar.</p>'}
      ${t.bloqueadas.length ? `<p class="ayuda">Quedan fuera hasta resolverse: ${t.bloqueadas.map((b) => `#${b.numero} (${esc(b.motivo.toLowerCase())})`).join(', ')}.</p>` : ''}
      ${t.adelantos.length ? `<p class="ayuda">Adelantos a descontar: ${t.adelantos.map((a) => `${esc(a.concepto)} ${esc(pesos(a.monto))}`).join(', ')}.</p>` : ''}
      <div class="totales"><span>Le corresponde: <b data-total>${esc(pesos(t.total_pago))}</b></span><span>Adelantos: <b>${esc(pesos(t.total_adelantos))}</b></span>
        <span class="neto">A pagar: <b data-neto>${esc(pesos(t.neto))}</b></span></div>
      ${t.ordenes.length ? `<div class="link-copia">
        <select data-metodo aria-label="Cómo le pagas"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="otro">Otro</option></select>
        <button type="button" class="primario-chico" data-pagar>Registrar pago</button>
      </div>` : ''}
      <div class="error" role="alert" data-msg></div>
    </div>`).join('');

  for (const card of box.querySelectorAll('.liq')) {
    const t = r.tecnicos.find((x) => String(x.tecnico_id) === card.dataset.tecnico);
    const recalcular = () => {
      const total = [...card.querySelectorAll('input[data-orden]:checked')].reduce((a, c) => a + Number(c.dataset.pago), 0);
      card.querySelector('[data-total]').textContent = pesos(total);
      card.querySelector('[data-neto]').textContent = pesos(Math.max(0, total - t.total_adelantos));
      return total;
    };
    for (const c of card.querySelectorAll('input[data-orden]')) c.addEventListener('change', recalcular);
    const boton = card.querySelector('[data-pagar]');
    if (!boton) continue;
    boton.addEventListener('click', async () => {
      const ids = [...card.querySelectorAll('input[data-orden]:checked')].map((c) => Number(c.dataset.orden));
      if (!ids.length) { card.querySelector('[data-msg]').textContent = 'Marca al menos una orden.'; return; }
      const total = recalcular();
      const neto = Math.max(0, total - t.total_adelantos);
      const saldo = Math.max(0, t.total_adelantos - total);
      const aviso = `¿Registrar el pago de ${pesos(neto)} a ${t.nombre} por ${ids.length} ${ids.length === 1 ? 'orden' : 'órdenes'}?` +
        (t.total_adelantos ? ` Se descuentan ${pesos(t.total_adelantos)} de adelantos.` : '') +
        (saldo ? ` Quedan ${pesos(saldo)} de adelantos para la próxima.` : '');
      if (!confirm(aviso)) return;
      boton.disabled = true;
      try {
        await api('POST', '/api/v1/finanzas/liquidaciones', { tecnico_id: t.tecnico_id, orden_ids: ids, metodo_pago: card.querySelector('[data-metodo]').value });
        await cargarTodo();
      } catch (err) {
        mostrarError(card.querySelector('[data-msg]'), err);
        boton.disabled = false;
      }
    });
  }
}

async function cargarAdelantos() {
  const [u, a] = await Promise.all([api('GET', '/api/v1/negocio/usuarios'), api('GET', '/api/v1/finanzas/adelantos')]);
  const tecnicos = u.usuarios.filter((x) => x.es_tecnico || x.rol === 'tecnico');
  $('#ad-tecnico').innerHTML = tecnicos.map((x) => `<option value="${x.id}">${esc(x.nombre)}</option>`).join('');
  if (!$('#ad-fecha').value) $('#ad-fecha').value = hoy();
  $('#fz-adelantos').innerHTML = a.adelantos.length
    ? a.adelantos.map((x) => {
      const [txt, color] = ESTADO_ADELANTO[x.estado];
      return `<tr><td>${esc(x.fecha)}</td><td>${esc(x.tecnico_nombre)}</td><td>${esc(x.concepto)}</td><td>${esc(pesos(x.monto))}</td>
        <td><span class="etiqueta ${color}">${txt}</span></td>
        <td>${x.estado === 'pendiente' ? `<button type="button" class="chico" data-anular-adelanto="${x.id}">Anular</button>` : ''}</td></tr>`;
    }).join('')
    : '<tr><td colspan="6" class="vacio">Sin adelantos.</td></tr>';
}

async function cargarGastos() {
  if (!$('#g-fecha').value) $('#g-fecha').value = hoy();
  const r = await api('GET', '/api/v1/finanzas/gastos?mes=' + encodeURIComponent($('#fz-mes').value));
  $('#fz-gastos').innerHTML = r.gastos.length
    ? r.gastos.map((g) => `<tr><td>${esc(g.fecha)}</td><td>${esc(g.concepto)}${g.notas ? `<div class="ayuda">${esc(g.notas)}</div>` : ''}</td>
        <td>${esc(CATEGORIA[g.categoria])}</td><td>${esc(pesos(g.monto))}</td><td><button type="button" class="chico" data-borrar-gasto="${g.id}">Borrar</button></td></tr>`).join('') +
      `<tr><td></td><td><b>Total</b></td><td></td><td><b>${esc(pesos(r.total))}</b></td><td></td></tr>`
    : '<tr><td colspan="5" class="vacio">Sin gastos este mes.</td></tr>';
}

async function cargarHistorial() {
  const r = await api('GET', '/api/v1/finanzas/liquidaciones');
  $('#fz-historial').innerHTML = r.liquidaciones.length
    ? r.liquidaciones.map((l) => `<tr><td>${esc(fecha(l.creado_en))}</td><td>${esc(l.tecnico_nombre)}</td><td>${l.ordenes}</td>
        <td>${esc(pesos(l.neto))}${l.total_adelantos ? `<div class="ayuda">descontó ${esc(pesos(l.total_adelantos))} de adelantos</div>` : ''}</td>
        <td><span class="etiqueta ${l.estado === 'pagada' ? 'verde' : ''}">${l.estado === 'pagada' ? 'Pagada' : 'Anulada'}</span></td>
        <td>${l.estado === 'pagada' ? `<button type="button" class="chico" data-anular-liq="${l.id}">Anular</button>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="6" class="vacio">Aún no hay pagos registrados.</td></tr>';
}

async function cargarTodo() {
  if (!$('#fz-mes').value) $('#fz-mes').value = hoy().slice(0, 7);
  await Promise.all([cargarResumen(), cargarCobrar(), cargarLiquidar(), cargarAdelantos(), cargarGastos(), cargarHistorial()]);
}

$('#fz-mes').addEventListener('change', () => Promise.all([cargarResumen(), cargarGastos()]));
$('#fz-form-adelanto').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/api/v1/finanzas/adelantos', datosFormulario(e.target));
    e.target.elements.monto.value = '';
    e.target.elements.concepto.value = '';
    $('#fz-msg-adelanto').textContent = '';
    await Promise.all([cargarAdelantos(), cargarLiquidar()]);
  } catch (err) { mostrarError($('#fz-msg-adelanto'), err); }
});
$('#fz-form-gasto').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('POST', '/api/v1/finanzas/gastos', datosFormulario(e.target));
    e.target.elements.concepto.value = '';
    e.target.elements.monto.value = '';
    $('#fz-msg-gasto').textContent = '';
    await Promise.all([cargarGastos(), cargarResumen()]);
  } catch (err) { mostrarError($('#fz-msg-gasto'), err); }
});
document.addEventListener('click', async (e) => {
  const d = e.target.dataset || {};
  try {
    if (d.anularAdelanto && confirm('¿Anular este adelanto? Ya no se descontará.')) {
      await api('POST', `/api/v1/finanzas/adelantos/${d.anularAdelanto}/anular`, {});
      await Promise.all([cargarAdelantos(), cargarLiquidar()]);
    } else if (d.borrarGasto && confirm('¿Borrar este gasto?')) {
      await api('DELETE', `/api/v1/finanzas/gastos/${d.borrarGasto}`);
      await Promise.all([cargarGastos(), cargarResumen()]);
    } else if (d.anularLiq && confirm('¿Anular este pago? Sus órdenes vuelven a quedar por pagar y los adelantos descontados vuelven a pendientes.')) {
      await api('POST', `/api/v1/finanzas/liquidaciones/${d.anularLiq}/anular`, {});
      await cargarTodo();
    }
  } catch (err) { alert(err.message); }
});
document.addEventListener('vista', (e) => { if (e.detail === 'finanzas') cargarTodo(); });
