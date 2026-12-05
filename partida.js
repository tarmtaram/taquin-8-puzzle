'use strict';
window.Partida = (function () {
  const conServidor = location.protocol === 'http:' || location.protocol === 'https:';
  const $ = id => document.getElementById(id);
  const NIVELES = [['6', 'Nivel I · 6 movimientos'], ['14', 'Nivel II · 14'], ['22', 'Nivel III · 22'], ['28', 'Nivel IV · 28'], ['31', 'El peor caso · 31'], ['azar', 'Cualquiera al azar']];
  const TIEMPOS = [[60, '1 minuto'], [120, '2 minutos'], [180, '3 minutos'], [300, '5 minutos'], [600, '10 minutos']];
  const BLOQUEAR = ['meta', 'dificultad', 'mezclar', 'reiniciar', 'poner', 'escrito'];

  let yo = null;             
  let fuente = null;         
  let desfase = 0;           
  let foto = null;           
  let juego = null;          
  let resultado = null;
  let info = null;           
  let poniendo = false;
  let pendientes = [], enviando = false;
  let islaRival = null, falso = null, huecoRival = -1;
  let tic = null, error = '';
  const horaServidor = () => Date.now() + desfase;
  const enSala = () => document.body.dataset.vista === 'dos';    

  const guardado = {
    leer(k, sesion) { try { return JSON.parse((sesion ? sessionStorage : localStorage).getItem(k)); } catch (e) { return null; } },
    poner(k, v, sesion) { try { (sesion ? sessionStorage : localStorage).setItem(k, JSON.stringify(v)); } catch (e) {} },
    quitar(k, sesion) { try { (sesion ? sessionStorage : localStorage).removeItem(k); } catch (e) {} },
  };

  async function api(ruta, datos) {
    try {
      const r = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos || {}) });
      return await r.json();
    } catch (e) { return { ok: false, error: 'No hay conexión con el servidor.' }; }
  }

  function conectar() {
    if (fuente) fuente.close();
    fuente = new EventSource('/api/eventos?sala=' + encodeURIComponent(yo.sala) + '&jugador=' + encodeURIComponent(yo.jugador));
    const al = (tipo, f) => fuente.addEventListener(tipo, e => { const d = JSON.parse(e.data); if (d.ahora) desfase = d.ahora - Date.now(); f(d); });
    al('sala', d => { foto = d; pintarBoton(); if (enSala()) pintar(); });
    al('empieza', empieza);
    al('rival', d => { moverRival(d.huecos); $('rivalMovs').textContent = movimientos(d.movs); });
    al('fin', fin);
    al('aviso', d => { error = d.texto; if (enSala()) pintar(); });
    al('hora', () => {});
    fuente.onerror = () => { if (fuente && fuente.readyState === EventSource.CLOSED) perdida('Esa sala ya no existe.'); };
  }
  function entrar(r) {
    yo = { sala: r.sala, jugador: r.jugador };
    guardado.poner('taquin.sala', yo, true);
    error = '';
    conectar();
  }
  function perdida(texto) {
    if (fuente) fuente.close();
    fuente = null; yo = null; foto = null; resultado = null;
    guardado.quitar('taquin.sala', true);
    if (juego) salirDelJuego();
    error = texto || '';
    pintarBoton();
    if (enSala()) pintar();
  }

  function empieza(d) {
    juego = { inicio: d.inicio, limite: d.limite, partida: d.partida, terminado: false };
    resultado = null;
    if (!enSala()) location.hash = '#/dos';
    document.body.classList.add('en-partida');
    for (const id of BLOQUEAR) if ($(id)) $(id).disabled = true;
    if (meta !== d.meta) { $('meta').value = d.meta; $('meta').dispatchEvent(new Event('change')); }
    pendientes = [];
    poner(d.tu.estado);
    $('misMovs').textContent = movimientos(d.tu.movs);
    $('marcador').hidden = false;
    $('rival').hidden = false;
    $('rivalNombre').textContent = d.rival.nombre || 'Tu rival';
    $('rivalMovs').textContent = movimientos(d.rival.movs);
    armarRival(d.rival.hueco);
    decirMensaje('', 0);
    clearInterval(tic);
    tic = setInterval(pintarReloj, 100);
    pintarReloj();
    pintar();
  }
  function fin(d) {
    resultado = d;
    pendientes = [];
    if (juego) salirDelJuego();
    const yoGane = yo && d.ganador === yo.jugador;
    decirMensaje(yoGane ? '¡Ganaste!' : d.ganador ? 'Esta vez ganó tu rival.' : 'Empate.', 0);
    if (yoGane && isla) isla.ola();
    if (!enSala()) location.hash = '#/dos'; else pintar();
  }
  function salirDelJuego() {
    juego = null;
    clearInterval(tic);
    document.body.classList.remove('en-partida');
    for (const id of BLOQUEAR) if ($(id)) $(id).disabled = false;
    $('marcador').hidden = true;
    $('rival').hidden = true;
    $('cuenta').hidden = true;
    if (!$('mensaje').textContent.startsWith('Todo')) decirMensaje('', 0);
    pintarTablero(estado);
  }
  function corriendo() {
    if (!juego || juego.terminado) return false;
    const t = horaServidor();
    return t >= juego.inicio && t <= juego.inicio + juego.limite;
  }
  function pintarReloj() {
    if (!juego) return;
    const t = horaServidor(), antes = juego.inicio - t;
    const c = $('cuenta');
    if (antes > 0) { c.hidden = false; c.textContent = Math.ceil(antes / 1000); }
    else if (antes > -700) { c.hidden = false; c.textContent = '¡Ya!'; }
    else c.hidden = true;
    const queda = Math.max(0, Math.min(juego.limite, juego.inicio + juego.limite - t));
    $('miTiempo').textContent = reloj(queda);
    $('marcador').classList.toggle('poco', queda < 10000 && antes <= 0);
  }

  function poner(s) { poniendo = true; try { ponerEstado(s); } finally { poniendo = false; } }
  function enviar() {
    if (enviando || !pendientes.length || !yo || !juego || juego.terminado) return;
    enviando = true;
    const camino = pendientes.splice(0);
    api('/api/mover', { sala: yo.sala, jugador: yo.jugador, camino }).then(r => {
      if (r.ok) $('misMovs').textContent = movimientos(r.movs);
      else if (r.estado && juego && !juego.terminado) { pendientes = []; poner(r.estado); decirMensaje(r.error, 2000); }
    }).finally(() => { enviando = false; enviar(); });
  }

  function armarRival(hueco) {
    huecoRival = hueco;
    falso = '';
    for (let i = 0, n = 1; i < 9; i++) falso += i === hueco ? '0' : String(n++);
    const caja = $('islaRival');
    if (!islaRival && window.Isla3D && caja) {
      caja.hidden = false;
      try { islaRival = Isla3D.crear(caja, { rival: true, alTocar: () => {} }); } catch (e) { islaRival = null; }
      if (!islaRival) caja.hidden = true;
    }
    if (islaRival) islaRival.pintar(falso, '---------', []);
  }
  function moverRival(huecos) {
    if (falso == null) return;
    for (const h of huecos) {
      if (h === huecoRival || h < 0) continue;
      const l = falso.split('');
      l[huecoRival] = l[h]; l[h] = '0';
      falso = l.join('');
      huecoRival = h;
    }
    if (islaRival) islaRival.pintar(falso, '---------', []);
  }

  function el(tag, props, ...hijos) {
    const e = document.createElement(tag);
    for (const k in props || {}) {
      if (k === 'texto') e.textContent = props[k];
      else if (k.startsWith('al')) e.addEventListener(k.slice(2).toLowerCase(), props[k]);
      else if (k === 'clase') e.className = props[k];
      else if (props[k] !== false && props[k] != null) e.setAttribute(k, props[k] === true ? '' : props[k]);
    }
    for (const h of hijos) if (h != null && h !== false) e.append(h);
    return e;
  }
  const movimientos = n => n + (n === 1 ? ' movimiento' : ' movimientos');
  function reloj(ms) {
    const s = Math.ceil(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function duracion(ms) {
    const s = ms / 1000;
    return s < 60 ? s.toFixed(1).replace('.', ',') + ' s' : Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s';
  }
  function selector(id, opciones, valor, etiqueta) {
    const s = el('select', { id, 'aria-label': etiqueta });
    for (const [v, t] of opciones) s.append(el('option', { value: v, texto: t, selected: String(v) === String(valor) }));
    return el('label', { clase: 'campo' }, el('span', { texto: etiqueta }), s);
  }

  function pintar() {
    const c = $('salaCuerpo');
    c.textContent = '';
    const err = error ? el('p', { clase: 'error', role: 'alert', texto: error }) : '';    
    if (!conServidor) {
      $('salaTitulo').textContent = 'Jugar con alguien';
      c.append(
        el('p', { texto: 'Para jugar en tu red, abre la página desde el servidor, no como archivo. En la terminal:' }),
        el('pre', { clase: 'formula', texto: 'cd ~/Documents/BMO/8puzzle\npython3 servidor.py' }),
        el('p', { clase: 'nota', texto: 'Te dará una dirección como http://192.168.2.1:8080. Ábrela en los dos aparatos (conectados a la misma red) y entra a «Dos jugadores».' }));
      return;
    }
    if (!yo) {
      $('salaTitulo').textContent = 'Jugar con alguien';
      const nombre = el('input', { type: 'text', id: 'miNombre', maxlength: 24, autocomplete: 'off', placeholder: 'Cómo te verá el otro', value: guardado.leer('taquin.nombre') || '' });
      const codigo = el('input', { type: 'text', id: 'codigoSala', maxlength: 4, inputmode: 'numeric', autocomplete: 'off', placeholder: '0000', 'aria-label': 'Código de la sala' });
      const elNombre = () => { const n = nombre.value.trim(); guardado.poner('taquin.nombre', n); return n; };
      const unirse = async () => {
        const r = await api('/api/unirse', { sala: codigo.value.trim(), nombre: elNombre() });
        if (r.ok) entrar(r); else { error = r.error; pintar(); }
      };
      codigo.addEventListener('keydown', e => { if (e.key === 'Enter') unirse(); });
      c.append(
        el('p', { clase: 'nota', texto: 'Los dos resuelven el mismo tablero al mismo tiempo. Verás la isla del otro entre la niebla: que se mueve, no cómo.' }),
        el('label', { clase: 'campo' }, el('span', { texto: 'Tu nombre' }), nombre),
        el('button', { clase: 'b principal', id: 'crearSala', texto: 'Crear una sala', alClick: async () => {
          const r = await api('/api/crear', { nombre: elNombre() });
          if (r.ok) entrar(r); else { error = r.error; pintar(); }
        } }),
        el('div', { clase: 'o' }, el('span', { texto: 'o únete a la de alguien' })),
        el('div', { clase: 'fila' }, codigo, el('button', { clase: 'b', id: 'unirseSala', texto: 'Unirme', alClick: unirse })),
        err);
      return;
    }
    if (!foto) { c.append(el('p', { clase: 'nota', texto: 'Conectando…' })); return; }
    const anfitrion = foto.anfitrion === yo.jugador;
    const nombreDe = id => (foto.jugadores.find(j => j.id === id) || {}).nombre || '';
    const lista = el('ul', { clase: 'jugadores' });
    for (const j of foto.jugadores) {
      lista.append(el('li', { clase: j.conectado ? 'si' : 'no' }, el('span', { texto: j.nombre }),
        el('small', { texto: (j.id === foto.anfitrion ? 'creó la sala' : 'se unió') + (j.id === yo.jugador ? ' · tú' : '') + (j.conectado ? '' : ' · desconectado') })));
    }
    if (foto.jugadores.length < 2) lista.append(el('li', { clase: 'falta' }, el('span', { texto: 'Esperando al otro jugador…' })));
    const salir = el('button', { clase: 'b', id: 'salirSala', texto: 'Salir de la sala', alClick: async () => {
      if (yo) await api('/api/salir', { sala: yo.sala, jugador: yo.jugador });
      perdida('');
    } });

    if (juego) {
      $('salaTitulo').textContent = 'Sala ' + foto.codigo + ' · en juego';
      salir.textContent = 'Rendirme y salir';
      c.append(el('p', { clase: 'nota', texto: 'Resuelve tu isla antes que ' + ((foto.jugadores.find(j => j.id !== yo.jugador) || {}).nombre || 'tu rival') + '. Si se acaba el tiempo, gana quien quede más cerca de la meta.' }), err, salir);
      return;
    }

    if (resultado && (foto.fase === 'fin' || resultado.motivo === 'abandono')) {
      const yoGane = resultado.ganador === yo.jugador;
      $('salaTitulo').textContent = yoGane ? '¡Ganaste!' : resultado.ganador ? 'Ganó ' + nombreDe(resultado.ganador) : 'Empate';
      const g = resultado.jugadores.find(j => j.id === resultado.ganador);
      const motivo = resultado.motivo === 'completo' ? (g.id === yo.jugador ? 'Completaste' : g.nombre + ' completó') + ' el tablero en ' + duracion(g.tiempo) + '.'
        : resultado.motivo === 'tiempo' ? 'Se acabó el tiempo: gana quien quedó más cerca de la meta, según la distancia real de cada tablero.'
        : 'Tu rival salió de la partida.';
      const t = el('table', { clase: 'resultados' }, el('thead', {}, el('tr', {}, el('th', { texto: 'Jugador' }), el('th', { texto: 'Movimientos' }), el('th', { texto: 'Le faltaban' }))));
      const cuerpo = el('tbody');
      for (const j of resultado.jugadores) {
        cuerpo.append(el('tr', { clase: j.id === resultado.ganador ? 'gano' : '' },
          el('td', { texto: j.nombre + (j.id === yo.jugador ? ' (tú)' : '') }),
          el('td', { clase: 'num', texto: String(j.movs) }),
          el('td', { clase: 'num', texto: j.faltaban === 0 ? '0 · completó' : j.faltaban == null ? '—' : movimientos(j.faltaban) })));
      }
      t.append(cuerpo);
      c.append(el('p', { texto: motivo }), t,
        resultado.motivo === 'abandono' ? el('button', { clase: 'b principal', id: 'otraPartida', texto: 'Volver a la sala', alClick: () => { resultado = null; pintar(); } })
        : anfitrion ? el('button', { clase: 'b principal', id: 'otraPartida', texto: 'Otra partida', alClick: async () => {
          await api('/api/otra', { sala: yo.sala, jugador: yo.jugador });
          resultado = null; pintar();
        } }) : el('p', { clase: 'nota', texto: 'Esperando a que ' + nombreDe(foto.anfitrion) + ' decida si juegan otra.' }),
        salir);
      return;
    }

    $('salaTitulo').textContent = 'Sala ' + foto.codigo;
    const dir = info && info.direcciones && info.direcciones.length ? 'http://' + info.direcciones[0] + ':' + info.puerto : location.origin;
    c.append(
      el('p', { clase: 'codigo num', 'aria-label': 'Código de la sala ' + foto.codigo.split('').join(' '), texto: foto.codigo }),
      el('p', { clase: 'nota' }, 'En el otro aparato abre ', el('b', { texto: dir }), ', entra a «Dos jugadores» y escribe este código.'),
      lista);
    if (anfitrion) {
      const listos = foto.jugadores.length === 2 && foto.jugadores.every(j => j.conectado);
      c.append(
        el('div', { clase: 'dos-campos' }, selector('nivelSala', NIVELES, foto.config.nivel, 'Tablero'), selector('tiempoSala', TIEMPOS, foto.config.segundos, 'Tiempo')),
        el('button', { clase: 'b principal', id: 'empezarSala', texto: 'Empezar', disabled: !listos, alClick: async () => {
          const r = await api('/api/empezar', { sala: yo.sala, jugador: yo.jugador, nivel: $('nivelSala').value, segundos: +$('tiempoSala').value });
          if (!r.ok) { error = r.error; pintar(); }
        } }));
    } else {
      c.append(el('p', { clase: 'nota', texto: 'Esperando a que ' + nombreDe(foto.anfitrion) + ' elija el tablero y el tiempo, y empiece.' }));
    }
    c.append(err, salir);
  }
  function pintarBoton() {
    const b = $('tabDos');
    if (b) b.textContent = yo && foto ? 'Dos jugadores · ' + foto.codigo : 'Dos jugadores';
  }
  function abrir() { if (enSala()) pintar(); else location.hash = '#/dos'; }

  if (conServidor) {
    fetch('/api/hola').then(r => r.json()).then(d => { info = d; if (enSala()) pintar(); }).catch(() => {});
    const antes = guardado.leer('taquin.sala', true);
    if (antes && antes.sala && antes.jugador) { yo = antes; conectar(); }
  }
  if (enSala()) pintar();

  return {
    permite(antes, s) {
      if (!juego || poniendo || antes === s) return true;
      if (!corriendo()) return false;
      const za = antes.indexOf('0'), zb = s.indexOf('0');
      return VECINOS[za].includes(zb) && cambia(antes, za, zb) === s;
    },
    alCambiar(antes, s) {
      if (!juego || poniendo || antes === s || juego.terminado) return;
      pendientes.push(s);
      enviar();
    },
    avisoBloqueo() {
      if (!juego || corriendo()) return false;
      decirMensaje(juego.terminado ? 'La partida ya terminó.' : 'Espera la cuenta…', 1200);
      return true;
    },
    enJuego: () => !!juego,
    alVer(v) { if (v === 'dos') pintar(); },
    estado: () => ({ yo, foto, juego, resultado, falso, huecoRival }),
    abrir,
  };
})();
