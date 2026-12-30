// Trabajo en segundo plano que debe terminar aunque la respuesta ya se haya enviado
// (avisos push, registro en el directorio). Sin ctx.waitUntil el Worker puede cortarlo.
const contextos = new WeakMap();

export function guardarContexto(request, ctx) {
  if (ctx && typeof ctx.waitUntil === 'function') contextos.set(request, ctx);
}

export function enFondo(request, promesa) {
  const p = Promise.resolve(promesa).catch((e) => console.error('tarea en segundo plano:', e && e.message ? e.message : e));
  const ctx = contextos.get(request);
  if (ctx) ctx.waitUntil(p);
  return p;
}
