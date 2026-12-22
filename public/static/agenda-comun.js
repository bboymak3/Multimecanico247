// Calendario propio (sin librerías externas): vistas mes, semana, día y lista.
// Muestra órdenes con fecha programada y eventos de la agenda. Las fechas son la hora local del negocio
// (texto AAAA-MM-DD o AAAA-MM-DDTHH:MM), así que no hay cambios de zona horaria.
import { esc } from './comun.js';
import { NOMBRE_ESTADO, COLOR_ESTADO } from './ordenes-comun.js';

export const TIPOS = {
  taller: 'Taller', domicilio: 'Domicilio', inspeccion: 'Inspección', urgencia: 'Urgencia', otro: 'Otro', bloqueo: 'Bloqueado',
};
const DIAS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const aIso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const deIso = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)));
const sumar = (s, n) => { const d = deIso(s); d.setUTCDate(d.getUTCDate() + n); return aIso(d); };
const lunes = (s) => { const d = deIso(s); return sumar(s, -((d.getUTCDay() + 6) % 7)); };
export const hoyChile = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date());
const textoDia = (s) => { const d = deIso(s); const t = `${DIAS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`; return t[0].toUpperCase() + t.slice(1); };

// Une órdenes y eventos en una sola lista de elementos del calendario.
function elementos(r) {
  const lista = [];
  for (const o of r.ordenes || []) {
    lista.push({
      clave: 'o' + o.id, clase: 'orden', id: o.id, fecha: o.fecha_programada.slice(0, 10), hora: o.fecha_programada.slice(11, 16) || '',
      tipo: o.tipo_servicio || 'sin', estado: o.estado,
      titulo: `#${o.numero} ${o.cliente_nombre}${o.patente ? ' · ' + o.patente : ''}`,
      detalle: [o.tecnico_nombre || 'Sin técnico', o.comuna, o.negocio_nombre && r.mostrarNegocio ? o.negocio_nombre : null].filter(Boolean).join(' · '),
      dato: o,
    });
  }
  for (const e of r.eventos || []) {
    const fin = (e.fin || e.inicio).slice(0, 10);
    for (let f = e.inicio.slice(0, 10), n = 0; f <= fin && n < 62; f = sumar(f, 1), n++) {
      lista.push({
        clave: `e${e.id}-${f}`, clase: 'evento', id: e.id, fecha: f, hora: f === e.inicio.slice(0, 10) ? e.inicio.slice(11, 16) : '',
        tipo: e.tipo, titulo: e.titulo,
        detalle: [e.tecnico_nombre || 'Todo el equipo', r.mostrarNegocio ? e.negocio_nombre : null].filter(Boolean).join(' · '),
        dato: e,
      });
    }
  }
  return lista.sort((a, b) => (a.fecha + (a.hora || '99')).localeCompare(b.fecha + (b.hora || '99')));
}

function chip(x, editable) {
  const arrastrable = editable ? ' draggable="true"' : '';
  const punto = x.clase === 'orden' ? `<span class="punto ${COLOR_ESTADO[x.estado] || ''}" title="${esc(NOMBRE_ESTADO[x.estado] || '')}"></span>` : '';
  return `<button type="button" class="cal-chip tipo-${esc(x.tipo)}" data-clave="${esc(x.clave)}"${arrastrable}>
    ${punto}${x.hora ? `<b>${esc(x.hora)}</b> ` : ''}${esc(x.titulo)}</button>`;
}

function fila(x, editable) {
  return `<li class="cal-fila">${chip(x, editable)}<span class="ayuda">${esc(x.clase === 'orden' ? (NOMBRE_ESTADO[x.estado] || '') + ' · ' : TIPOS[x.tipo] + ' · ')}${esc(x.detalle)}</span></li>`;
}

export function leyenda() {
  return `<div class="cal-leyenda">${Object.entries(TIPOS).map(([k, t]) => `<span class="cal-chip tipo-${k}">${esc(t)}</span>`).join('')}
    <span class="cal-chip tipo-sin">Sin tipo</span></div>`;
}

