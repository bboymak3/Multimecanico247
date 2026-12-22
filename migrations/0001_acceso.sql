-- globalprov2 multi-negocio · migración 0001: negocios, usuarios, sesiones, invitaciones
-- Todas las tablas usan el prefijo gp_ porque generico_db es compartida con otros proyectos.
-- Fechas en ISO 8601 UTC (texto).

CREATE TABLE IF NOT EXISTS gp_negocios (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT NOT NULL UNIQUE,
  nombre          TEXT NOT NULL,
  rut             TEXT,
  telefono        TEXT,
  email           TEXT,
  direccion       TEXT,
  comuna          TEXT,
  whatsapp        TEXT,
  color_primario  TEXT NOT NULL DEFAULT '#a80000',
  logo_r2_key     TEXT,
  estado          TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'suspendido')),
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS gp_usuarios (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER REFERENCES gp_negocios(id),
  nombre          TEXT NOT NULL,
  telefono        TEXT,
  email           TEXT,
  password_hash   TEXT NOT NULL,
  rol             TEXT NOT NULL CHECK (rol IN ('superadmin', 'dueno', 'operador', 'tecnico')),
  es_tecnico      INTEGER NOT NULL DEFAULT 0 CHECK (es_tecnico IN (0, 1)),
  activo          INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  ultimo_login    TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (telefono IS NOT NULL OR email IS NOT NULL),
  CHECK ((rol = 'superadmin' AND negocio_id IS NULL) OR (rol <> 'superadmin' AND negocio_id IS NOT NULL))
);
-- Un teléfono o email identifica a una sola persona en todo el sistema (se usa para iniciar sesión).
CREATE UNIQUE INDEX IF NOT EXISTS gp_usuarios_telefono_uq ON gp_usuarios(telefono) WHERE telefono IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS gp_usuarios_email_uq ON gp_usuarios(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS gp_usuarios_negocio_idx ON gp_usuarios(negocio_id, activo);

CREATE TABLE IF NOT EXISTS gp_sesiones (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash      TEXT NOT NULL UNIQUE,
  usuario_id      INTEGER NOT NULL REFERENCES gp_usuarios(id),
  negocio_id      INTEGER REFERENCES gp_negocios(id),
  expira          TEXT NOT NULL,
  ip              TEXT,
  user_agent      TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_sesiones_usuario_idx ON gp_sesiones(usuario_id);
CREATE INDEX IF NOT EXISTS gp_sesiones_expira_idx ON gp_sesiones(expira);

CREATE TABLE IF NOT EXISTS gp_intentos_login (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  clave           TEXT NOT NULL,
  ip              TEXT,
  exito           INTEGER NOT NULL DEFAULT 0,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_intentos_clave_idx ON gp_intentos_login(clave, creado_en);
CREATE INDEX IF NOT EXISTS gp_intentos_ip_idx ON gp_intentos_login(ip, creado_en);

-- Invitaciones de un solo uso. Solo se guarda el hash del token.
--   superadmin: crea el acceso de administrador general (solo se inserta directo en la base)
--   negocio:    la crea el administrador general para que un técnico registre su negocio
--   usuario:    la crea el dueño para sumar un técnico u operador a su negocio
CREATE TABLE IF NOT EXISTS gp_invitaciones (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash      TEXT NOT NULL UNIQUE,
  tipo            TEXT NOT NULL CHECK (tipo IN ('superadmin', 'negocio', 'usuario')),
  negocio_id      INTEGER REFERENCES gp_negocios(id),
  rol             TEXT CHECK (rol IS NULL OR rol IN ('operador', 'tecnico')),
  nota            TEXT,
  creado_por      INTEGER REFERENCES gp_usuarios(id),
  expira          TEXT NOT NULL,
  usada_en        TEXT,
  usada_por       INTEGER REFERENCES gp_usuarios(id),
  revocada_en     TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((tipo = 'usuario' AND negocio_id IS NOT NULL AND rol IS NOT NULL) OR (tipo <> 'usuario'))
);
CREATE INDEX IF NOT EXISTS gp_invitaciones_negocio_idx ON gp_invitaciones(negocio_id);

-- Configuración por negocio (clave/valor). Ej.: dueno_cuenta_como_tecnico.
CREATE TABLE IF NOT EXISTS gp_config (
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  clave           TEXT NOT NULL,
  valor           TEXT,
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (negocio_id, clave)
);

-- Registro de acciones sensibles (quién hizo qué).
CREATE TABLE IF NOT EXISTS gp_auditoria (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  negocio_id      INTEGER,
  usuario_id      INTEGER,
  accion          TEXT NOT NULL,
  detalle         TEXT,
  ip              TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_auditoria_negocio_idx ON gp_auditoria(negocio_id, id);
