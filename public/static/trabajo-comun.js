// Fotos del trabajo y cierre de la orden (como en globalprov2): lo usan la app de técnicos y el panel.
import { esc, mostrarError } from './comun.js';
import { comprimir } from './fotos-comun.js';
import { pesos } from './ordenes-comun.js';

// Ubicación del celular al cerrar la orden, para el mapa. Si no hay permiso o tarda, se cierra sin ella.
function ubicacionActual() {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((listo) => {
    const corte = setTimeout(() => listo(null), 10000);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(corte); listo({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => { clearTimeout(corte); listo(null); },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 120000 }
    );
  });
}

const METODOS = [['efectivo', 'Efectivo'], ['transferencia', 'Transferencia'], ['tarjeta', 'Tarjeta'], ['mercado_pago', 'Mercado Pago'], ['cheque', 'Cheque']];
const MOTIVOS = [['sin_efectivo', 'Sin efectivo'], ['transferencia_pendiente', 'Transferencia pendiente'], ['no_estaba', 'El cliente no estaba'], ['otro', 'Otro']];
const numero = (v) => Number(String(v || '').replace(/[^\d]/g, '')) || 0;

function bloqueFotos() {
  return `<h3>Fotos del trabajo</h3>
    <div class="acciones">
      <label class="boton-archivo principal-archivo">Tomar foto<input type="file" accept="image/*" capture="environment" class="oculto" data-fotos></label>
      <label class="boton-archivo">Galería (varias fotos)<input type="file" accept="image/*" multiple class="oculto" data-fotos></label>
    </div>
    <p class="ayuda" data-estado-foto>Las fotos se optimizan solas antes de subirse.</p>`;
}

export function htmlTrabajo(r) {
  const o = r.orden;
  if (r.puede_cerrar_trabajo) {
    return `<button type="button" class="boton-grande" data-abrir-cierre>Completar orden</button>
    <form data-cierre novalidate class="tarjeta-interna oculto">
      <h3>Completar la orden</h3>
      <label for="c-base">Valor total del servicio</label>
      <input id="c-base" name="monto_base" inputmode="numeric" value="${o.monto_estimado ?? ''}" placeholder="$">
      <p class="ayuda">Edítalo si el total es distinto${o.monto_estimado ? ` al estimado (${esc(pesos(o.monto_estimado))})` : ''}.</p>
      <label>Costos adicionales</label>
      <div data-items class="items"></div>
      <div class="link-copia">
        <input data-item-nombre maxlength="80" placeholder="Nombre (ej: Repuesto)" aria-label="Nombre del ítem">
        <input data-item-monto inputmode="numeric" placeholder="$" aria-label="Precio del ítem" class="angosto-input">
        <button type="button" data-item-agregar class="boton-mas" aria-label="Agregar ítem">+</button>
      </div>
      ${r.puede_subir_fotos ? bloqueFotos() : ''}
      <label for="c-notas" class="requerido">Notas de cierre *</label>
      <textarea id="c-notas" name="notas" rows="3" maxlength="2000" placeholder="Describe lo que se hizo…"></textarea>
      <label>¿El cliente pagó?</label>
      <div class="opciones">
        <label><input type="radio" name="pagado" value="si"> Sí</label>
        <label><input type="radio" name="pagado" value="no"> No</label>
      </div>
      <div data-metodo class="oculto"><label for="c-metodo">Cómo pagó</label>
        <select id="c-metodo" name="metodo_pago"><option value="">Elige…</option>${METODOS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
      <div data-motivo class="oculto"><label for="c-motivo">Por qué no pagó</label>
        <select id="c-motivo" name="motivo_no_pago"><option value="">Elige…</option>${MOTIVOS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
      <div class="total-final">TOTAL FINAL: <b data-total>$0</b></div>
      ${r.soy_el_tecnico ? '<p class="ayuda">Al completar se guarda la ubicación del celular para el mapa. Si no das permiso, se completa igual.</p>' : ''}
      <button class="primario" type="submit">Guardar y completar</button>
      <div class="error" role="alert" data-msg-cierre></div>
    </form>`;
  }
  return r.puede_subir_fotos ? bloqueFotos() : '';
}

