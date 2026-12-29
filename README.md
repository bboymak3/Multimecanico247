# Multimecanico247 (sistema multi-negocio, nace del plan de globalprov2)

Cada técnico registra **su propio negocio** y recibe su panel, su app de técnicos y su link de Orden Express.
Corre en un Cloudflare Worker con la base D1 `generico_db` (todas las tablas con prefijo `gp_`).

Plan completo: ver el documento "Plan multi-negocio de globalprov2".

## Fase 1: acceso y equipo

- Administrador general (`/admin/`): crea invitaciones para que un técnico registre su negocio, y activa o suspende negocios.
- Registro solo con invitación (`/registro/?inv=…`): datos del negocio, link propio (`slug`) y datos del dueño.
- Panel del negocio (`/n/<slug>/`): sus tres links, el equipo (invitar técnicos u operadores, activar o desactivar, marcar quién cuenta como técnico) y los datos del negocio.
- Regla de asignación: 1 técnico activo → automática; 2 o más → manual; 0 → sin asignar (se usa desde la fase 2).

## Fase 2: clientes, vehículos y órdenes

- Panel con pestañas **Órdenes**, **Clientes** y **Mi negocio**.
- Orden nueva: la patente identifica al cliente; si ya existe, se completan el vehículo y su dueño. Con el celular de otra persona, el vehículo pasa al nuevo dueño. Los clientes no se duplican (celular único por negocio) y la patente se normaliza y es única por negocio.
- Numeración correlativa por negocio, reservada de forma atómica (`gp_contadores`, `UNIQUE(negocio_id, numero)`).
- Regla de asignación aplicada al crear: 1 técnico activo → se asigna solo; 2 o más → queda en "Sin asignar" para elegir a mano.
- Estados simples: Sin asignar → Asignada → Completada, más Cancelada (con motivo). El técnico ve sus órdenes asignadas y tiene un solo botón, "Completar orden", que pide el monto final y las fotos. Las órdenes viejas en estados anteriores (en camino, en el lugar, en progreso) se muestran como Asignada y se pueden completar; sus datos no se cambian.
- Historial de cada orden en `gp_orden_eventos`: creación, asignaciones, cambios de estado, ediciones y notas.
- App de técnicos (`/n/<slug>/tecnicos/`): sus órdenes, el detalle, llamar, WhatsApp, cómo llegar, cambiar estado y agregar notas.

### Seguridad

- Contraseñas con PBKDF2-SHA256 (100.000 iteraciones, sal por usuario). Sin cuentas por defecto.
- Sesión en cookie `HttpOnly; Secure; SameSite=Lax`, token aleatorio de 32 bytes guardado solo como hash, vence en 7 días.
- Toda escritura exige el mismo origen (protección CSRF). CSP estricta, sin scripts en línea.
- El negocio de cada consulta sale de la sesión, nunca del navegador. Un dueño no puede ver ni tocar otro negocio.
- Bloqueo tras 5 intentos fallidos por cuenta (o 20 por IP) en 15 minutos. Límite de 10 registros por hora por IP.
- Invitaciones de un solo uso, con vencimiento, guardadas como hash.
- Sin `ALTER TABLE` en el código: el esquema cambia solo con migraciones versionadas.

## Fase 3: Orden Express

- Link público de cada negocio (`/n/<slug>/orden-express/`), con su nombre y color.
- Obligatorios: patente, marca, modelo, año, dirección, comuna y celular. Opcionales: nombre, email, problema, fecha deseada y fotos.
- Fotos opcionales con casillas guiadas (frente, atrás, lados y tablero) y otras libres: hasta 8, comprimidas en el teléfono a WebP o JPEG, 2 MB como máximo. El servidor revisa el tipo real del archivo y las guarda en el bucket R2 privado `multimecanico247-fotos` (binding `FOTOS`); en D1 solo queda la clave.
- Las fotos se ven en el panel y en la app de técnicos (`/api/v1/fotos/:id`), solo con sesión del negocio; el técnico solo ve las de sus órdenes.
- La respuesta al cliente trae solo el número y su link de seguimiento (`/n/<slug>/seguimiento/<token>/`), que muestra estado, patente, fecha y el nombre del técnico, sin celular ni dirección.
- Un pedido anónimo no cambia el dueño ni los datos de un vehículo que ya existe: queda un aviso en el historial.
- Contra abuso: mismo origen, campo trampa para robots, 3 pedidos por celular y 10 por IP por hora.

