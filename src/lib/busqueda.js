// Términos de búsqueda compartidos por las listas de órdenes y clientes.
// Un mismo texto sirve para buscar por nombre, número de orden, celular (3 dígitos o más) o patente (3 caracteres o más).
export function terminos(texto) {
  const q = String(texto || '').trim().slice(0, 60);
  const digitos = q.replace(/\D/g, '');
  const patente = q.toUpperCase().replace(/[\s.·-]/g, '');
  return {
    q,
    numero: /^#?\d{1,7}$/.test(q) ? Number(q.replace('#', '')) : -1,
    digitos: digitos.length >= 3 ? digitos : '',
    patente: patente.length >= 3 ? patente : '',
  };
}

// Condición SQL para órdenes (alias o, c, v) y sus parámetros.
export function filtroOrdenes(t) {
  return {
    sql: "(o.numero = ? OR instr(lower(c.nombre), lower(?)) > 0 OR (? <> '' AND instr(c.telefono, ?) > 0) OR (? <> '' AND instr(v.patente, ?) > 0))",
    args: [t.numero, t.q, t.digitos, t.digitos, t.patente, t.patente],
  };
}

// Condición SQL para clientes (alias c) y sus parámetros.
export function filtroClientes(t) {
  return {
    sql: `(? = '' OR instr(lower(c.nombre), lower(?)) > 0 OR (? <> '' AND instr(c.telefono, ?) > 0)
           OR (? <> '' AND EXISTS (SELECT 1 FROM gp_vehiculos v WHERE v.cliente_id = c.id AND instr(v.patente, ?) > 0)))`,
    args: [t.q, t.q, t.digitos, t.digitos, t.patente, t.patente],
  };
}
