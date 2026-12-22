import { $, api, mostrarError, datosFormulario } from './comun.js';

const form = $('#form-login');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const boton = form.querySelector('button');
  boton.disabled = true;
  $('#msg').textContent = '';
  try {
    const r = await api('POST', '/api/v1/auth/login', datosFormulario(form));
    const next = new URLSearchParams(location.search).get('next');
    // Solo se acepta un destino dentro del propio espacio del usuario.
    const base = r.redirect.startsWith('/n/') ? r.redirect.split('/').slice(0, 3).join('/') + '/' : r.redirect;
    location.href = next && next.startsWith(base) && !next.includes('//') ? next : r.redirect;
  } catch (err) {
    mostrarError($('#msg'), err);
    boton.disabled = false;
  }
});