## Fase 4: fotos del trabajo y cierre (como en globalprov2)

- El técnico sube fotos del trabajo con **Tomar foto** o **Galería (varias fotos)**, comprimidas en el teléfono (máx. 30 por orden). El dueño u operador también puede subirlas desde el panel. Las fotos son opcionales.
- **Cerrar la orden** (desde En el lugar, En progreso o Completada): valor del servicio editable, costos adicionales con nombre y precio (botón +), fotos, notas de cierre obligatorias y si el cliente pagó (Sí con su método, o No con el motivo). El **total final** es el valor más los ítems y queda como monto final de la orden, sin aprobación. La orden queda Cerrada.
- Migraciones 0004 y 0005: etapa de las fotos, datos del cierre, valor base, detalle del pago e ítems (`gp_orden_items`).

## Fase 5: finanzas y liquidaciones

- Pestaña **Finanzas** del panel (solo el dueño), con la regla de globalprov2: el técnico gana su comisión (40 % por defecto, editable por técnico en Equipo) sobre la mano de obra, es decir, el total menos repuestos y domicilio; el domicilio es 100 % para él; los repuestos no dan comisión. Si el dueño es el único técnico activo, trabaja solo: su comisión es 100 % automáticamente y no se resta de la utilidad, porque es su propia ganancia. Al sumar otro técnico activo vuelve la comisión guardada de cada uno.
- **Resumen del mes:** ingresos, cobrado, lo que falta cobrar, pago a técnicos, repuestos, gastos y utilidad estimada, más el detalle por técnico.
- **Por pagar:** las órdenes terminadas sin liquidar de cada técnico, para marcar cuáles pagar. Al registrar el pago se descuentan sus adelantos; si los adelantos superan lo ganado, se paga 0 y el saldo queda como adelanto pendiente. Un pago se puede anular y sus órdenes y adelantos vuelven a quedar pendientes. Una orden pagada no se paga dos veces ni cambia sus montos.
- **Adelantos** y **gastos** del negocio por categoría.
- En la app de técnicos, **Mis ganancias**: lo que tiene por cobrar, sus adelantos y los pagos recibidos.
- Migración 0005: comisión en `gp_usuarios`, repuestos y domicilio en `gp_ordenes`, y `gp_liquidaciones`, `gp_liquidacion_ordenes`, `gp_adelantos`, `gp_gastos`.

## Fase 6: mensajes de WhatsApp ya escritos

- En el detalle de cada orden hay botones verdes que abren WhatsApp (wa.me) con el mensaje escrito. Nada se envía solo: la persona lo revisa y toca Enviar desde su propio WhatsApp.
- **Al cliente:** orden recibida, técnico en camino y trabajo terminado con el total, cada uno con el link de seguimiento de la orden. Las órdenes creadas desde el panel reciben su link la primera vez que se abren.
- **Al técnico:** aviso de orden nueva con patente, vehículo, dirección, comuna, problema y el link a su app.
- **Recordatorio de pago:** en las órdenes terminadas sin pagar, y en la lista **Por cobrar a los clientes** de Finanzas.
- El técnico ve en su app los mensajes al cliente de sus órdenes (aviso de que va en camino y trabajo terminado). Sin migración: usa el link de seguimiento de la fase 3.

## Vista general del administrador

- En `/admin/`, el administrador general ve **todas las órdenes** de todos los negocios, con filtro por negocio, por técnico y por estado, y búsqueda por patente, número, cliente o celular. También ve **todos los clientes** con su negocio. Es solo para mirar: cada negocio atiende sus órdenes desde su propio panel.
- En el panel de cada negocio, la bandeja de órdenes tiene un **filtro por técnico**.
- La lista de negocios muestra los links de cada uno (panel, app de técnicos y Orden Express) con botón para copiar. Las contraseñas nunca se muestran: se guardan cifradas.
- También muestra con qué celular o email entra el dueño y el botón **Link para cambiar contraseña**: crea un link de un solo uso que vence en 2 horas, donde el dueño elige su contraseña nueva. Al usarlo se cierran sus sesiones abiertas. Migración 0006: tabla `gp_restablecer` (solo guarda el hash del link).

## Fase 7: agenda, eventos y mapa

