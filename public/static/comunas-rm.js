// Centro aproximado de cada comuna de la Región Metropolitana, para ubicar en el mapa
// las órdenes que no tienen punto GPS. Sin servicios externos.
export const COMUNAS_RM = [
  { nombre: 'Cerrillos', lat: -33.5204, lng: -70.7143 },
  { nombre: 'Cerro Navia', lat: -33.4284, lng: -70.7356 },
  { nombre: 'Conchalí', lat: -33.3919, lng: -70.6625 },
  { nombre: 'El Bosque', lat: -33.5611, lng: -70.6767 },
  { nombre: 'Estación Central', lat: -33.4514, lng: -70.7142, alias: ['Estacion Central'] },
  { nombre: 'Huechuraba', lat: -33.3650, lng: -70.6364 },
  { nombre: 'Independencia', lat: -33.4197, lng: -70.6592 },
  { nombre: 'La Cisterna', lat: -33.5347, lng: -70.6639 },
  { nombre: 'La Florida', lat: -33.5422, lng: -70.5800 },
  { nombre: 'La Granja', lat: -33.5244, lng: -70.6311 },
  { nombre: 'La Pintana', lat: -33.5836, lng: -70.5781 },
  { nombre: 'La Reina', lat: -33.4497, lng: -70.5464 },
  { nombre: 'Las Condes', lat: -33.4089, lng: -70.5514 },
  { nombre: 'Lo Barnechea', lat: -33.3614, lng: -70.5214 },
  { nombre: 'Lo Espejo', lat: -33.5294, lng: -70.7036 },
  { nombre: 'Lo Prado', lat: -33.4481, lng: -70.7219 },
  { nombre: 'Macul', lat: -33.4906, lng: -70.6000 },
  { nombre: 'Maipú', lat: -33.5110, lng: -70.7600, alias: ['Maipu'] },
  { nombre: 'Ñuñoa', lat: -33.4636, lng: -70.5981, alias: ['Nunoa'] },
  { nombre: 'Pedro Aguirre Cerda', lat: -33.5019, lng: -70.6547 },
  { nombre: 'Peñalolén', lat: -33.4892, lng: -70.5656, alias: ['Penalolen'] },
  { nombre: 'Providencia', lat: -33.4378, lng: -70.6239 },
  { nombre: 'Pudahuel', lat: -33.4481, lng: -70.7392 },
  { nombre: 'Quilicura', lat: -33.3586, lng: -70.7289 },
  { nombre: 'Quinta Normal', lat: -33.4417, lng: -70.6939 },
  { nombre: 'Recoleta', lat: -33.4117, lng: -70.6364 },
  { nombre: 'Renca', lat: -33.4058, lng: -70.7094 },
  { nombre: 'San Joaquín', lat: -33.4842, lng: -70.6283, alias: ['San Joaquin'] },
  { nombre: 'San Miguel', lat: -33.4972, lng: -70.6456 },
  { nombre: 'San Ramón', lat: -33.5464, lng: -70.5792, alias: ['San Ramon'] },
  { nombre: 'Santiago Centro', lat: -33.4489, lng: -70.6693, alias: ['Santiago'] },
  { nombre: 'Vitacura', lat: -33.4014, lng: -70.5964 },
  { nombre: 'Puente Alto', lat: -33.6094, lng: -70.5894 },
  { nombre: 'San Bernardo', lat: -33.5922, lng: -70.6997 },
  { nombre: 'Colina', lat: -33.2017, lng: -70.6589, alias: ['Batuco'] },
  { nombre: 'Lampa', lat: -33.2764, lng: -70.8764 },
  { nombre: 'Buin', lat: -33.7314, lng: -70.7425 },
  { nombre: 'Padre Hurtado', lat: -33.5639, lng: -70.7867 },
  { nombre: 'Pirque', lat: -33.7358, lng: -70.5792 },
  { nombre: 'Peñaflor', lat: -33.6136, lng: -70.8989, alias: ['Penaflor'] },
  { nombre: 'Talagante', lat: -33.6647, lng: -70.9267 },
  { nombre: 'Calera de Tango', lat: -33.6314, lng: -70.6864 },
  { nombre: 'Paine', lat: -33.7947, lng: -70.7456 },
  { nombre: 'Melipilla', lat: -33.6892, lng: -71.2167 },
  { nombre: 'Curacaví', lat: -33.4147, lng: -71.0531, alias: ['Curacavi'] },
  { nombre: 'María Pinto', lat: -33.4836, lng: -71.1369, alias: ['Maria Pinto'] },
  { nombre: 'Tiltil', lat: -33.0814, lng: -70.9203 },
  { nombre: 'Isla de Maipo', lat: -33.7447, lng: -70.7814 },
  { nombre: 'El Monte', lat: -33.7186, lng: -70.9739 },
  { nombre: 'Peralillo', lat: -33.7347, lng: -71.0111 },
  { nombre: 'Alhué', lat: -33.8364, lng: -71.0450, alias: ['Alhue'] },
  { nombre: 'San Pedro', lat: -33.9186, lng: -71.2361 },
];

const normal = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

// Busca la comuna por el campo comuna y, si no, por el texto de la dirección.
export function buscarComuna(comuna, direccion) {
  const c = normal(comuna);
  const nombres = (x) => [x.nombre, ...(x.alias || [])].map(normal);
  if (c) {
    const exacta = COMUNAS_RM.find((x) => nombres(x).includes(c));
    if (exacta) return exacta;
  }
  const d = ' ' + normal(direccion).replace(/[^a-z0-9ñ ]/g, ' ') + ' ';
  if (d.trim()) {
    // Primero las comunas de nombre más largo, para que "San Ramón" no se confunda con otra.
    const orden = [...COMUNAS_RM].sort((a, b) => b.nombre.length - a.nombre.length);
    for (const x of orden) if (nombres(x).some((n) => n !== 'santiago' && d.includes(' ' + n + ' '))) return x;
  }
  return null;
}
