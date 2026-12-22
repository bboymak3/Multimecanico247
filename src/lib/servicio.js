// Tipo de servicio de una orden y ubicación GPS, compartidos por órdenes, Orden Express, cierre y agenda.
import { validar } from './validar.js';

export const TIPOS_SERVICIO = ['taller', 'domicilio', 'inspeccion', 'urgencia', 'otro'];

export function tipoServicio(v) {
  if (v === undefined || v === null || v === '') return null;
  return validar.enumeracion(v, TIPOS_SERVICIO, 'el tipo de servicio');
}

// Coordenadas que manda el celular. Si no son válidas o están fuera de Chile, no se guardan.
export function coordenadas(lat, lng) {
  const a = Number(lat);
  const b = Number(lng);
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return null;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < -56 || a > -17 || b < -110 || b > -66) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 };
}