- **Tipo de servicio** en cada orden: Taller, Domicilio, Inspección, Urgencia u Otro (las de Orden Express quedan como Domicilio). Da el color en la agenda.
- **Agenda** (pestaña del panel): órdenes con fecha programada y eventos propios, en vistas Mes, Semana, Día y Lista, con filtros por técnico, tipo y estado. En el computador se arrastra una orden o un evento a otro día; en el celular se cambia la fecha desde la orden o el evento.
- **Eventos propios** (dueño u operador): citas, días bloqueados o recordatorios, para un técnico o para todo el equipo (tabla `gp_agenda`).
- **Mapa** (pestaña del panel): órdenes del rango de fechas con filtros por comuna, estado y técnico. Las que tienen punto GPS salen en su punto; las demás, en el centro de su comuna con el número de órdenes, como en globalprov2. Usa Leaflet alojado en `/static/vendor` y teselas de OpenStreetMap; no se envía ninguna dirección a servicios externos ni hay costo.
- **GPS al cerrar la orden:** si cierra el técnico asignado, la app guarda la ubicación de su celular (si da permiso; si no, se cierra igual). En la Orden Express el cliente puede compartir su ubicación, opcional.
- **Administrador general:** agenda y mapa de todos los negocios con filtro por negocio y técnico, solo para mirar.
- **App de técnicos:** "Mi agenda" con sus órdenes con fecha y los eventos suyos o de todo el equipo.
- Migración 0007: columnas `tipo_servicio`, `lat`, `lng`, `ubicacion_origen` y `ubicacion_en` en `gp_ordenes`, y la tabla `gp_agenda`.

## Estructura

```
migrations/0001_acceso.sql   tablas gp_ de negocios, usuarios, sesiones, invitaciones, config y auditoría
migrations/0002_nucleo.sql   tablas gp_ de clientes, vehículos, contadores, órdenes y eventos de orden
migrations/0003_express.sql  link de seguimiento, fotos (gp_fotos) y límites de la Orden Express
migrations/0004_cierre.sql   etapa de las fotos y datos del cierre del trabajo
migrations/0005_finanzas.sql comisiones, liquidaciones, adelantos, gastos e ítems del cierre
migrations/0006_restablecer.sql links de un solo uso para cambiar la contraseña
migrations/0007_agenda_mapa.sql tipo de servicio, ubicación GPS y eventos de la agenda
src/index.js                 rutas de la API y de las pantallas
src/lib/                     http, contraseñas, sesiones y validaciones (RUT, celular chileno, link)
src/routes/                  auth, registro, invitaciones, negocio, admin, clientes, ordenes, express, trabajo, finanzas
public/_p/                   pantallas (solo se sirven a través de las rutas del Worker)
public/static/               CSS y JS de las pantallas
test/e2e.mjs                 prueba de punta a punta de la fase 1 contra wrangler dev
test/e2e-fase2.mjs           prueba de punta a punta de clientes, vehículos y órdenes
test/e2e-fase3.mjs           prueba de punta a punta de la Orden Express, fotos y seguimiento
test/e2e-fase4.mjs           prueba de punta a punta de las fotos del trabajo y el cierre
test/e2e-fase5.mjs           prueba de punta a punta de finanzas, liquidaciones, adelantos y gastos
test/e2e-fase6.mjs           prueba de punta a punta de los mensajes de WhatsApp
test/e2e-admin-vista.mjs     prueba de la vista general del administrador, el filtro por técnico y las rutas internas
test/e2e-fase7.mjs           prueba de punta a punta de la agenda, los eventos, el mapa y el GPS al cerrar
public/static/vendor/        Leaflet 1.9.4 (licencia BSD-2, ver leaflet-LICENSE.txt)
src/lib/busqueda.js          búsqueda por nombre, número, celular o patente compartida por las listas
src/lib/mensajes.js          textos de los mensajes de WhatsApp ya escritos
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
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase3.mjs
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase4.mjs
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase5.mjs
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase6.mjs
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-admin-vista.mjs
BASE=http://127.0.0.1:8787 SA_TOKEN=<otro token> node test/e2e-fase7.mjs
```

## Despliegue

Las migraciones se registran en la tabla `gp_d1_migrations` (no en `d1_migrations`, que ya usa otro proyecto en `generico_db`).

