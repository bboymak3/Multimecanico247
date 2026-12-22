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

// Si vienes desde el link de un negocio, muestra a qué negocio entras.
(async () => {
  const next = new URLSearchParams(location.search).get('next') || '';
  const m = next.match(/^\/n\/([a-z0-9-]{3,40})\/(tecnicos\/)?$/);
  if (!m) return;
  try {
    const r = await api('GET', `/api/v1/p/${m[1]}`);
    $('#titulo-login').textContent = `Entrar a ${r.negocio.nombre}`;
    $('#para').textContent = m[2]
      ? 'Entra con tu celular o email y tu contraseña para abrir la app de técnicos.'
      : 'Entra con el celular o email y la contraseña que usaste al registrar el negocio.';
    $('#para').classList.remove('oculto');
  } catch { /* negocio no encontrado: se queda el título normal */ }
})();
