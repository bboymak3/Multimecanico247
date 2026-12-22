// Contraseñas con PBKDF2-SHA256 (WebCrypto) y tokens aleatorios.
// Workers admite hasta 100.000 iteraciones de PBKDF2.

const ITERACIONES = 100000;
const enc = new TextEncoder();

function aB64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function deB64url(texto) {
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((texto.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derivar(password, sal, iteraciones) {
  const llave = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: iteraciones }, llave, 256);
  return new Uint8Array(bits);
}

function igualesTiempoConstante(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function hashPassword(password) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const h = await derivar(password, sal, ITERACIONES);
  return `pbkdf2_sha256$${ITERACIONES}$${aB64url(sal)}$${aB64url(h)}`;
}

export async function verificarPassword(password, almacenado) {
  if (typeof almacenado !== 'string') return false;
  const partes = almacenado.split('$');
  if (partes.length !== 4 || partes[0] !== 'pbkdf2_sha256') return false;
  const iter = Number(partes[1]);
  if (!Number.isInteger(iter) || iter < 10000 || iter > ITERACIONES) return false;
  const h = await derivar(password, deB64url(partes[2]), iter);
  return igualesTiempoConstante(h, deB64url(partes[3]));
}

// Hash ficticio para que el tiempo de respuesta no revele si un usuario existe.
let hashFicticio = null;
export async function verificarFicticio(password) {
  if (!hashFicticio) hashFicticio = await hashPassword('no-existe-' + Math.random());
  await verificarPassword(password, hashFicticio);
  return false;
}

export function tokenAleatorio(bytes = 32) {
  return aB64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(texto) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
