// Página para elegir una contraseña nueva con el link de un solo uso.
import { $, api, mostrarError } from './comun.js';

const token = new URLSearchParams(location.search).get('t') || '';
// El link se quita de la barra de direcciones para que no quede en el historial a la vista.
history.replaceState(null, '', '/restablecer/');

(async () => {
  try {
    const r = await api('GET', '/api/v1/restablecer?t=' + encodeURIComponent(token));
    $('#titulo').textContent = `Hola ${r.nombre}, elige tu contraseña nueva`;
    $('#para').textContent = r.negocio ? `Es la contraseña para entrar a ${r.negocio}.` : '';
    $('#form-clave').classList.remove('oculto');
  } catch (err) {
    $('#invalido-texto').textContent = err.message;
    $('#invalido').classList.remove('oculto');
  } finally {
    $('#cargando').classList.add('oculto');
  }
})();

$('#form-clave').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.elements.password.value !== f.elements.password2.value) {
    $('#msg').textContent = 'Las dos contraseñas no coinciden.';
    return;
  }
  const boton = f.querySelector('button');
  boton.disabled = true;
  try {
    await api('POST', '/api/v1/restablecer', { t: token, password: f.elements.password.value });
    f.classList.add('oculto');
    $('#listo').classList.remove('oculto');
  } catch (err) {
    mostrarError($('#msg'), err);
    boton.disabled = false;
  }
});
