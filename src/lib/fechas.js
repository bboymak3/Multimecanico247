// Fechas en la hora de Chile (America/Santiago).

// Diferencia de horas de Chile con UTC a mediados del mes AAAA-MM (−3 en verano, −4 en invierno).
export function desfaseChile(mes) {
  const fecha = new Date(`${mes}-15T12:00:00Z`);
  const t = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', timeZoneName: 'shortOffset' }).formatToParts(fecha)
    .find((x) => x.type === 'timeZoneName').value; // "GMT-3"
  const m = t.match(/GMT([+-]\d+)/);
  return m ? Number(m[1]) : -3;
}

// Modificador de SQLite para pasar una fecha UTC a la hora de Chile de ese mes: "-3 hours".
export function modificadorChile(mes) {
  const d = desfaseChile(mes);
  return `${d >= 0 ? '+' : ''}${d} hours`;
}

// Hoy en Chile: { fecha: 'AAAA-MM-DD', mes: 'AAAA-MM', off: '-3 hours' }, con el desfase de hoy mismo.
export function hoyChile(ahora = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', timeZoneName: 'shortOffset' })
    .formatToParts(ahora);
  const v = (t) => p.find((x) => x.type === t).value;
  const m = v('timeZoneName').match(/GMT([+-]\d+)/);
  const d = m ? Number(m[1]) : -3;
  return { fecha: `${v('year')}-${v('month')}-${v('day')}`, mes: `${v('year')}-${v('month')}`, off: `${d >= 0 ? '+' : ''}${d} hours` };
}
