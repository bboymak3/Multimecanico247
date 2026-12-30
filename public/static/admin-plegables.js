// Secciones plegables del administrador general (antes iba escrito dentro del HTML y la CSP lo bloqueaba).
document.querySelectorAll('main > section.tarjeta').forEach(function(sec, i){
  var h2 = sec.querySelector(':scope > h2') || sec.querySelector(':scope > .cabecera h2') || sec.querySelector(':scope > .cabecera');
  var header = sec.querySelector(':scope > .cabecera');
  if(!header){
    var h = sec.querySelector(':scope > h2');
    if(!h) return;
    header = document.createElement('div');
    header.className = 'cabecera cabecera-colapsable';
    h.parentNode.insertBefore(header, h);
    header.appendChild(h);
  } else {
    header.classList.add('cabecera-colapsable');
  }
  var btn = document.createElement('button');
  btn.type='button'; btn.className='chico btn-colapsar'; btn.textContent = i===0 ? 'Ocultar' : 'Mostrar';
  header.appendChild(btn);
  function set(open){
    sec.classList.toggle('colapsada', !open);
    btn.textContent = open ? 'Ocultar' : 'Mostrar';
  }
  set(i===0);
  header.addEventListener('click', function(e){ if(e.target.closest('button') && !e.target.classList.contains('btn-colapsar')) return; set(sec.classList.contains('colapsada')); });
});
