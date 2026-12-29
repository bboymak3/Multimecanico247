// Prueba del cifrado Web Push (aes128gcm, RFC 8291) contra el vector oficial del RFC.
// No necesita servidor: se puede correr sola con `node test/rfc8291.mjs`
import assert from 'node:assert/strict';
import { cifrarPush, aB64url } from '../src/lib/push.js';

function deB64url(t) {
  const b64 = t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ── Vector oficial del RFC 8291, sección 5 y Apéndice A ──
const PLANO = 'When I grow up, I want to be a watermelon';
const CUERPO_RFC =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';

const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg';
const UA_PUBLICA = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
const AS_PRIVADA = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
const AS_PUBLICA = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
const SAL = 'DGv6ra1nlYgDCS1FRnbzlw'; // sale en el cuerpo y sirve para CEK y nonce

// Se arma el par de llaves efímeras del emisor a partir de la llave privada del RFC.
const d = AS_PRIVADA;
const pub = deB64url(AS_PUBLICA); // 65 bytes: 0x04 || X || Y
const x = aB64url(pub.slice(1, 33));
const y = aB64url(pub.slice(33, 65));
const privada = await crypto.subtle.importKey(
  'jwk', { kty: 'EC', crv: 'P-256', x, y, d, ext: true, key_ops: ['deriveBits'] },
  { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']
);
const publica = await crypto.subtle.importKey(
  'raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []
);
const sal = deB64url(SAL);

const cuerpo = await cifrarPush(PLANO, UA_PUBLICA, AUTH, {
  efimera: { publicKey: publica, privateKey: privada },
  salCek: sal,
  salNonce: sal,
});

const salida = aB64url(cuerpo);
assert.equal(salida, CUERPO_RFC.replace(/\s/g, ''), 'el cuerpo cifrado coincide con el RFC 8291');

console.log('✓ Cifrado Web Push verificado contra el vector oficial del RFC 8291 (aes128gcm)');
console.log('  cuerpo:', salida.slice(0, 48) + '…');

// Y con llaves al azar (el caso real) debe producir un cuerpo distinto cada vez.
const a = await cifrarPush(PLANO, UA_PUBLICA, AUTH);
const b = await cifrarPush(PLANO, UA_PUBLICA, AUTH);
assert.notEqual(aB64url(a), aB64url(b), 'cada envío usa llaves y sales nuevas');
assert.equal(a[20], 65, 'idlen = 65 (llave efímera sin comprimir)');
const rs = (a[16] << 24) | (a[17] << 16) | (a[18] << 8) | a[19];
assert.equal(rs, 4096, 'record size = 4096');
console.log('✓ Llaves y sales al azar en cada envío, cabecera aes128gcm correcta');
