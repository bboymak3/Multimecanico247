# Multimecanico247 (sistema multi-negocio, nace del plan de globalprov2)

Cada técnico registra **su propio negocio** y recibe su panel, su app de técnicos y su link de Orden Express.
Corre en un Cloudflare Worker con la base D1 `generico_db` (todas las tablas con prefijo `gp_`).

Plan completo: ver el documento "Plan multi-negocio de globalprov2".

## Fase 1: acceso y equipo

- Administrador general (`/admin/`): crea invitaciones para que un técnico registre su negocio, y activa o suspende negocios.
- Registro solo con invitación (`/registro/?inv=…`): datos del negocio, link propio (`slug`) y datos del dueño.
- Panel del negocio (`/n/<slug>/`): sus tres links, el equipo (invitar técnicos u operadores, activar o desactivar, marcar quién cuenta como técnico) y los datos del negocio.
- Regla de asignación: 1 técnico activo → automática; 2 o más → manual; 0 → sin asignar (se usa desde la fase 2).
- Orden Express (`/n/<slug>/orden-express/`): pantalla inicial; el formulario para clientes llega en la fase 3.

## Fase 2: clientes, vehículos y órdenes

- Panel con pestañas **Órdenes**, **Clientes** y **Mi negocio**.
- Orden nueva: el cliente se reconoce por celular dentro del negocio (no se duplica) y el vehículo por patente (normalizada, única por negocio).
- Numeración correlativa por negocio, reservada de forma atómica (`gp_contadores`, `UNIQUE(negocio_id, numero)`).
- Regla de asignación aplicada al crear: 1 técnico activo → se asigna solo; 2 o más → queda en "Sin asignar" para elegir a mano.
- Estados con reglas en el servidor: Sin asignar → Pendiente de visita → En camino → En el lugar → En progreso → Completada → Cerrada, más Cancelada (con motivo). El técnico solo avanza sus propias órdenes hasta Completada; cerrar y cancelar es del dueño u operador.
- Historial de cada orden en `gp_orden_eventos`: creación, asignaciones, cambios de estado, ediciones y notas.
- App de técnicos (`/n/<slug>/tecnicos/`): sus órdenes, el detalle, llamar, WhatsApp, cómo llegar, cambiar estado y agregar notas. Las fotos y el cierre llegan en la fase 4.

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
migrations/0002_nucleo.sql   tablas gp_ de clientes, vehículos, contadores, órdenes y eventos de orden
src/index.js                 rutas de la API y de las pantallas
src/lib/                     http, contraseñas, sesiones y validaciones (RUT, celular chileno, link)
src/routes/                  auth, registro, invitaciones, negocio, admin, clientes, ordenes
public/_p/                   pantallas (solo se sirven a través de las rutas del Worker)
public/static/               CSS y JS de las pantallas
test/e2e.mjs                 prueba de punta a punta de la fase 1 contra wrangler dev
test/e2e-fase2.mjs           prueba de punta a punta de clientes, vehículos y órdenes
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
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase2.mjs
```

## Despliegue

Las migraciones se registran en la tabla `gp_d1_migrations` (no en `d1_migrations`, que ya usa otro proyecto en `generico_db`).

```sh
npx wrangler d1 migrations apply DB --remote   # solo si hay migraciones nuevas
npx wrangler deploy
```

También se puede conectar este repositorio en Cloudflare (Workers & Pages → Create → Import a repository) con el comando de despliegue `npx wrangler deploy`. El Worker se llama `multimecanico247`.
