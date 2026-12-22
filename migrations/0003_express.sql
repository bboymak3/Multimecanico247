-- multimecanico247 · migración 0003: Orden Express con fotos opcionales y link de seguimiento.
-- Solo agrega una columna a gp_ordenes (tabla propia de este sistema) y crea tablas nuevas gp_.

-- Link de seguimiento que recibe el cliente al pedir por Orden Express.
ALTER TABLE gp_ordenes ADD COLUMN token_seguimiento TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS gp_ordenes_token_uq ON gp_ordenes(token_seguimiento) WHERE token_seguimiento IS NOT NULL;

-- Fotos de cada orden. El archivo vive en R2; aquí solo se guarda su clave.
CREATE TABLE IF NOT EXISTS gp_fotos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  orden_id        INTEGER NOT NULL REFERENCES gp_ordenes(id),
  r2_key          TEXT NOT NULL UNIQUE,
  tipo            TEXT NOT NULL CHECK (tipo IN ('frontal', 'trasera', 'izquierda', 'derecha', 'tablero', 'otra')),
  content_type    TEXT NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
  bytes           INTEGER NOT NULL CHECK (bytes > 0),
  origen          TEXT NOT NULL DEFAULT 'express' CHECK (origen IN ('express', 'panel', 'tecnico')),
  subida_por      INTEGER REFERENCES gp_usuarios(id),
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_fotos_orden_idx ON gp_fotos(orden_id, id);

-- Registro de pedidos por Orden Express, para limitar abusos por IP y por celular.
CREATE TABLE IF NOT EXISTS gp_express_intentos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  ip              TEXT NOT NULL,
  telefono        TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_express_intentos_ip_idx ON gp_express_intentos(ip, creado_en);
CREATE INDEX IF NOT EXISTS gp_express_intentos_tel_idx ON gp_express_intentos(telefono, creado_en);
