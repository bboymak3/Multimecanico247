// Web Push (notificaciones push en Android/iOS/escritorio) implementado sobre Web Crypto.
// - VAPID (RFC 8292): par de llaves P-256 que identifica a la aplicación. Se genera una sola
//   vez y se guarda en D1 (gp_push_config), para que las suscripciones de los técnicos no
//   se invaliden entre despliegues.
// - Cifrado del mensaje (RFC 8291, esquema aes128gcm): ECDH P-256 + HKDF + AES-128-GCM.
// Sin dependencias externas: solo la API estándar del runtime del Worker.

const enc = new TextEncoder();
const VAPID_SUB = 'mailto:soporte@multimecanico247.app';
const TTL_SUGERIDO = 300; // 5 minutos: las solicitudes express son de atención inmediata

// ── Base64 (estándar y URL-seguro) ─────────────────────────────
function aB64(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function deB64(texto) {
  const bin = atob(texto.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function aB64url(bytes) {
  return aB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ── VAPID: claves persistentes y JWT ES256 ────────────────────

// Devuelve { publica, privada } en base64url. Genera y guarda la primera vez.
export async function clavesVapid(env) {
  const filas = await env.DB.prepare(
    "SELECT clave, valor FROM gp_push_config WHERE clave IN ('vapid_publica', 'vapid_privada')"
  ).all();
  const mapa = Object.fromEntries((filas.results || []).map((f) => [f.clave, f.valor]));
  if (mapa.vapid_publica && mapa.vapid_privada) {
    return { publica: mapa.vapid_publica, privada: mapa.vapid_privada };
  }
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publica = aB64url(new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey)));
  const privada = aB64url(new Uint8Array(await crypto.subtle.exportKey('pkcs8', par.privateKey)));
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO gp_push_config (clave, valor) VALUES (?, ?)').bind('vapid_publica', publica),
    env.DB.prepare('INSERT OR IGNORE INTO gp_push_config (clave, valor) VALUES (?, ?)').bind('vapid_privada', privada),
  ]);
  const otra = await env.DB.prepare("SELECT valor FROM gp_push_config WHERE clave = 'vapid_publica'").first();
  return { publica: otra.valor, privada };
}

// DER (SEQUENCE de dos INTEGER) desde la firma ECDSA en bruto (r||s de 32 bytes cada uno).
function firmaDer(firma) {
  const entero = (n) => {
    if (n[0] & 0x80) return [0x02, n.length + 1, 0x00, ...n];
    let i = 0;
    while (i < n.length - 1 && n[i] === 0) i++;
    const recortado = n.slice(i);
    return [0x02, recortado.length, ...recortado];
  };
  const r = entero(firma.slice(0, 32));
  const s = entero(firma.slice(32));
  const cuerpo = [...r, ...s];
  return new Uint8Array([0x30, cuerpo.length, ...cuerpo]);
}

function b64urlJson(obj) {
  return aB64url(enc.encode(JSON.stringify(obj)));
}

// JWT ES256 para la cabecera Authorization de VAPID.
export async function jwtVapid(privadaB64url, audiencia, publicaB64url) {
  const head = b64urlJson({ typ: 'JWT', alg: 'ES256' });
  const body = b64urlJson({
    aud: audiencia,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: VAPID_SUB,
  });
  const datos = enc.encode(`${head}.${body}`);
  const llave = await crypto.subtle.importKey(
    'pkcs8', deB64(privadaB64url), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']
  );
  const firma = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, llave, datos));
  return `${head}.${body}.${aB64url(firmaDer(firma))}`;
}

// ── Cifrado del mensaje (RFC 8291, aes128gcm) ─────────────────

async function hkdf(ikm, sal, info, bits) {
  const llave = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: sal, info }, llave, bits
  ));
}

function concatenar(...partes) {
  const total = partes.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { out.set(p, pos); pos += p.length; }
  return out;
}

// Devuelve el cuerpo listo para enviar (cabecera aes128gcm + texto cifrado).
// Las llaves y sales se generan al azar salvo que se pasen (solo para las pruebas del RFC 8291).
export async function cifrarPush(texto, p256dhB64, authB64, { efimera = null, salCek = null, salNonce = null } = {}) {
  const uaPublica = deB64(p256dhB64);
  const secretoAuth = deB64(authB64);

  const asPar = efimera || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublica = new Uint8Array(await crypto.subtle.exportKey('raw', asPar.publicKey));
  const uaLlave = await crypto.subtle.importKey('raw', uaPublica, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const compartido = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: uaLlave }, asPar.privateKey, 256)
  );

  const info = concatenar(enc.encode('WebPush: info'), new Uint8Array([0]), uaPublica, asPublica);
  const prk = await hkdf(compartido, secretoAuth, info, 256);

  const sal1 = salCek || crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(prk, sal1, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const sal2 = salNonce || crypto.getRandomValues(new Uint8Array(16));
  const nonce = await hkdf(prk, sal2, enc.encode('Content-Encoding: nonce\0'), 96);

  // Texto + delimitador 0x02 y relleno mínimo (sin relleno adicional).
  const plano = concatenar(enc.encode(texto), new Uint8Array([2]));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 },
    await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), plano));

  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096, false);
  const cabecera = concatenar(sal1, rs, new Uint8Array([asPublica.length]), asPublica);
  return concatenar(cabecera, cifrado);
}

