// Genera src/estaticos-embebidos.js con todos los archivos de /public dentro del código,
// para poder publicar el Worker como un solo archivo (por ejemplo, con la API de Cloudflare)
// sin la subida separada de archivos estáticos.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const raiz = new URL('../public/', import.meta.url).pathname;
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
};

function recorrer(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) recorrer(p, out); else out.push(p);
  }
  return out;
}

const mapa = {};
for (const archivo of recorrer(raiz).sort()) {
  const ext = extname(archivo);
  if (!TIPOS[ext]) throw new Error(`Tipo no soportado: ${archivo}`);
  mapa['/' + relative(raiz, archivo).split('\\').join('/')] = { tipo: TIPOS[ext], cuerpo: readFileSync(archivo, 'utf8') };
}
const salida = `// Archivo generado por scripts/embeber-estaticos.mjs. No editar a mano.\nexport default ${JSON.stringify(mapa)};\n`;
writeFileSync(new URL('../src/estaticos-embebidos.js', import.meta.url), salida);
console.log(`Embebidos ${Object.keys(mapa).length} archivos (${salida.length} bytes).`);
