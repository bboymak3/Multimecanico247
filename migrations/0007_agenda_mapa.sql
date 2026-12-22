-- multimecanico247 · migración 0007: calendario, eventos propios y mapa.
-- Solo agrega columnas a gp_ordenes (tabla propia de este sistema) y crea una tabla nueva gp_.

-- Tipo de servicio de la orden: taller, domicilio, inspeccion, urgencia u otro (se valida en la app).
ALTER TABLE gp_ordenes ADD COLUMN tipo_servicio TEXT;
-- Ubicación exacta: la del celular del técnico al cerrar la orden, o la que compartió el cliente en la Orden Express.
ALTER TABLE gp_ordenes ADD COLUMN lat REAL;
ALTER TABLE gp_ordenes ADD COLUMN lng REAL;
ALTER TABLE gp_ordenes ADD COLUMN ubicacion_origen TEXT;
ALTER TABLE gp_ordenes ADD COLUMN ubicacion_en TEXT;
CREATE INDEX IF NOT EXISTS gp_ordenes_fecha_prog ON gp_ordenes(negocio_id, fecha_programada);

-- Eventos de la agenda que no son órdenes: citas, días o horas bloqueadas, recordatorios.
CREATE TABLE IF NOT EXISTS gp_agenda (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  tecnico_id      INTEGER REFERENCES gp_usuarios(id),
  titulo          TEXT NOT NULL,
  tipo            TEXT NOT NULL DEFAULT 'otro' CHECK (tipo IN ('taller', 'domicilio', 'inspeccion', 'urgencia', 'bloqueo', 'otro')),
  inicio          TEXT NOT NULL,
  fin             TEXT,
  notas           TEXT,
  creado_por      INTEGER REFERENCES gp_usuarios(id),
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en  TEXT
);
CREATE INDEX IF NOT EXISTS gp_agenda_negocio_inicio ON gp_agenda(negocio_id, inicio);
