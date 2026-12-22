import { $, api, salir, NOMBRE_ROL } from './comun.js';

$('#salir').addEventListener('click', salir);
(async () => {
  const r = await api('GET', '/api/v1/auth/yo');
  $('#titulo').textContent = r.negocio ? r.negocio.nombre : 'App de técnicos';
  $('#hola').textContent = `Hola, ${r.usuario.nombre}`;
  $('#detalle').textContent = `Entraste como ${NOMBRE_ROL[r.usuario.rol] || r.usuario.rol}.`;
})();
