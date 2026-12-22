import { $, api } from './comun.js';

(async () => {
  const slug = location.pathname.split('/')[2] || '';
  try {
    const r = await api('GET', `/api/v1/p/${encodeURIComponent(slug)}`);
    $('#titulo').textContent = r.negocio.nombre;
    document.title = `Orden Express · ${r.negocio.nombre}`;
    document.documentElement.style.setProperty('--primario', r.negocio.color_primario || '#a80000');
  } catch {
    $('#texto').textContent = 'Este link no está disponible.';
  }
})();
