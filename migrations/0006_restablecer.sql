-- multimecanico247 · migración 0006: links de un solo uso para cambiar la contraseña.
-- Solo crea una tabla nueva gp_. Se guarda el hash del link, nunca el link ni una contraseña.
CREATE TABLE IF NOT EXISTS gp_restablecer (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL REFERENCES gp_usuarios(id),
  token_hash  TEXT NOT NULL UNIQUE,
  expira      TEXT NOT NULL,
  usado_en    TEXT,
  creado_por  INTEGER REFERENCES gp_usuarios(id),
  creado_en   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS gp_restablecer_usuario ON gp_restablecer(usuario_id);
