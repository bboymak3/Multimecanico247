// Mensajes de WhatsApp ya escritos. Nada se envía solo: cada mensaje es un link wa.me
// que abre WhatsApp con el texto listo, y la persona solo toca Enviar.
import { tokenAleatorio } from './crypto.js';

const CLP = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
export const pesos = (n) => CLP.format(Math.round(Number(n || 0)));

const primerNombre = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const digitos = (t) => String(t || '').replace(/\D/g, '');

export function linkWa(telefono, texto) {
  const d = digitos(telefono);
  return d ? `https://wa.me/${d}?text=${encodeURIComponent(texto)}` : null;
}

function vehiculo(o) {
  const nombre = [o.marca, o.modelo, o.anio].filter(Boolean).join(' ');
  if (nombre && o.patente) return `${nombre} (${o.patente})`;
  return nombre || o.patente || 'vehículo';
}

const saludo = (o) => (primerNombre(o.cliente_nombre) ? `Hola ${primerNombre(o.cliente_nombre)}` : 'Hola');

// Da un link de seguimiento a las órdenes que aún no lo tienen (las creadas desde el panel).
export async function asegurarSeguimiento(env, o) {
  if (o.token_seguimiento) return o.token_seguimiento;
  await env.DB.prepare('UPDATE gp_ordenes SET token_seguimiento = ? WHERE id = ? AND negocio_id = ? AND token_seguimiento IS NULL')
    .bind(tokenAleatorio(18), o.id, o.negocio_id)
    .run();
  const r = await env.DB.prepare('SELECT token_seguimiento FROM gp_ordenes WHERE id = ?').bind(o.id).first();
  o.token_seguimiento = r.token_seguimiento;
  return o.token_seguimiento;
}

export const saldoPendiente = (o) => Math.max(0, Number(o.monto_final || 0) - Number(o.monto_cobrado || 0));

export function recordatorioPago(o, negocio, linkSeguimiento) {
  const texto = `${saludo(o)}, te escribimos de ${negocio.nombre}. Quedó pendiente el pago de ${pesos(saldoPendiente(o))} ` +
    `por el trabajo de tu ${vehiculo(o)} (orden N° ${o.numero}). Si ya lo hiciste, avísanos y lo registramos. ¡Gracias!`;
  return { clave: 'pago', para: 'cliente', titulo: 'Recordar el pago', texto, link: linkWa(o.cliente_telefono, texto) };
}

// Mensajes que corresponden a la orden según su estado y quién la mira.
// o: fila de la orden con cliente, vehículo y técnico. negocio: { nombre, slug }. origen: https://...
export function mensajesOrden(o, { negocio, origen, personal, usuarioId }) {
  if (o.estado === 'cancelada') return [];
  const seguir = o.token_seguimiento ? `${origen}/n/${negocio.slug}/seguimiento/${o.token_seguimiento}/` : null;
  const verAqui = seguir ? ` Puedes ver cómo va aquí: ${seguir}` : '';
  const lugar = [o.direccion, o.comuna].filter(Boolean).join(', ');
  const terminada = ['completada', 'cerrada'].includes(o.estado);
  const lista = [];
  const alCliente = (clave, titulo, texto) => lista.push({ clave, para: 'cliente', titulo, texto, link: linkWa(o.cliente_telefono, texto) });

  if (personal && !terminada) {
    alCliente('recibida', 'Orden recibida',
      `${saludo(o)}, somos ${negocio.nombre}. Recibimos tu orden N° ${o.numero} para tu ${vehiculo(o)}.${verAqui}`);
  }
  if (o.tecnico_id && ['asignada', 'en_camino'].includes(o.estado)) {
    const quien = primerNombre(o.tecnico_nombre) ? `${primerNombre(o.tecnico_nombre)}, de ${negocio.nombre},` : `El técnico de ${negocio.nombre}`;
    alCliente('en_camino', 'Técnico en camino',
      `${saludo(o)}, ${quien} va en camino${lugar ? ` a ${lugar}` : ''} para atender tu ${vehiculo(o)}.${verAqui}`);
  }
  if (terminada && o.monto_final !== null && o.monto_final !== undefined) {
    const pago = o.estado_pago === 'pagado' ? ' Pago recibido.' : ' Quedó pendiente el pago.';
    alCliente('terminada', 'Trabajo terminado',
      `${saludo(o)}, terminamos el trabajo de tu ${vehiculo(o)} (orden N° ${o.numero}). Total: ${pesos(o.monto_final)}.${pago}` +
      `${seguir ? ` Puedes ver la orden aquí: ${seguir}` : ''} ¡Gracias por confiar en ${negocio.nombre}!`);
  }
  if (personal && terminada && ['pendiente', 'parcial'].includes(o.estado_pago) && saldoPendiente(o) > 0) {
    lista.push(recordatorioPago(o, negocio, seguir));
  }
  // Al técnico asignado, si no es quien mira la orden.
  if (personal && o.tecnico_id && o.tecnico_id !== usuarioId && o.tecnico_telefono && ['asignada', 'en_camino', 'en_sitio', 'en_progreso'].includes(o.estado)) {
    const lineas = [
      `Hola ${primerNombre(o.tecnico_nombre)}, tienes una orden nueva en ${negocio.nombre}: N° ${o.numero}.`,
      o.patente ? `Patente: ${o.patente}` : null,
      [o.marca, o.modelo, o.anio].filter(Boolean).length ? `Vehículo: ${[o.marca, o.modelo, o.anio].filter(Boolean).join(' ')}` : null,
      lugar ? `Dirección: ${lugar}` : null,
      o.problema ? `Problema: ${o.problema}` : null,
      `Ábrela en la app: ${origen}/n/${negocio.slug}/tecnicos/`,
    ].filter(Boolean);
    const texto = lineas.join('\n');
    lista.push({ clave: 'tecnico', para: 'tecnico', titulo: `Avisar a ${primerNombre(o.tecnico_nombre)}`, texto, link: linkWa(o.tecnico_telefono, texto) });
  }
  return lista.filter((m) => m.link);
}
