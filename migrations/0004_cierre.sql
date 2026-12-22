-- multimecanico247 · migración 0004: fotos del trabajo y cierre de la orden por el técnico.
-- Solo agrega columnas a tablas propias de este sistema (gp_fotos y gp_ordenes).

-- Etapa de cada foto: las del cliente (Orden Express) y las del técnico antes, durante y después del trabajo.
ALTER TABLE gp_fotos ADD COLUMN etapa TEXT NOT NULL DEFAULT 'cliente' CHECK (etapa IN ('cliente', 'antes', 'durante', 'despues'));

-- Cierre del trabajo: notas, pago y montos. El monto que propone el técnico lo aprueba el dueño o un operador.
ALTER TABLE gp_ordenes ADD COLUMN cierre_notas TEXT;
ALTER TABLE gp_ordenes ADD COLUMN estado_pago TEXT CHECK (estado_pago IS NULL OR estado_pago IN ('pagado', 'parcial', 'pendiente'));
ALTER TABLE gp_ordenes ADD COLUMN metodo_pago TEXT CHECK (metodo_pago IS NULL OR metodo_pago IN ('efectivo', 'transferencia', 'tarjeta', 'otro'));
ALTER TABLE gp_ordenes ADD COLUMN monto_cobrado INTEGER CHECK (monto_cobrado IS NULL OR monto_cobrado >= 0);
ALTER TABLE gp_ordenes ADD COLUMN monto_propuesto INTEGER CHECK (monto_propuesto IS NULL OR monto_propuesto >= 0);
ALTER TABLE gp_ordenes ADD COLUMN propuesta_estado TEXT CHECK (propuesta_estado IS NULL OR propuesta_estado IN ('pendiente', 'aprobada', 'rechazada'));
ALTER TABLE gp_ordenes ADD COLUMN monto_final INTEGER CHECK (monto_final IS NULL OR monto_final >= 0);
ALTER TABLE gp_ordenes ADD COLUMN completada_en TEXT;
ALTER TABLE gp_ordenes ADD COLUMN completada_por INTEGER REFERENCES gp_usuarios(id);
