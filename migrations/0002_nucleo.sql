-- multimecanico247 · migración 0002: clientes, vehículos, órdenes con estados y numeración.
-- Solo crea tablas nuevas con prefijo gp_. No toca ninguna tabla existente.

CREATE TABLE IF NOT EXISTS gp_clientes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  nombre          TEXT NOT NULL,
  telefono        TEXT NOT NULL,
  email           TEXT,
  rut             TEXT,
  direccion       TEXT,
  comuna          TEXT,
  notas           TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (negocio_id, telefono)
);
CREATE INDEX IF NOT EXISTS gp_clientes_nombre_idx ON gp_clientes(negocio_id, nombre);

CREATE TABLE IF NOT EXISTS gp_vehiculos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  cliente_id      INTEGER NOT NULL REFERENCES gp_clientes(id),
  patente         TEXT NOT NULL,
  marca           TEXT,
  modelo          TEXT,
  anio            INTEGER,
  color           TEXT,
  notas           TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (negocio_id, patente)
);
CREATE INDEX IF NOT EXISTS gp_vehiculos_cliente_idx ON gp_vehiculos(cliente_id);

-- Siguiente número de orden por negocio, actualizado de forma atómica.
CREATE TABLE IF NOT EXISTS gp_contadores (
  negocio_id      INTEGER PRIMARY KEY REFERENCES gp_negocios(id),
  ultimo_numero   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gp_ordenes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id        INTEGER NOT NULL REFERENCES gp_negocios(id),
  numero            INTEGER NOT NULL,
  cliente_id        INTEGER NOT NULL REFERENCES gp_clientes(id),
  vehiculo_id       INTEGER REFERENCES gp_vehiculos(id),
  tecnico_id        INTEGER REFERENCES gp_usuarios(id),
  estado            TEXT NOT NULL DEFAULT 'recibida'
                    CHECK (estado IN ('recibida', 'asignada', 'en_camino', 'en_sitio', 'en_progreso', 'completada', 'cerrada', 'cancelada')),
  origen            TEXT NOT NULL DEFAULT 'panel' CHECK (origen IN ('panel', 'express')),
  problema          TEXT NOT NULL,
  direccion         TEXT,
  comuna            TEXT,
  fecha_programada  TEXT,
  monto_estimado    INTEGER CHECK (monto_estimado IS NULL OR monto_estimado >= 0),
  notas             TEXT,
  creado_por        INTEGER REFERENCES gp_usuarios(id),
  creado_en         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  cerrada_en        TEXT,
  UNIQUE (negocio_id, numero),
  CHECK (estado IN ('recibida', 'cancelada') OR tecnico_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS gp_ordenes_estado_idx ON gp_ordenes(negocio_id, estado, id);
CREATE INDEX IF NOT EXISTS gp_ordenes_tecnico_idx ON gp_ordenes(negocio_id, tecnico_id, estado);
CREATE INDEX IF NOT EXISTS gp_ordenes_cliente_idx ON gp_ordenes(cliente_id);

-- Historial de cada orden: creación, cambios de estado, asignaciones, notas y ediciones.
CREATE TABLE IF NOT EXISTS gp_orden_eventos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  orden_id        INTEGER NOT NULL REFERENCES gp_ordenes(id),
  usuario_id      INTEGER REFERENCES gp_usuarios(id),
  tipo            TEXT NOT NULL CHECK (tipo IN ('creada', 'estado', 'asignada', 'nota', 'edicion')),
  de_estado       TEXT,
  a_estado        TEXT,
  detalle         TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_orden_eventos_orden_idx ON gp_orden_eventos(orden_id, id);
