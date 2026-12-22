# Multimecanico247 (sistema multi-negocio, nace del plan de globalprov2)

Cada técnico registra **su propio negocio** y recibe su panel, su app de técnicos y su link de Orden Express.
Corre en un Cloudflare Worker con la base D1 `generico_db` (todas las tablas con prefijo `gp_`).

Plan completo: ver el documento "Plan multi-negocio de globalprov2".

## Fase 1 (este código)

- Administrador general (`/admin/`): crea invitaciones para que un técnico registre su negocio, y activa o suspende negocios.
- Registro solo con invitación (`/registro/?inv=…`): datos del negocio, link propio (`slug`) y datos del dueño.
- Panel del negocio (`/n/<slug>/`): sus tres links, el equipo (invitar técnicos u operadores, activar o desactivar, marcar quién cuenta como técnico) y los datos del negocio.
- Regla de asignación: 1 técnico activo → automática; 2 o más → manual; 0 → sin asignar (se usa desde la fase 2).
- App de técnicos (`/n/<slug>/tecnicos/`) y Orden Express (`/n/<slug>/orden-express/`): pantallas iniciales; las órdenes llegan en las fases 2 a 4.

### Seguridad

- Contraseñas con PBKDF2-SHA256 (100.000 iteraciones, sal por usuario). Sin cuentas por defecto.
- Sesión en cookie `HttpOnly; Secure; SameSite=Lax`, token aleatorio de 32 bytes guardado solo como hash, vence en 7 días.
- Toda escritura exige el mismo origen (protección CSRF). CSP estricta, sin scripts en línea.
- El negocio de cada consulta sale de la sesión, nunca del navegador. Un dueño no puede ver ni tocar otro negocio.
- Bloqueo tras 5 intentos fallidos por cuenta (o 20 por IP) en 15 minutos. Límite de 10 registros por hora por IP.
- Invitaciones de un solo uso, con vencimiento, guardadas como hash.
- Sin `ALTER TABLE` en el código: el esquema cambia solo con migraciones versionadas.

## Estructura

```
migrations/0001_acceso.sql   tablas gp_ de negocios, usuarios, sesiones, invitaciones, config y auditoría
src/index.js                 rutas de la API y de las pantallas
src/lib/                     http, contraseñas, sesiones y validaciones (RUT, celular chileno, link)
src/routes/                  auth, registro, invitaciones, negocio, admin
public/_p/                   pantallas (solo se sirven a través de las rutas del Worker)
public/static/               CSS y JS de las pantallas
test/e2e.mjs                 prueba de punta a punta contra wrangler dev
```

## Desarrollo local

```sh
npm install
npx wrangler d1 migrations apply DB --local
npx wrangler dev
```

Para probar se necesita una invitación de administrador general en la base local (se inserta su hash en `gp_invitaciones` con `tipo = 'superadmin'`). Luego:

```sh
BASE=http://127.0.0.1:8787 SA_TOKEN=<token> node test/e2e.mjs
```

## Despliegue

Las migraciones se registran en la tabla `gp_d1_migrations` (no en `d1_migrations`, que ya usa otro proyecto en `generico_db`).

```sh
npx wrangler d1 migrations apply DB --remote   # solo si hay migraciones nuevas
npx wrangler deploy
```

También se puede conectar este repositorio en Cloudflare (Workers & Pages → Create → Import a repository) con el comando de despliegue `npx wrangler deploy`. El Worker se llama `multimecanico247`.
