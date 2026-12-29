// Service worker de notificaciones push de multimecanico247.
// - 'push': muestra la notificación de nueva solicitud (con botón Aceptar en Android)
//   o el aviso de que otro técnico ya tomó la orden.
// - 'notificationclick': abre la app del técnico; si se tocó "Aceptar", acepta desde
//   la propia notificación con la sesión del navegador.
// - 'pushsubscriptionchange': renueva la suscripción si el navegador la renueva solo.

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const opciones = {
    body: d.cuerpo || 'Abre la app para ver el detalle.',
    icon: '/static/icones/icono-192.png',
    badge: '/static/icones/icono-192.png',
    tag: d.t === 'solicitud' ? `solicitud-${d.id}` : (d.t || 'aviso'),
    renotify: d.t === 'solicitud',
    requireInteraction: d.t === 'solicitud',
    vibrate: d.t === 'solicitud' ? [300, 100, 300] : [100],
    data: { url: d.url || '/', id: d.id, aceptar: d.t === 'solicitud' },
  };
  if (d.t === 'solicitud') {
    opciones.actions = [
      { action: 'aceptar', title: 'Aceptar' },
      { action: 'abrir', title: 'Ver' },
    ];
  }
  e.waitUntil(self.registration.showNotification(d.titulo || 'multimecanico247', opciones));
});

self.addEventListener('notificationclick', (e) => {
  const datos = e.notification.data || {};
  e.notification.close();

  if (e.action === 'aceptar' && datos.aceptar && datos.id) {
    // Aceptar directo desde la notificación, con la sesión del navegador.
    e.waitUntil((async () => {
      try {
        const r = await fetch(`/api/v1/tecnicos/solicitudes/${datos.id}/aceptar`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const d = await r.json().catch(() => ({}));
        await self.registration.showNotification(
          r.ok && d.ok ? '¡Orden tuya!' : 'Ya fue tomada',
          {
            body: r.ok && d.ok ? `Eres el técnico de la orden #${d.orden.numero}. Ábrela desde la app.` : (d.error || 'Otro técnico aceptó primero.'),
            icon: '/static/icones/icono-192.png',
            data: { url: r.ok && d.ok && d.orden && d.orden.app ? d.orden.app : (datos.url || '/') },
          }
        );
        const clientes = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        if (clientes.length) clientes[0].postMessage({ tipo: 'solicitud-aceptada' });
      } catch {
        await self.registration.showNotification('No se pudo aceptar', {
          body: 'Revisa tu conexión y acepta desde la app.',
          icon: '/static/icones/icono-192.png',
          data: { url: datos.url || '/' },
        });
      }
    })());
    return;
  }

  // Abrir o enfocar la app del técnico.
  e.waitUntil((async () => {
    const url = datos.url || '/';
    const clientes = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clientes) {
      if (new URL(c.url).pathname.startsWith('/n/') && (datos.url || '').includes(new URL(c.url).pathname.split('/').slice(0, 3).join('/'))) {
        c.focus();
        c.postMessage({ tipo: 'abrir-solicitud', id: datos.id });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});

// El navegador renovó la suscripción por su cuenta: se vuelve a registrar en el servidor.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    if (!self.registration.pushManager) return;
    try {
      const nueva = await self.registration.pushManager.subscribe(e.oldSubscription ? e.oldSubscription.options : undefined);
      await fetch('/api/v1/tecnicos/push/suscribir', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: nueva.toJSON() }),
      });
    } catch { /* sin sesión o sin permiso: no hay nada que renovar */ }
  })());
});
