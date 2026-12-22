-- multimecanico247 · migración 0005: finanzas, liquidaciones de técnicos, adelantos y gastos.
-- Agrega columnas a tablas propias (gp_usuarios, gp_ordenes) y crea tablas nuevas gp_.

-- Comisión de cada técnico sobre la mano de obra (igual que en globalprov2: 40 % por defecto).
ALTER TABLE gp_usuarios ADD COLUMN comision_porcentaje REAL NOT NULL DEFAULT 40 CHECK (comision_porcentaje >= 0 AND comision_porcentaje <= 100);

-- Del monto final de la orden: repuestos (no dan comisión) y domicilio (100 % para el técnico).
ALTER TABLE gp_ordenes ADD COLUMN monto_repuestos INTEGER CHECK (monto_repuestos IS NULL OR monto_repuestos >= 0);
ALTER TABLE gp_ordenes ADD COLUMN monto_domicilio INTEGER CHECK (monto_domicilio IS NULL OR monto_domicilio >= 0);

-- Liquidación (pago) a un técnico por un grupo de órdenes, menos sus adelantos.
CREATE TABLE IF NOT EXISTS gp_liquidaciones (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id        INTEGER NOT NULL REFERENCES gp_negocios(id),
  tecnico_id        INTEGER NOT NULL REFERENCES gp_usuarios(id),
  porcentaje        REAL NOT NULL,
  total_base        INTEGER NOT NULL DEFAULT 0,
  total_comision    INTEGER NOT NULL DEFAULT 0,
  total_domicilio   INTEGER NOT NULL DEFAULT 0,
  total_adelantos   INTEGER NOT NULL DEFAULT 0,
  neto              INTEGER NOT NULL DEFAULT 0 CHECK (neto >= 0),
  metodo_pago       TEXT CHECK (metodo_pago IS NULL OR metodo_pago IN ('efectivo', 'transferencia', 'otro')),
  notas             TEXT,
  estado            TEXT NOT NULL DEFAULT 'pagada' CHECK (estado IN ('pagada', 'anulada')),
  creado_por        INTEGER REFERENCES gp_usuarios(id),
  creado_en         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  anulada_en        TEXT
);
CREATE INDEX IF NOT EXISTS gp_liquidaciones_tecnico_idx ON gp_liquidaciones(negocio_id, tecnico_id, id);

-- Órdenes incluidas en cada liquidación, con el cálculo que se usó.
CREATE TABLE IF NOT EXISTS gp_liquidacion_ordenes (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id        INTEGER NOT NULL REFERENCES gp_negocios(id),
  liquidacion_id    INTEGER NOT NULL REFERENCES gp_liquidaciones(id),
  orden_id          INTEGER NOT NULL REFERENCES gp_ordenes(id),
  activa            INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  monto_final       INTEGER NOT NULL DEFAULT 0,
  monto_repuestos   INTEGER NOT NULL DEFAULT 0,
  monto_domicilio   INTEGER NOT NULL DEFAULT 0,
  base              INTEGER NOT NULL DEFAULT 0,
  comision          INTEGER NOT NULL DEFAULT 0
);
-- Una orden solo puede estar en una liquidación vigente.
CREATE UNIQUE INDEX IF NOT EXISTS gp_liquidacion_ordenes_activa_uq ON gp_liquidacion_ordenes(orden_id) WHERE activa = 1;
CREATE INDEX IF NOT EXISTS gp_liquidacion_ordenes_liq_idx ON gp_liquidacion_ordenes(liquidacion_id);

-- Adelantos a técnicos: se descuentan en su próxima liquidación.
CREATE TABLE IF NOT EXISTS gp_adelantos (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id        INTEGER NOT NULL REFERENCES gp_negocios(id),
  tecnico_id        INTEGER NOT NULL REFERENCES gp_usuarios(id),
  monto             INTEGER NOT NULL CHECK (monto > 0),
  concepto          TEXT NOT NULL DEFAULT 'Adelanto',
  fecha             TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'descontado', 'anulado')),
  liquidacion_id    INTEGER REFERENCES gp_liquidaciones(id),
  origen_liquidacion_id INTEGER REFERENCES gp_liquidaciones(id),
  creado_por        INTEGER REFERENCES gp_usuarios(id),
  creado_en         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_adelantos_tecnico_idx ON gp_adelantos(negocio_id, tecnico_id, estado);

-- Gastos del negocio.
CREATE TABLE IF NOT EXISTS gp_gastos (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id        INTEGER NOT NULL REFERENCES gp_negocios(id),
  concepto          TEXT NOT NULL,
  categoria         TEXT NOT NULL DEFAULT 'otros'
                    CHECK (categoria IN ('combustible', 'repuestos', 'herramientas', 'arriendo', 'sueldos', 'servicios', 'publicidad', 'otros')),
  monto             INTEGER NOT NULL CHECK (monto > 0),
  fecha             TEXT NOT NULL,
  notas             TEXT,
  creado_por        INTEGER REFERENCES gp_usuarios(id),
  creado_en         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_gastos_fecha_idx ON gp_gastos(negocio_id, fecha);

-- Cierre como en globalprov2: valor base editable más ítems adicionales (nombre y precio).
-- El total final es la suma y queda como monto final de la orden, sin aprobación.
ALTER TABLE gp_ordenes ADD COLUMN monto_base INTEGER CHECK (monto_base IS NULL OR monto_base >= 0);
ALTER TABLE gp_ordenes ADD COLUMN pago_detalle TEXT;

CREATE TABLE IF NOT EXISTS gp_orden_items (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  orden_id        INTEGER NOT NULL REFERENCES gp_ordenes(id),
  concepto        TEXT NOT NULL,
  monto           INTEGER NOT NULL CHECK (monto >= 0),
  creado_por      INTEGER REFERENCES gp_usuarios(id),
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_orden_items_orden_idx ON gp_orden_items(orden_id, id);
