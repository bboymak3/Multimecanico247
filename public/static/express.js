// Orden Express: formulario público de cada negocio, con fotos opcionales comprimidas en el teléfono.
import { $, api, esc } from './comun.js';

const slug = location.pathname.split('/')[2] || '';
const SLOTS = [
  ['frontal', 'Frente'],
  ['trasera', 'Atrás'],
  ['izquierda', 'Lado izquierdo'],
  ['derecha', 'Lado derecho'],
  ['tablero', 'Tablero y kilometraje'],
];
const MAX_FOTOS = 8;
const MAX_BYTES = 2 * 1024 * 1024;
const fotos = new Map(); // tipo de casilla → Blob
let otras = []; // Blobs de "otras fotos"
let urlWhatsApp = null;

// Reduce la foto a 1600 px como máximo y la pasa a WebP (o JPEG si el teléfono no sabe hacer WebP).
async function comprimir(archivo) {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new Error('No pudimos leer esa foto. Prueba con otra.'));
      i.src = url;
    });
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * escala);
    c.height = Math.round(img.naturalHeight * escala);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const [tipo, calidad] of [['image/webp', 0.8], ['image/jpeg', 0.8], ['image/jpeg', 0.6]]) {
      const b = await new Promise((ok) => c.toBlob(ok, tipo, calidad));
      if (b && b.size <= MAX_BYTES && (b.type === 'image/webp' || b.type === 'image/jpeg')) return b;
    }
    throw new Error('Esa foto es demasiado pesada. Prueba con otra.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const total = () => fotos.size + otras.length;
function actualizarInfo() {
  $('#fotos-info').textContent = total() ? `${total()} de ${MAX_FOTOS} fotos.` : '';
}

function pintarSlots() {
  $('#slots').innerHTML = SLOTS.map(([tipo, nombre]) => `
    <label class="slot-foto ${fotos.has(tipo) ? 'con-foto' : ''}" data-tipo="${tipo}">
      ${fotos.has(tipo) ? `<img alt="${esc(nombre)}" data-preview="${tipo}"><button type="button" class="quitar" data-quitar="${tipo}">Quitar</button>` : '<span aria-hidden="true">📷</span>'}
      <span class="nombre-slot">${esc(nombre)}</span>
      <input type="file" accept="image/*" class="oculto" data-slot="${tipo}">
    </label>`).join('');
  for (const img of document.querySelectorAll('[data-preview]')) img.src = URL.createObjectURL(fotos.get(img.dataset.preview));
  actualizarInfo();
}

function pintarOtras() {
  $('#otras').innerHTML = otras.map((_, i) => `
    <div class="miniatura"><img alt="Otra foto ${i + 1}" data-otra="${i}"><button type="button" class="quitar" data-quitar-otra="${i}">Quitar</button><span class="nombre-slot">Otra</span></div>`).join('');
  for (const img of document.querySelectorAll('[data-otra]')) img.src = URL.createObjectURL(otras[Number(img.dataset.otra)]);
  actualizarInfo();
}

$('#slots').addEventListener('change', async (e) => {
  const tipo = e.target.dataset.slot;
  const archivo = e.target.files && e.target.files[0];
  if (!tipo || !archivo) return;
  if (!fotos.has(tipo) && total() >= MAX_FOTOS) { $('#msg').textContent = `Puedes enviar hasta ${MAX_FOTOS} fotos.`; return; }
  try {
    fotos.set(tipo, await comprimir(archivo));
    $('#msg').textContent = '';
  } catch (err) { $('#msg').textContent = err.message; }
  pintarSlots();
});
$('#slots').addEventListener('click', (e) => {
  const tipo = e.target.dataset && e.target.dataset.quitar;
  if (!tipo) return;
  e.preventDefault();
  fotos.delete(tipo);
  pintarSlots();
});
$('#x-otras').addEventListener('change', async (e) => {
  for (const archivo of [...e.target.files]) {
    if (total() >= MAX_FOTOS) { $('#msg').textContent = `Puedes enviar hasta ${MAX_FOTOS} fotos.`; break; }
    try { otras.push(await comprimir(archivo)); } catch (err) { $('#msg').textContent = err.message; }
  }
  e.target.value = '';
  pintarOtras();
});
$('#otras').addEventListener('click', (e) => {
  const i = e.target.dataset && e.target.dataset.quitarOtra;
  if (i === undefined) return;
  otras = otras.filter((_, j) => j !== Number(i));
  pintarOtras();
});

$('#form-express').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const msg = $('#msg');
  msg.textContent = '';
  for (const id of ['x-patente', 'x-anio', 'x-marca', 'x-modelo', 'x-direccion', 'x-comuna', 'x-telefono']) {
    if (!$('#' + id).value.trim()) {
      msg.textContent = `Falta: ${f.querySelector(`label[for=${id}]`).textContent.replace(' *', '')}.`;
      $('#' + id).focus();
      return;
    }
  }
  const datos = new FormData(f);
  for (const [tipo, blob] of fotos) datos.append('foto_' + tipo, blob, `${tipo}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`);
  otras.forEach((blob, i) => datos.append('foto_otra', blob, `otra-${i + 1}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`));
  const boton = $('#enviar');
  boton.disabled = true;
  boton.textContent = total() ? 'Enviando fotos…' : 'Enviando…';
  try {
    const r = await fetch(`/api/v1/p/${encodeURIComponent(slug)}/orden`, { method: 'POST', body: datos, credentials: 'same-origin' });
    let data = {};
    try { data = await r.json(); } catch { /* sin cuerpo */ }
    if (!r.ok || data.ok === false) throw new Error(data.error || 'No pudimos enviar tu pedido. Intenta de nuevo.');
    f.classList.add('oculto');
    $('#listo-titulo').textContent = data.orden.numero ? `¡Pedido N° ${data.orden.numero} recibido!` : '¡Pedido recibido!';
    $('#listo-texto').textContent = 'Te vamos a contactar a tu celular para confirmar la visita.' +
      (total() && data.orden.fotos < total() ? ' Algunas fotos no se pudieron guardar.' : '');
    if (data.orden.seguimiento) $('#listo-seguimiento').href = data.orden.seguimiento;
    else $('#listo-seguimiento').classList.add('oculto');
    if (urlWhatsApp && data.orden.numero) {
      $('#listo-wa').href = urlWhatsApp + '?text=' + encodeURIComponent(`Hola, hice el pedido N° ${data.orden.numero} por la Orden Express.`);
      $('#listo-wa').classList.remove('oculto');
    }
    $('#listo').classList.remove('oculto');
    window.scrollTo(0, 0);
  } catch (err) {
    msg.textContent = err.message;
    boton.disabled = false;
    boton.textContent = 'Enviar pedido';
  }
});

(async () => {
  try {
    const r = await api('GET', `/api/v1/p/${encodeURIComponent(slug)}`);
    $('#titulo').textContent = r.negocio.nombre;
    document.title = `Orden Express · ${r.negocio.nombre}`;
    document.documentElement.style.setProperty('--primario', r.negocio.color_primario || '#a80000');
    if (r.negocio.whatsapp) urlWhatsApp = 'https://wa.me/' + r.negocio.whatsapp.replace(/\D/g, '');
    pintarSlots();
    $('#form-express').classList.remove('oculto');
  } catch {
    $('#no-disponible').classList.remove('oculto');
  }
})();
