// Registro con invitación: crea un negocio con su dueño, suma un usuario a un negocio,
// o crea el acceso del administrador general.
import { json, leerJson, HttpError, ahoraIso, ipDe } from '../lib/http.js';
import { hashPassword } from '../lib/crypto.js';
import { validar, sugerirSlug } from '../lib/validar.js';
import { crearSesion, revisarLimiteRegistro, auditar, inicioPara } from '../lib/auth.js';
import { buscarVigente } from './invitaciones.js';

const INVALIDA = 'Esta invitación no es válida, ya se usó o venció. Pide una nueva.';

export async function verInvitacion(request, env) {
  const inv = await buscarVigente(env, new URL(request.url).searchParams.get('inv'));
  if (!inv || (inv.tipo === 'usuario' && inv.negocio_estado !== 'activo')) throw new HttpError(404, INVALIDA);
  return json({ ok: true, tipo: inv.tipo, negocio_nombre: inv.negocio_nombre || null, rol: inv.rol || null, expira: inv.expira });
}

export async function revisarSlug(request, env) {
  const url = new URL(request.url);
  const inv = await buscarVigente(env, url.searchParams.get('inv'));
  if (!inv || inv.tipo !== 'negocio') throw new HttpError(404, INVALIDA);
  const crudo = url.searchParams.get('slug') || sugerirSlug(url.searchParams.get('nombre'));
  let slug;
  try {
    slug = validar.slug(crudo);
  } catch (e) {
    return json({ ok: true, disponible: false, slug: crudo, motivo: e.message });
  }
  const existe = await env.DB.prepare('SELECT 1 FROM gp_negocios WHERE slug = ?').bind(slug).first();
  return json({ ok: true, disponible: !existe, slug, motivo: existe ? 'Ese link ya está en uso.' : null });
}

function leerPersona(d) {
  const persona = {
    nombre: validar.texto(d?.nombre, 'tu nombre', { min: 2, max: 80 }),
    telefono: validar.telefono(d?.telefono, 'tu celular'),
    email: validar.email(d?.email, 'tu email', { opcional: true }),
    password: validar.password(d?.password),
  };
  return persona;
}

async function revisarDuplicados(env, persona) {
  const dup = await env.DB.prepare(
    'SELECT telefono, email FROM gp_usuarios WHERE telefono = ? OR (email IS NOT NULL AND email = ?) LIMIT 1'
  )
    .bind(persona.telefono, persona.email)
    .first();
  if (dup) {
    const campo = dup.telefono === persona.telefono ? 'tu celular' : 'tu email';
    throw new HttpError(409, `Ya existe una cuenta con ${campo}. Inicia sesión o usa otro.`, { campo });
  }
}