// Conecta las fotos y el formulario de cierre. alTerminar(aviso) recarga el detalle.
export function conectarTrabajo(box, r, alTerminar) {
  const o = r.orden;
  // Las fotos del formulario de completar son del trabajo terminado; las de antes, de cómo estaba.
  const etapa = r.puede_cerrar_trabajo ? 'despues' : 'antes';
  for (const input of box.querySelectorAll('input[data-fotos]')) {
    input.addEventListener('change', async () => {
      const archivos = [...(input.files || [])];
      if (!archivos.length) return;
      const aviso = box.querySelector('[data-estado-foto]');
      let ok = 0;
      try {
        for (const [i, archivo] of archivos.entries()) {
          aviso.className = 'ayuda';
          aviso.textContent = archivos.length > 1 ? `Subiendo foto ${i + 1} de ${archivos.length}…` : 'Subiendo foto…';
          const blob = await comprimir(archivo);
          const datos = new FormData();
          datos.append('etapa', etapa);
          datos.append('foto', blob, `foto.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`);
          const res = await fetch(`/api/v1/ordenes/${o.id}/fotos`, { method: 'POST', body: datos, credentials: 'same-origin' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || data.ok === false) throw new Error(data.error || 'No se pudo subir la foto.');
          ok++;
        }
      } catch (err) {
        mostrarError(aviso, err);
      }
      input.value = '';
      if (ok) {
        if (box.querySelector('form[data-cierre]')) {
          // No se recarga el detalle para no perder lo que ya se escribió en el cierre.
          aviso.className = 'exito';
          aviso.textContent = `${ok} ${ok === 1 ? 'foto guardada' : 'fotos guardadas'}. Las verás en la orden.`;
        } else {
          await alTerminar(ok === 1 ? 'Foto guardada.' : `${ok} fotos guardadas.`);
        }
      }
    });
  }

  const f = box.querySelector('form[data-cierre]');
  const abrir = box.querySelector('[data-abrir-cierre]');
  if (abrir && f) abrir.addEventListener('click', () => {
    abrir.classList.add('oculto');
    f.classList.remove('oculto');
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  if (!f) return;
  const items = [];
  const pintarItems = () => {
    f.querySelector('[data-items]').innerHTML = items.map((it, i) => `
      <div class="item"><span>${esc(it.concepto)}</span><span><b>${esc(pesos(it.monto))}</b> <button type="button" class="chico" data-quitar-item="${i}" aria-label="Quitar">×</button></span></div>`).join('');
    const total = numero(f.elements.monto_base.value) + items.reduce((a, it) => a + it.monto, 0);
    f.querySelector('[data-total]').textContent = pesos(total);
  };
  f.elements.monto_base.addEventListener('input', pintarItems);
  f.querySelector('[data-item-agregar]').addEventListener('click', () => {
    const nombre = f.querySelector('[data-item-nombre]');
    const monto = f.querySelector('[data-item-monto]');
    const msg = f.querySelector('[data-msg-cierre]');
    if (!nombre.value.trim()) { msg.textContent = 'Escribe el nombre del ítem.'; nombre.focus(); return; }
    if (!numero(monto.value)) { msg.textContent = 'Escribe el precio del ítem.'; monto.focus(); return; }
    msg.textContent = '';
    items.push({ concepto: nombre.value.trim(), monto: numero(monto.value) });
    nombre.value = '';
    monto.value = '';
    pintarItems();
  });
  f.querySelector('[data-items]').addEventListener('click', (e) => {
    const i = e.target.dataset && e.target.dataset.quitarItem;
    if (i === undefined) return;
    items.splice(Number(i), 1);
    pintarItems();
  });
  for (const radio of f.querySelectorAll('input[name=pagado]')) {
    radio.addEventListener('change', () => {
      const si = f.querySelector('input[name=pagado]:checked').value === 'si';
      f.querySelector('[data-metodo]').classList.toggle('oculto', !si);
      f.querySelector('[data-motivo]').classList.toggle('oculto', si);
    });
  }
  pintarItems();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = f.querySelector('[data-msg-cierre]');
    const pagado = f.querySelector('input[name=pagado]:checked');
    if (!f.elements.notas.value.trim()) { msg.textContent = 'Las notas de cierre son obligatorias.'; f.elements.notas.focus(); return; }
    if (!pagado) { msg.textContent = 'Indica si el cliente pagó.'; return; }
    if (pagado.value === 'si' && !f.elements.metodo_pago.value) { msg.textContent = 'Elige cómo pagó el cliente.'; return; }
    if (pagado.value === 'no' && !f.elements.motivo_no_pago.value) { msg.textContent = 'Elige por qué no pagó.'; return; }
    const cuerpo = {
      monto_base: numero(f.elements.monto_base.value),
      items,
      notas: f.elements.notas.value.trim(),
      pagado: pagado.value === 'si',
      metodo_pago: pagado.value === 'si' ? f.elements.metodo_pago.value : undefined,
      motivo_no_pago: pagado.value === 'no' ? f.elements.motivo_no_pago.value : undefined,
    };
    const boton = f.querySelector('button[type=submit]');
    boton.disabled = true;
    // La ubicación se pide solo al técnico asignado: si cierra el dueño desde la oficina, no sirve.
    if (r.soy_el_tecnico) {
      boton.textContent = 'Guardando ubicación…';
      cuerpo.ubicacion = await ubicacionActual();
    }
    boton.textContent = 'Guardando…';
    try {
      const res = await fetch(`/api/v1/ordenes/${o.id}/cierre`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) throw new Error(data.error || 'No se pudo completar la orden.');
      await alTerminar(`Orden completada. Total final: ${pesos(data.monto_final)}.${!r.soy_el_tecnico ? '' : data.ubicacion_guardada ? ' Se guardó la ubicación.' : ' No se guardó la ubicación (el celular no la dio).'}`);
    } catch (err) {
      mostrarError(msg, err);
      boton.disabled = false;
      boton.textContent = 'Guardar y completar';
    }
  });
}
