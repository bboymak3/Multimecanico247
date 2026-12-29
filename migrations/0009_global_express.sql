-- multimecanico247 · migración 0009: Solicitudes Express globales del directorio.
-- El cliente pide un servicio desde el sitio público (mecanico247.pages.dev o el
-- formulario del worker); todos los técnicos activos reciben una notificación push
-- en su Android y el primero que acepta se queda con la Orden Express de su negocio.
-- Solo crea tablas nuevas con prefijo gp_. No toca ninguna tabla existente.

CREATE TABLE IF NOT EXISTS gp_solicitudes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo          TEXT NOT NULL UNIQUE,          -- SOL-XXXXXX, para que el cliente siga su pedido
  patente         TEXT NOT NULL,
  marca           TEXT,
  modelo          TEXT,
  anio            INTEGER,
  nombre          TEXT,
  telefono        TEXT NOT NULL,                  -- +569XXXXXXXX
  email           TEXT,
  comuna          TEXT NOT NULL,
  direccion        TEXT NOT NULL,
  tipo_servicio    TEXT,                          -- texto corto (ej.: Grúa, Mecánico a domicilio)
  problema        TEXT,
  urgencia        INTEGER NOT NULL DEFAULT 0,     -- 0 normal, 1 urgente
  lat             REAL,
  lng             REAL,
  estado          TEXT NOT NULL DEFAULT 'recibida'
                  CHECK (estado IN ('recibida', 'notificada', 'aceptada', 'expirada', 'cancelada')),
  negocio_id      INTEGER REFERENCES gp_negocios(id),
  usuario_id      INTEGER REFERENCES gp_usuarios(id),   -- técnico que aceptó
  orden_id        INTEGER,                        -- gp_ordenes.id creada al aceptar (sin FK: evita dependencias cruzadas de migraciones)
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  notificada_en   TEXT,
  aceptada_en     TEXT,
  expira_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_solicitudes_patente_idx ON gp_solicitudes(patente, id DESC);
CREATE INDEX IF NOT EXISTS gp_solicitudes_estado_idx ON gp_solicitudes(estado, id DESC);

-- Historial de cada solicitud (creada, notificada, aceptada, expirada).
CREATE TABLE IF NOT EXISTS gp_solicitud_eventos (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  solicitud_id   INTEGER NOT NULL REFERENCES gp_solicitudes(id),
  evento         TEXT NOT NULL CHECK (evento IN ('creada', 'notificada', 'aceptada', 'expirada')),
  detalle        TEXT,
  usuario_id     INTEGER REFERENCES gp_usuarios(id),
  creado_en      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_solicitud_eventos_idx ON gp_solicitud_eventos(solicitud_id, id);

-- Límites anti-abuso de las solicitudes públicas: por IP y por teléfono en la última hora.
CREATE TABLE IF NOT EXISTS gp_solicitud_intentos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ip         TEXT NOT NULL,
  telefono    TEXT NOT NULL,
  creado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_solicitud_intentos_ip_idx ON gp_solicitud_intentos(ip, creado_en);
CREATE INDEX IF NOT EXISTS gp_solicitud_intentos_tel_idx ON gp_solicitud_intentos(telefono, creado_en);

-- Dispositivos con notificaciones push de cada usuario (Chrome/Edge de Android, iOS 16.4+, escritorio).
-- Un usuario puede tener varios teléfonos; se borra la suscripción cuando el navegador responde 404/410.
CREATE TABLE IF NOT EXISTS gp_push_subs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id   INTEGER NOT NULL REFERENCES gp_usuarios(id),
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,
  auth         TEXT NOT NULL,
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_push_subs_usuario_idx ON gp_push_subs(usuario_id);

-- Configuración global del push: las claves VAPID se generan una sola vez la primera
-- vez que se usan, para no invalidar las suscripciones en cada despliegue.
CREATE TABLE IF NOT EXISTS gp_push_config (
  clave  TEXT PRIMARY KEY,
  valor  TEXT NOT NULL
);
