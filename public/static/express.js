// Orden Express: formulario público de cada negocio, con fotos opcionales comprimidas en el teléfono.
import { $, api, esc } from './comun.js';
import { comprimir } from './fotos-comun.js';

const slug = location.pathname.split('/')[2] || '';
const SLOTS = [
  ['frontal', 'Frente'],
  ['trasera', 'Atrás'],
  ['izquierda', 'Lado izquierdo'],
  ['derecha', 'Lado derecho'],
  ['tablero', 'Tablero y kilometraje'],
];
const MAX_FOTOS = 8;
const fotos = new Map(); // tipo de casilla → Blob
let otras = []; // Blobs de "otras fotos"
let urlWhatsApp = null;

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
  aplicarServiciosPorNegocio();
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

// Ubicación opcional: solo si el cliente toca el botón y da permiso. Ayuda al técnico a llegar.
$('#x-ubicacion').addEventListener('click', () => {
  const msg = $('#x-ubicacion-msg');
  if (!navigator.geolocation) { msg.textContent = 'Tu teléfono no permite compartir la ubicación.'; return; }
  msg.textContent = 'Buscando tu ubicación…';
  navigator.geolocation.getCurrentPosition(
    (p) => {
      $('#x-lat').value = p.coords.latitude.toFixed(6);
      $('#x-lng').value = p.coords.longitude.toFixed(6);
      msg.textContent = 'Ubicación lista. Se enviará con tu pedido.';
    },
    () => { msg.textContent = 'No se pudo obtener la ubicación. Puedes enviar el pedido igual.'; },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
  );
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


// Servicios extra para autolavados (solo estos negocios).
function esAutolavadoSlug(sl){ sl=(sl||'').toLowerCase(); return sl.includes('optimus') || sl.includes('carwash') || sl.includes('car-wash') || sl.includes('autolavado'); }
const SERVICIOS_AUTOLAVADO = [
  'Aspiración / aspirado interior','Limpieza de interiores','Lavado ecológico','Lavado manual','Lavado exprés',
  'Encerado de automóviles','Pulido','Eliminación de rayaduras','Tratamiento con barra de arcilla',
  'Limpieza de alfombras','Tintorería / tapicería','Limpieza de motor','Desinfección / sanitización',
  'Servicio a domicilio','Servicio dominical','Detalle automotriz (detailing)',
  'Sellado cerámico de pintura','Wrapping y vinil personalizado','Cambio/instalación de parabrisas',
  'Pulido y restauración de focos','Reparación y pulido de vidrios','Láminas de seguridad certificadas',
  'Cambio de vidrios laterales y ventanillas','Cambio de parabrisas/lunetas',
  'Aire acondicionado: carga y sanitización','Desabolladura y pintura','Pintura y personalización de llantas',
  'Mecánica ligera y mantención preventiva','Paneles LED e iluminación automotriz',
  'Lavado de furgones/camiones/buses','Otro'
];
function aplicarServiciosPorNegocio() {
  const sel = document.getElementById('x-tipo-servicio');
  if (!sel) return;
  if (esAutolavadoSlug(slug)) {
    const base = '<option value="">Selecciona un servicio (opcional)</option>';
    sel.innerHTML = base + SERVICIOS_AUTOLAVADO.map(function(n){ return '<option value="'+n.replace(/"/g,'&quot;')+'">'+n+'</option>'; }).join('');
  }
}

// Grúa: si el cliente indica que no da partida / batería, ofrecer contacto directo.
function abrirGruaSiCorresponde() {
  const sel = document.getElementById('x-tipo-servicio');
  const v = (sel && sel.value ? sel.value : '').toLowerCase();
  const problema = (document.getElementById('x-problema')?.value || '').toLowerCase();
  if (v.includes('no da partida') || v.includes('bater') || problema.includes('no da partida') || problema.includes('no parte')) {
    document.getElementById('modal-grua')?.classList.remove('oculto');
  }
}
document.getElementById('x-tipo-servicio')?.addEventListener('change', abrirGruaSiCorresponde);
document.getElementById('cerrar-grua')?.addEventListener('click', function(){ document.getElementById('modal-grua')?.classList.add('oculto'); });
document.getElementById('modal-grua')?.addEventListener('click', function(e){ if (e.target && e.target.id === 'modal-grua') document.getElementById('modal-grua')?.classList.add('oculto'); });