export async function registrar(request, env) {
  const ip = ipDe(request);
  await revisarLimiteRegistro(env, ip);
  const data = await leerJson(request);

  const inv = await buscarVigente(env, data.inv);
  if (!inv || (inv.tipo === 'usuario' && inv.negocio_estado !== 'activo')) throw new HttpError(404, INVALIDA);

  const persona = leerPersona(data.usuario);
  await revisarDuplicados(env, persona);

  let negocio = null;
  if (inv.tipo === 'negocio') {
    const n = data.negocio || {};
    negocio = {
      nombre: validar.texto(n.nombre, 'el nombre del negocio', { min: 2, max: 80 }),
      slug: validar.slug(n.slug),
      rut: validar.rut(n.rut, 'el RUT del negocio'),
      telefono: validar.telefono(n.telefono, 'el teléfono del negocio'),
      email: validar.email(n.email, 'el email del negocio', { opcional: true }),
      direccion: validar.texto(n.direccion, 'la dirección', { max: 160, opcional: true }),
      comuna: validar.texto(n.comuna, 'la comuna', { max: 60, opcional: true }),
      whatsapp: validar.telefono(n.whatsapp, 'el WhatsApp del negocio', { opcional: true }),
      color_primario: validar.color(n.color_primario) || '#a80000',
    };
    negocio.whatsapp = negocio.whatsapp || negocio.telefono;
    const existe = await env.DB.prepare('SELECT 1 FROM gp_negocios WHERE slug = ?').bind(negocio.slug).first();
    if (existe) throw new HttpError(409, 'Ese link ya está en uso. Elige otro.', { campo: 'slug' });
  }

  const passwordHash = await hashPassword(persona.password);
  const ahora = ahoraIso();

  // 1) Se marca la invitación como usada. Si otra pestaña la usó antes, no se sigue.
  const marca = await env.DB.prepare(
    'UPDATE gp_invitaciones SET usada_en = ? WHERE id = ? AND usada_en IS NULL AND revocada_en IS NULL AND expira > ?'
  )
    .bind(ahora, inv.id, ahora)
    .run();
  if (marca.meta.changes !== 1) throw new HttpError(404, INVALIDA);

  try {
    let usuarioId;
    let negocioId = null;
    let rol;

    if (inv.tipo === 'negocio') {
      rol = 'dueno';
      // 2) Todo el alta va en una sola transacción.
      const res = await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO gp_negocios (slug, nombre, rut, telefono, email, direccion, comuna, whatsapp, color_primario)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(negocio.slug, negocio.nombre, negocio.rut, negocio.telefono, negocio.email, negocio.direccion, negocio.comuna, negocio.whatsapp, negocio.color_primario),
        env.DB.prepare(
          `INSERT INTO gp_usuarios (negocio_id, nombre, telefono, email, password_hash, rol, es_tecnico)
           VALUES ((SELECT id FROM gp_negocios WHERE slug = ?), ?, ?, ?, ?, 'dueno', 1)`
        ).bind(negocio.slug, persona.nombre, persona.telefono, persona.email, passwordHash),
        env.DB.prepare(
          `INSERT INTO gp_config (negocio_id, clave, valor) VALUES ((SELECT id FROM gp_negocios WHERE slug = ?), 'dueno_cuenta_como_tecnico', '1')`
        ).bind(negocio.slug),
      ]);
      negocioId = res[0].meta.last_row_id;
      usuarioId = res[1].meta.last_row_id;
    } else if (inv.tipo === 'usuario') {
      rol = inv.rol;
      negocioId = inv.negocio_id;
      const r = await env.DB.prepare(
        'INSERT INTO gp_usuarios (negocio_id, nombre, telefono, email, password_hash, rol, es_tecnico) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(negocioId, persona.nombre, persona.telefono, persona.email, passwordHash, rol, rol === 'tecnico' ? 1 : 0)
        .run();
      usuarioId = r.meta.last_row_id;
    } else {
      rol = 'superadmin';
      const r = await env.DB.prepare(
        "INSERT INTO gp_usuarios (negocio_id, nombre, telefono, email, password_hash, rol, es_tecnico) VALUES (NULL, ?, ?, ?, ?, 'superadmin', 0)"
      )
        .bind(persona.nombre, persona.telefono, persona.email, passwordHash)
        .run();
      usuarioId = r.meta.last_row_id;
    }

    await env.DB.prepare('UPDATE gp_invitaciones SET usada_por = ? WHERE id = ?').bind(usuarioId, inv.id).run();
    await auditar(env, { negocio_id: negocioId, usuario_id: usuarioId, accion: `registro.${inv.tipo}`, ip });

    const usuario = { id: usuarioId, negocio_id: negocioId, rol };
    const slug = negocio ? negocio.slug : (await env.DB.prepare('SELECT slug FROM gp_negocios WHERE id = ?').bind(negocioId).first())?.slug;
    const cookie = await crearSesion(env, request, usuario);
    return json({ ok: true, redirect: inicioPara(usuario, { slug }) }, 201, { 'Set-Cookie': cookie });
  } catch (err) {
    // Si el alta falla, la invitación vuelve a quedar disponible.
    await env.DB.prepare('UPDATE gp_invitaciones SET usada_en = NULL WHERE id = ? AND usada_por IS NULL').bind(inv.id).run();
    if (String(err && err.message).includes('UNIQUE')) {
      throw new HttpError(409, 'El celular, el email o el link ya están registrados. Revisa los datos.');
    }
    throw err;
  }
}
