-- "Entrar como el dueño": el administrador general abre el panel de un negocio sin la contraseña del dueño.
-- Cada entrada queda aquí; cada cambio hecho durante la vista queda en gp_auditoria (accion 'vista.accion').
-- Solo agrega una tabla nueva; no toca nada existente.
CREATE TABLE IF NOT EXISTS gp_vista_dueno (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash      TEXT NOT NULL UNIQUE,
  superadmin_id   INTEGER NOT NULL REFERENCES gp_usuarios(id),
  negocio_id      INTEGER NOT NULL REFERENCES gp_negocios(id),
  usuario_id      INTEGER NOT NULL REFERENCES gp_usuarios(id),
  expira          TEXT NOT NULL,
  ip              TEXT,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  terminado_en    TEXT
);
CREATE INDEX IF NOT EXISTS gp_vista_dueno_admin_idx ON gp_vista_dueno(superadmin_id, terminado_en);
