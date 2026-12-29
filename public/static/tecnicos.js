// App de técnicos (standalone): wrapper fino sobre el módulo reutilizable.
import { $, salir } from './comun.js';
import { montarModuloTecnico } from './tecnicos-modulo.js';

const btnSalir = $('#salir');
if (btnSalir) btnSalir.addEventListener('click', salir);

const mod = montarModuloTecnico({ root: document, prefijo: '', standalone: true });
mod.iniciar();
