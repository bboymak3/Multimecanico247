// Sirve los archivos estáticos: usa el binding ASSETS si existe (despliegue normal con wrangler)
// o, si no, la copia embebida en el código (despliegue de un solo archivo por la API).
let embebidos = null;

async function cargarEmbebidos() {
  if (!embebidos) embebidos = (await import('../estaticos-embebidos.js')).default;
  return embebidos;
}

export async function servirEstatico(env, request) {
  if (env.ASSETS && typeof env.ASSETS.fetch === 'function') return env.ASSETS.fetch(request);
  const mapa = await cargarEmbebidos();
  let ruta = new URL(request.url).pathname;
  if (ruta.endsWith('/')) ruta += 'index.html';
  const a = mapa[ruta];
  if (!a) return new Response('No encontrado', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(a.cuerpo, {
    headers: { 'Content-Type': a.tipo, 'Cache-Control': a.tipo.startsWith('text/html') ? 'no-store' : 'public, max-age=300' },
  });
}