// ── Envío ─────────────────────────────────────────────────────

// Envía una notificación a una suscripción. Devuelve true si el navegador la aceptó.
// Si el endpoint ya no existe (404/410), borra la suscripción de la base.
export async function enviarPush(env, sub, datos, { ttl = TTL_SUGERIDO, urgencia = 'high' } = {}) {
  const { publica, privada } = await clavesVapid(env);
  const cuerpo = await cifrarPush(JSON.stringify(datos), sub.p256dh, sub.auth);
  const audiencia = new URL(sub.endpoint).origin;
  const jwt = await jwtVapid(privada, audiencia, publica);

  const r = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `vapid t=${jwt}, k=${publica}`,
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      'TTL': String(ttl),
      'Urgency': urgencia,
    },
    body: cuerpo,
  }).catch(() => null);

  if (r && (r.status === 200 || r.status === 201)) return true;
  if (r && (r.status === 404 || r.status === 410)) {
    await env.DB.prepare('DELETE FROM gp_push_subs WHERE endpoint = ?').bind(sub.endpoint).run();
    return false;
  }
  if (r && r.status !== 429) {
    console.error('push rechazado', r.status, (await r.text().catch(() => '')).slice(0, 200));
  }
  return false;
}

// Todos los usuarios que deben recibir las solicitudes: técnicos y personal
// (dueño u operador) de negocios activos, con al menos un dispositivo registrado.
async function destinosSolicitudes(env) {
  const r = await env.DB.prepare(`
    SELECT s.endpoint, s.p256dh, s.auth, u.id AS usuario_id, u.rol AS usuario_rol, n.slug AS negocio_slug
      FROM gp_push_subs s
      JOIN gp_usuarios u ON u.id = s.usuario_id AND u.activo = 1
      JOIN gp_negocios n ON n.id = u.negocio_id AND n.estado = 'activo'
     WHERE (u.es_tecnico = 1 OR u.rol IN ('dueno', 'operador'))
       AND COALESCE(n.slug, '') NOT IN ('tapizado-de-volantes')
  `).all();
  return r.results || [];
}

function urlAppDestino(d, params = '') {
  const base = d.usuario_rol === 'tecnico'
    ? `/n/${d.negocio_slug}/tecnicos/`
    : `/n/${d.negocio_slug}/?vista=trabajo`;
  if (!params) return base;
  return d.usuario_rol === 'tecnico'
    ? `/n/${d.negocio_slug}/tecnicos/?${params}`
    : `/n/${d.negocio_slug}/?vista=trabajo&${params}`;
}

// Notifica una solicitud nueva a todos los técnicos activos.
// La URL de la notificación abre la app del negocio de cada destinatario.
export async function notificarNuevaSolicitud(env, s) {
  const vehiculo = [s.marca, s.modelo].filter(Boolean).join(' ') || 'Vehículo no indicado';
  const cuerpo = [s.tipo_servicio || 'Servicio', s.comuna, vehiculo].filter(Boolean).join(' · ');
  let ok = 0;
  for (const d of await destinosSolicitudes(env)) {
    const aceptada = await enviarPush(env, d, {
      t: 'solicitud',
      id: s.id,
      titulo: s.urgencia ? 'Solicitud URGENTE de servicio' : 'Nueva solicitud de servicio',
      cuerpo: `${cuerpo} · ${s.patente}`,
      url: urlAppDestino(d, `solicitud=${s.id}`),
    }, { ttl: 600 });
    if (aceptada) ok++;
  }
  return ok;
}

// Avisa al resto que la solicitud ya fue tomada, para que no intenten en vano.
export async function notificarTomada(env, s, ganadorUsuarioId, negocioNombre) {
  const resto = (await destinosSolicitudes(env)).filter((d) => d.usuario_id !== ganadorUsuarioId);
  for (const d of resto) {
    await enviarPush(env, d, {
      t: 'tomada',
      titulo: 'Solicitud ya tomada',
      cuerpo: `La solicitud ${s.codigo} (${s.comuna}) la tomó ${negocioNombre}.`,
      url: urlAppDestino(d),
    }, { ttl: 0, urgencia: 'normal' });
  }
}

// Limpieza del registro anti-abuso (se llama desde el cron cada cierto tiempo).
export async function limpiarIntentos(env) {
  const hace90dias = new Date(Date.now() - 90 * 86400000).toISOString();
  await env.DB.prepare('DELETE FROM gp_solicitud_intentos WHERE creado_en < ?').bind(hace90dias).run();
}
