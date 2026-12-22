import { $, api, mostrarError, datosFormulario, esc } from './comun.js';

const inv = new URLSearchParams(location.search).get('inv') || '';
const form = $('#form-registro');
let tipo = null;
let slugTocado = false;

function sugerir(nombre) {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
}

let temporizador = null;
function revisarSlug() {
  clearTimeout(temporizador);
  temporizador = setTimeout(async () => {
    const slug = $('#n-slug').value.trim();
    if (!slug) return;
    try {
      const r = await api('GET', `/api/v1/registro/slug?inv=${encodeURIComponent(inv)}&slug=${encodeURIComponent(slug)}`);
      $('#slug-ayuda').innerHTML = r.disponible
        ? `Disponible: tus links quedarán como /n/<b>${esc(r.slug)}</b>/`
        : `<span class="error">${esc(r.motivo || 'No disponible')}</span>`;
    } catch { /* se valida de nuevo al enviar */ }
  }, 400);
}

$('#n-nombre').addEventListener('input', () => {
  if (!slugTocado) { $('#n-slug').value = sugerir($('#n-nombre').value); revisarSlug(); }
});
$('#n-slug').addEventListener('input', () => { slugTocado = true; revisarSlug(); });

async function iniciar() {
  try {
    const r = await api('GET', `/api/v1/registro/invitacion?inv=${encodeURIComponent(inv)}`);
    tipo = r.tipo;
    $('#cargando').classList.add('oculto');
    form.classList.remove('oculto');
    if (tipo !== 'negocio') $('#bloque-negocio').classList.add('oculto');
    if (tipo === 'usuario') {
      $('#texto-invitacion').textContent = `Te invitaron a ${r.negocio_nombre} como ${r.rol === 'tecnico' ? 'técnico' : 'operador'}.`;
    } else if (tipo === 'superadmin') {
      $('#titulo-persona').textContent = 'Acceso de administrador general';
    } else {
      $('#texto-invitacion').textContent = 'Serás el dueño de este negocio y podrás sumar a tus técnicos.';
    }
  } catch (err) {
    $('#cargando').classList.add('oculto');
    $('#invalida').classList.remove('oculto');
    $('#invalida-msg').textContent = err.message;
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = datosFormulario(form);
  const msg = $('#msg');
  msg.textContent = '';
  if (d.u_password !== d.u_password2) { mostrarError(msg, new Error('Las contraseñas no coinciden.')); return; }
  const cuerpo = {
    inv,
    usuario: { nombre: d.u_nombre, telefono: d.u_telefono, email: d.u_email, password: d.u_password },
  };
  if (tipo === 'negocio') {
    cuerpo.negocio = {
      nombre: d.n_nombre, slug: d.n_slug, telefono: d.n_telefono, rut: d.n_rut, email: d.n_email,
      whatsapp: d.n_whatsapp, direccion: d.n_direccion, comuna: d.n_comuna,
    };
  }
  const boton = form.querySelector('button[type=submit]');
  boton.disabled = true;
  try {
    const r = await api('POST', '/api/v1/registro', cuerpo);
    location.href = r.redirect;
  } catch (err) {
    mostrarError(msg, err);
    boton.disabled = false;
  }
});

iniciar();
