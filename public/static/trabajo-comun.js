// Fotos del trabajo y cierre de la orden: lo usan la app de técnicos y el panel.
import { esc, mostrarError, datosFormulario } from './comun.js';
import { comprimir } from './fotos-comun.js';

const ETAPAS = [['antes', 'Foto de antes'], ['durante', 'Foto durante'], ['despues', 'Foto de después']];

export function htmlTrabajo(r) {
  const o = r.orden;
  const despues = (r.fotos || []).filter((f) => f.etapa === 'despues').length;
  let html = '';
  if (r.puede_subir_fotos) {
    html += `<h3>Agregar fotos del trabajo</h3>
      <div class="acciones">${ETAPAS.map(([e, t]) => `
        <label class="boton-archivo">${esc(t)}<input type="file" accept="image/*" class="oculto" data-etapa="${e}"></label>`).join('')}</div>
      <p class="ayuda" data-estado-foto></p>`;
  }
  if (r.puede_cerrar_trabajo) {
    html += `<form data-cierre novalidate class="tarjeta-interna">
      <h3>Cerrar el trabajo</h3>
      ${despues || r.es_personal ? '' : '<p class="ayuda">Antes de cerrar, sube al menos una foto de después.</p>'}
      <label for="c-notas">Qué se hizo *</label><textarea id="c-notas" name="notas" rows="3" maxlength="2000" required></textarea>
      <div class="fila">
        <div><label for="c-pago">Pago *</label>
          <select id="c-pago" name="estado_pago">
            <option value="pagado">Pagado</option><option value="parcial">Pago parcial</option><option value="pendiente">Pago pendiente</option>
          </select></div>
        <div data-metodo><label for="c-metodo">Cómo pagó</label>
          <select id="c-metodo" name="metodo_pago">
            <option value="efectivo">Efectivo</option><option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option><option value="otro">Otro</option>
          </select></div>
      </div>
      <div class="fila">
        <div data-cobrado><label for="c-cobrado">Cuánto pagó (CLP)</label><input id="c-cobrado" name="monto_cobrado" inputmode="numeric"></div>
        <div><label for="c-final">Monto final del trabajo (CLP)</label><input id="c-final" name="monto_propuesto" inputmode="numeric" value="${o.monto_estimado ?? ''}"></div>
      </div>
      <p class="ayuda">${r.es_personal ? 'Si cambias el monto final, queda aprobado.' : 'Si el monto final es distinto al estimado, el dueño lo aprueba.'}</p>
      <button class="primario" type="submit">Cerrar el trabajo</button>
      <div class="error" role="alert" data-msg-cierre></div>
    </form>`;
  }
  return html;
}

// Conecta los botones de fotos y el formulario de cierre. alTerminar(aviso) recarga el detalle.
export function conectarTrabajo(box, r, alTerminar) {
  const o = r.orden;
  for (const input of box.querySelectorAll('input[data-etapa]')) {
    input.addEventListener('change', async () => {
      const archivo = input.files && input.files[0];
      if (!archivo) return;
      const aviso = box.querySelector('[data-estado-foto]');
      aviso.textContent = 'Subiendo foto…';
      aviso.className = 'ayuda';
      try {
        const blob = await comprimir(archivo);
        const datos = new FormData();
        datos.append('etapa', input.dataset.etapa);
        datos.append('foto', blob, `foto.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`);
        const res = await fetch(`/api/v1/ordenes/${o.id}/fotos`, { method: 'POST', body: datos, credentials: 'same-origin' });
        let data = {};
        try { data = await res.json(); } catch { /* sin cuerpo */ }
        if (!res.ok || data.ok === false) throw new Error(data.error || 'No se pudo subir la foto.');
        await alTerminar('Foto guardada.');
      } catch (err) {
        mostrarError(aviso, err);
      }
    });
  }
  const f = box.querySelector('form[data-cierre]');
  if (!f) return;
  const ajustarPago = () => {
    const pendiente = f.elements.estado_pago.value === 'pendiente';
    f.querySelector('[data-metodo]').classList.toggle('oculto', pendiente);
    f.querySelector('[data-cobrado]').classList.toggle('oculto', pendiente);
  };
  f.elements.estado_pago.addEventListener('change', ajustarPago);
  ajustarPago();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = datosFormulario(f);
    if (d.estado_pago === 'pendiente') { delete d.metodo_pago; delete d.monto_cobrado; }
    const boton = f.querySelector('button[type=submit]');
    boton.disabled = true;
    try {
      const res = await fetch(`/api/v1/ordenes/${o.id}/cierre`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || 'No se pudo cerrar el trabajo.');
      await alTerminar(data.propuesta_estado === 'pendiente'
        ? 'Trabajo cerrado. El monto nuevo queda pendiente de aprobación.'
        : 'Trabajo cerrado.');
    } catch (err) {
      mostrarError(f.querySelector('[data-msg-cierre]'), err);
      boton.disabled = false;
    }
  });
}
