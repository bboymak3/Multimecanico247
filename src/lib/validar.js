// Validaciones del servidor. Devuelven el valor normalizado o lanzan HttpError(400).
import { HttpError } from './http.js';

function texto(v, campo, { min = 1, max = 120, opcional = false } = {}) {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (opcional) return null;
    throw new HttpError(400, `Falta ${campo}.`, { campo });
  }
  if (typeof v !== 'string') throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < min || s.length > max) {
    throw new HttpError(400, `${campo} debe tener entre ${min} y ${max} caracteres.`, { campo });
  }
  return s;
}

export const validar = {
  texto,

  // TelÃ©fono mÃ³vil chileno: se guarda como +569XXXXXXXX.
  telefono(v, campo = 'telÃ©fono', { opcional = false } = {}) {
    if (v === undefined || v === null || String(v).trim() === '') {
      if (opcional) return null;
      throw new HttpError(400, `Falta ${campo}.`, { campo });
    }
    let d = String(v).replace(/[^\d]/g, '');
    if (d.length === 8) d = '9' + d; // faltaba el 9 inicial
    if (d.length === 10 && d.startsWith('09')) d = '56' + d.slice(1); // 09xxxxxxxx
    if (d.length === 9 && d.startsWith('9')) d = '56' + d; // 9xxxxxxxx
    if (!/^569\d{8}$/.test(d)) {
      throw new HttpError(400, `${campo} debe ser un celular chileno, por ejemplo 9 1234 5678.`, { campo });
    }
    return '+' + d;
  },

  email(v, campo = 'email', { opcional = false } = {}) {
    if (v === undefined || v === null || String(v).trim() === '') {
      if (opcional) return null;
      throw new HttpError(400, `Falta ${campo}.`, { campo });
    }
    const s = String(v).trim().toLowerCase();
    if (s.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) {
      throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    }
    return s;
  },

  // RUT chileno con dÃ­gito verificador (mÃ³dulo 11). Se guarda como 12345678-K.
  rut(v, campo = 'RUT', { opcional = true } = {}) {
    if (v === undefined || v === null || String(v).trim() === '') {
      if (opcional) return null;
      throw new HttpError(400, `Falta ${campo}.`, { campo });
    }
    const limpio = String(v).toUpperCase().replace(/[^0-9K]/g, '');
    if (limpio.length < 2 || limpio.length > 9) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    const cuerpo = limpio.slice(0, -1);
    const dv = limpio.slice(-1);
    if (!/^\d+$/.test(cuerpo)) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    let suma = 0;
    let mul = 2;
    for (let i = cuerpo.length - 1; i >= 0; i--) {
      suma += Number(cuerpo[i]) * mul;
      mul = mul === 7 ? 2 : mul + 1;
    }
    const resto = 11 - (suma % 11);
    const esperado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
    if (dv !== esperado) throw new HttpError(400, `${campo} no es vÃ¡lido (dÃ­gito verificador).`, { campo });
    return `${Number(cuerpo)}-${dv}`;
  },

  slug(v) {
    const s = String(v || '').trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(s) || s.includes('--')) {
      throw new HttpError(400, 'El link debe tener de 3 a 40 letras minÃºsculas, nÃºmeros o guiones.', { campo: 'slug' });
    }
    if (SLUGS_RESERVADOS.has(s)) throw new HttpError(400, 'Ese link estÃ¡ reservado. Elige otro.', { campo: 'slug' });
    return s;
  },

  password(v) {
    if (typeof v !== 'string' || v.length < 8 || v.length > 128) {
      throw new HttpError(400, 'La contraseÃ±a debe tener entre 8 y 128 caracteres.', { campo: 'password' });
    }
    if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) {
      throw new HttpError(400, 'La contraseÃ±a debe tener letras y nÃºmeros.', { campo: 'password' });
    }
    return v;
  },

  color(v) {
    if (v === undefined || v === null || v === '') return null;
    if (!/^#[0-9a-fA-F]{6}$/.test(String(v))) throw new HttpError(400, 'El color no es vÃ¡lido.', { campo: 'color_primario' });
    return String(v).toLowerCase();
  },

  enumeracion(v, permitidos, campo) {
    if (!permitidos.includes(v)) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    return v;
  },

  entero(v, campo) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    return n;
  },

  // Patente: letras y nÃºmeros, sin espacios ni guiones, en mayÃºsculas (ej. ABCD12 o AB1234).
  patente(v, campo = 'la patente', { opcional = false } = {}) {
    if (v === undefined || v === null || String(v).trim() === '') {
      if (opcional) return null;
      throw new HttpError(400, `Falta ${campo}.`, { campo: 'patente' });
    }
    const s = String(v).toUpperCase().replace(/[\s.Â·-]/g, '');
    if (!/^[A-Z0-9]{4,8}$/.test(s)) throw new HttpError(400, `${campo} debe tener de 4 a 8 letras o nÃºmeros.`, { campo: 'patente' });
    return s;
  },

  anio(v) {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const n = Number(v);
    const max = new Date().getUTCFullYear() + 1;
    if (!Number.isInteger(n) || n < 1950 || n > max) throw new HttpError(400, `El aÃ±o debe estar entre 1950 y ${max}.`, { campo: 'anio' });
    return n;
  },

  // Monto en pesos chilenos, sin decimales.
  monto(v, campo = 'el monto') {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/[$.\s]/g, ''));
    if (!Number.isInteger(n) || n < 0 || n > 100000000) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo: 'monto_estimado' });
    return n;
  },

  // Fecha y hora local sin zona (AAAA-MM-DDTHH:MM) o solo fecha (AAAA-MM-DD).
  fechaHora(v, campo = 'la fecha') {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    const s = String(v).trim();
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(s) || Number.isNaN(Date.parse(s.length === 10 ? s : s + ':00Z'))) {
      throw new HttpError(400, `${campo} no es vÃ¡lida.`, { campo: 'fecha_programada' });
    }
    return s;
  },

  idOpcional(v, campo) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${campo} no es vÃ¡lido.`, { campo });
    return n;
  },
};

export const SLUGS_RESERVADOS = new Set([
  'admin', 'api', 'login', 'logout', 'registro', 'n', 'o', 'app', 'www', 'static', 'assets',
  'panel', 'tecnicos', 'orden-express', 'soporte', 'ayuda', 'globalprov2', 'multimecanico247', 'superadmin',
]);

// Sugerencia de link a partir del nombre del negocio.
export function sugerirSlug(nombre) {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