// caja: elemento donde se dibuja. cargar(desde, hasta) devuelve { ordenes, eventos, puede_editar }.
// alAbrir(elemento) al tocar algo; alMover(elemento, fechaNueva) al soltarlo en otro día (solo si se puede editar).
export function crearCalendario(caja, { cargar, alAbrir, alMover, vista = 'mes', mostrarNegocio = false }) {
  const estado = { vista, base: hoyChile(), datos: [], editable: false };
  caja.innerHTML = `
    <div class="cal-barra">
      <div class="cal-nav"><button type="button" data-ir="-1" aria-label="Anterior">‹</button><button type="button" data-ir="0">Hoy</button><button type="button" data-ir="1" aria-label="Siguiente">›</button></div>
      <b class="cal-titulo"></b>
      <div class="pestanas cal-vistas">${['mes', 'semana', 'dia', 'lista'].map((v) => `<button type="button" data-vista="${v}">${{ mes: 'Mes', semana: 'Semana', dia: 'Día', lista: 'Lista' }[v]}</button>`).join('')}</div>
    </div>
    <div class="cal-cuerpo"></div>
    <p class="error cal-msg" role="alert"></p>`;
  const cuerpo = caja.querySelector('.cal-cuerpo');

  function rangoVista() {
    const b = estado.base;
    if (estado.vista === 'mes') { const ini = lunes(b.slice(0, 8) + '01'); return [ini, sumar(ini, 41)]; }
    if (estado.vista === 'semana') { const ini = lunes(b); return [ini, sumar(ini, 6)]; }
    if (estado.vista === 'dia') return [b, b];
    return [b, sumar(b, 30)];
  }

  function titulo() {
    const b = estado.base;
    if (estado.vista === 'mes') return `${MESES[+b.slice(5, 7) - 1]} de ${b.slice(0, 4)}`;
    if (estado.vista === 'semana') { const [a, z] = rangoVista(); return `${textoDia(a)} al ${textoDia(z)}`; }
    if (estado.vista === 'dia') return textoDia(b);
    return `Desde el ${textoDia(b)}`;
  }

  function dibujar() {
    caja.querySelector('.cal-titulo').textContent = titulo();
    for (const b of caja.querySelectorAll('.cal-vistas button')) b.classList.toggle('activa', b.dataset.vista === estado.vista);
    const [desde, hasta] = rangoVista();
    const porDia = {};
    for (const x of estado.datos) (porDia[x.fecha] = porDia[x.fecha] || []).push(x);
    const hoy = hoyChile();
    if (estado.vista === 'mes') {
      const mes = estado.base.slice(0, 7);
      let html = `<div class="cal-mes">${DIAS.map((d) => `<div class="cal-cab">${d}</div>`).join('')}`;
      for (let f = desde; f <= hasta; f = sumar(f, 1)) {
        const xs = porDia[f] || [];
        html += `<div class="cal-dia${f.slice(0, 7) !== mes ? ' fuera' : ''}${f === hoy ? ' hoy' : ''}" data-dia="${f}">
          <button type="button" class="cal-num" data-ver-dia="${f}">${+f.slice(8, 10)}</button>
          ${xs.slice(0, 3).map((x) => chip(x, estado.editable)).join('')}
          ${xs.length > 3 ? `<button type="button" class="cal-mas" data-ver-dia="${f}">+${xs.length - 3} más</button>` : ''}</div>`;
      }
      cuerpo.innerHTML = html + '</div>';
    } else if (estado.vista === 'semana') {
      let html = '<div class="cal-semana">';
      for (let f = desde; f <= hasta; f = sumar(f, 1)) {
        const xs = porDia[f] || [];
        html += `<div class="cal-dia${f === hoy ? ' hoy' : ''}" data-dia="${f}"><button type="button" class="cal-num" data-ver-dia="${f}">${esc(textoDia(f))}</button>
          ${xs.length ? xs.map((x) => chip(x, estado.editable)).join('') : '<span class="vacio">—</span>'}</div>`;
      }
      cuerpo.innerHTML = html + '</div>';
    } else {
      const dias = [];
      for (let f = desde; f <= hasta; f = sumar(f, 1)) if (porDia[f] || estado.vista === 'dia') dias.push(f);
      cuerpo.innerHTML = dias.length
        ? dias.map((f) => `<h3>${esc(textoDia(f))}${f === hoy ? ' · hoy' : ''}</h3>
            <ul class="cal-lista" data-dia="${f}">${(porDia[f] || []).map((x) => fila(x, estado.editable)).join('') || '<li class="vacio">Nada agendado.</li>'}</ul>`).join('')
        : '<p class="vacio">Nada agendado en los próximos 30 días.</p>';
    }
  }

  async function recargar() {
    const [desde, hasta] = rangoVista();
    const msg = caja.querySelector('.cal-msg');
    try {
      const r = await cargar(desde, hasta);
      estado.editable = !!r.puede_editar && !!alMover;
      estado.datos = elementos({ ...r, mostrarNegocio });
      msg.textContent = '';
    } catch (err) {
      estado.datos = [];
      msg.textContent = err.message;
    }
    dibujar();
  }

  caja.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t || !caja.contains(t)) return;
    if (t.dataset.ir !== undefined) {
      const n = Number(t.dataset.ir);
      if (n === 0) estado.base = hoyChile();
      else if (estado.vista === 'mes') { const d = deIso(estado.base.slice(0, 8) + '01'); d.setUTCMonth(d.getUTCMonth() + n); estado.base = aIso(d); }
      else estado.base = sumar(estado.base, n * (estado.vista === 'semana' ? 7 : estado.vista === 'dia' ? 1 : 30));
      recargar();
    } else if (t.dataset.vista) {
      estado.vista = t.dataset.vista;
      recargar();
    } else if (t.dataset.verDia) {
      estado.base = t.dataset.verDia;
      estado.vista = 'dia';
      recargar();
    } else if (t.dataset.clave) {
      const x = estado.datos.find((y) => y.clave === t.dataset.clave);
      if (x && alAbrir) alAbrir(x);
    }
  });

  // Arrastrar y soltar en otro día (computador). En el celular se cambia la fecha desde la orden o el evento.
  caja.addEventListener('dragstart', (e) => {
    const t = e.target.closest('[data-clave]');
    if (t && estado.editable) e.dataTransfer.setData('text/plain', t.dataset.clave);
  });
  caja.addEventListener('dragover', (e) => { if (estado.editable && e.target.closest('[data-dia]')) e.preventDefault(); });
  caja.addEventListener('drop', async (e) => {
    const destino = e.target.closest('[data-dia]');
    if (!destino || !estado.editable) return;
    e.preventDefault();
    const x = estado.datos.find((y) => y.clave === e.dataTransfer.getData('text/plain'));
    if (!x || x.fecha === destino.dataset.dia) return;
    try {
      await alMover(x, destino.dataset.dia);
      await recargar();
    } catch (err) {
      caja.querySelector('.cal-msg').textContent = err.message;
    }
  });

  recargar();
  return { recargar, irA(fecha) { estado.base = fecha; return recargar(); } };
}