```sh
npx wrangler d1 migrations apply DB --remote   # solo si hay migraciones nuevas
npx wrangler deploy
```

También se puede conectar este repositorio en Cloudflare (Workers & Pages → Create → Import a repository) con el comando de despliegue `npx wrangler deploy`. El Worker se llama `multimecanico247`.

## Diseño

- Estilo inspirado en iOS para el administrador general, el panel del dueño y la app de técnicos: fondo gris claro, tarjetas blancas redondeadas, botones grandes, pestañas tipo control segmentado y barra superior translúcida. Todo en `public/static/app.css`, sin fuentes ni scripts externos (respeta la CSP).

## Resumen del día, tablero y entrar como el dueño

- **Panel del dueño:** abre en Inicio, un resumen del día en cuadros grandes: órdenes de hoy, sin asignar, asignadas, por cobrar y ganancia del mes (solo el dueño), técnico del mes y la lista "Para hoy". Endpoint `GET /api/v1/negocio/hoy`.
- **Admin general:** tablero de todos los negocios (órdenes de hoy, abiertas, sin asignar, completadas e ingresos del mes, última actividad), actividad reciente y registro de entradas. Endpoint `GET /api/v1/admin/tablero`.
- **Entrar como el dueño:** solo el superadmin. Abre el panel del negocio con los permisos del dueño, sin su contraseña, en una cookie aparte (`gp_vista`) que vence en 2 horas; la sesión del admin sigue abierta y sus pantallas de admin siguen usando su propia sesión. La vista solo vale junto con la sesión viva del mismo admin. Se ve una franja "Estás viendo como … · Volver a mi panel". Cada entrada queda en `gp_vista_dueno` y cada cambio hecho en la vista en `gp_auditoria` (`vista.entrar`, `vista.accion`, `vista.salir`). Migración `0008_vista_dueno.sql` (solo una tabla nueva).

## Fase 9: Solicitudes Express globales con notificaciones push

- **Formulario público** (`/solicitud/`): el cliente del directorio mecanico247.pages.dev pide un servicio (tipo, urgencia, patente, vehículo, dirección, comuna, ubicación opcional, celular). La API pública `POST /api/v1/publico/solicitudes` acepta CORS solo de los dominios propios (mecanico247.pages.dev, ensantiago.mecanico247.com y el worker), con trampa para robots y límites de 3 pedidos por celular y 10 por IP cada hora.
- **Notificaciones push en Android** (Web Push, VAPID + aes128gcm implementado con Web Crypto y verificado contra el vector del RFC 8291): cada técnico activa los avisos desde su app con el botón "Activar avisos"; puede registrar varios teléfonos. El worker se convierte en PWA instalable (`/manifest.json` + `sw.js`): al agregarla a la pantalla de inicio, las notificaciones llegan aunque la app esté cerrada, con el botón **Aceptar** en la propia notificación.
- **Carrera de aceptación**: todos los técnicos y dueños de negocios activos ven las mismas solicitudes (comuna, patente y problema, sin dirección ni celular). El primero que acepta gana: un solo `UPDATE` condicional decide, aunque varios acepten a la vez. La orden Express se crea en su negocio con el cliente (por celular), el vehículo (por patente) y la numeración correlativa de siempre; el resto recibe el aviso "Solicitud tomada".
- **Seguimiento por patente** (`/seguimiento/`): el cliente escribe su patente o su código SOL-XXXXXX y ve el estado (recibida → notificada → aceptada → orden en camino/en progreso/terminada), su taller y el nombre del técnico. Sin celular ni dirección. Se actualiza sola cada 30 segundos.
- **Expiración**: a los 10 minutos sin aceptación la solicitud queda expirada. El vencimiento corre al consultarla (app de técnicos, seguimiento del cliente y aceptar), sin cron propio: la cuenta usa el tope de crons del plan gratuito y los 5 existentes son de otros proyectos. El `scheduled()` queda listo por si algún día se agrega un trigger.
- Migración `0009_global_express.sql`: `gp_solicitudes`, `gp_solicitud_eventos`, `gp_solicitud_intentos`, `gp_push_subs`, `gp_push_config`. Las claves VAPID se generan una vez y quedan en D1.
- Pruebas: `test/e2e-solicitudes.mjs` (13 pasos, incluida la carrera y los límites) y `test/rfc8291.mjs` (vector oficial de cifrado).
