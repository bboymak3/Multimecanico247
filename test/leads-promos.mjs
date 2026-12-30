// Comprueba que al directorio nunca se envía acepta_promos: true sin que el cliente lo haya aceptado.
import assert from 'node:assert/strict';
import { registrarClienteDirectorio } from '../src/lib/leads.js';
const enviados = [];
globalThis.fetch = async (url, o) => { enviados.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }); };
await registrarClienteDirectorio({}, { patente: 'AB1234', telefono: '+56911112222', nombre: 'Ana Ríos' });
assert.equal(enviados[0].acepta_promos, false);
await registrarClienteDirectorio({}, { patente: 'AB1234', telefono: '+56911112222', nombre: 'Ana Ríos', acepta_promos: true });
assert.equal(enviados[1].acepta_promos, true);
console.log('✓ Directorio: promociones solo si el cliente las aceptó');
