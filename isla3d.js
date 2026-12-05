'use strict';
/* La isla en 3D de verdad: WebGL con Three.js (r149, guardado en esta carpeta para que funcione sin internet).
   Solo presenta. Un toque sobre una pieza llega a la lógica por el mismo botón de la ficha
   (opciones.alTocar(v), que hace fichas[v].click()), y lo que se dibuja sale de pintar(estado, meta, vecinos).
   Arrastrar gira la isla; pellizcar (o los botones + y −) acerca; doble clic vuelve a la vista inicial. */
window.Isla3D = (function () {
  if (typeof THREE === 'undefined') return null;
  try {
    const c = document.createElement('canvas');
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) return null;
  } catch (e) { return null; }

  const PASO = 1.08;          // de una casilla a la siguiente
  const LADO = 0.98;          // una ficha
  const ALTO = 0.3;           // lo alto de una ficha
  const PATIO = 0.08;         // lo alto del patio de grava donde van las casillas
  const ISLA = 5.1;           // el ancho de la isla
  const INICIAL = { az: 0.5, pol: 0.98, zoom: 1 };
  const POL_MIN = 0.12, POL_MAX = 1.68, ZOOM_MIN = 0.55, ZOOM_MAX = 1.8;

  // Un azar con semilla: la roca y las piedras salen igual cada vez.
  let semilla = 20261020;
  const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  const limitar = (x, a, b) => Math.max(a, Math.min(b, x));

  function rectRedondo(w, d, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -d / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
    s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }
  // Un bloque de esquinas redondas y cantos biselados, de y = 0 a y = h.
  function bloque(w, h, d, r, b) {
    const g = new THREE.ExtrudeGeometry(rectRedondo(w - 2 * b, d - 2 * b, Math.max(r - b, 0.001)), {
      depth: Math.max(h - 2 * b, 0.001), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 8,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, b, 0);
    return g;
  }
  // Pinta cada triángulo de un color de la lista (low-poly).
  function colorearCaras(g, colores) {
    g = g.index ? g.toNonIndexed() : g;
    const n = g.attributes.position.count, c = new Float32Array(n * 3), col = new THREE.Color();
    for (let i = 0; i < n; i += 3) {
      col.set(colores[(azar() * colores.length) | 0]);
      for (let k = 0; k < 3; k++) { c[(i + k) * 3] = col.r; c[(i + k) * 3 + 1] = col.g; c[(i + k) * 3 + 2] = col.b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    return g;
  }
  // Mueve los vértices un poco al azar; los que coinciden (las costuras) se mueven juntos.
  function arrugar(g, cuanto, fijo) {
    const p = g.attributes.position, hechos = new Map();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const llave = x.toFixed(3) + ',' + y.toFixed(3) + ',' + z.toFixed(3);
      if (!hechos.has(llave)) hechos.set(llave, fijo && fijo(x, y, z) ? [0, 0, 0] : [(azar() - 0.5) * cuanto, (azar() - 0.5) * cuanto, (azar() - 0.5) * cuanto]);
      const d = hechos.get(llave);
      p.setXYZ(i, x + d[0], y + d[1], z + d[2]);
    }
    return g;
  }

  // opciones.rival: la isla del otro jugador en una partida. Sin números en las fichas (ni la semillita), sin
  // toques ni arrastre, girando sola despacio y a menor resolución (la página además la desenfoca).
  function crear(contenedor, opciones) {
    if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;   // los colores hex son sRGB, como en el CSS
    const quieto = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
    const rival = !!opciones.rival;
    semilla = 20261020;   // las dos islas salen iguales

    const renderer = new THREE.WebGLRenderer({ antialias: !rival, alpha: true });
    renderer.setPixelRatio(rival ? Math.min(window.devicePixelRatio || 1, 1) : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);
    const lienzo = renderer.domElement;
    lienzo.setAttribute('aria-hidden', 'true');
    contenedor.prepend(lienzo);

    const escena = new THREE.Scene();
    const camara = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    const objetivo = new THREE.Vector3(0, -0.55, 0);

    // ------------------------------------------------------------ la luz: cielo salvia, tierra tibia y un sol bajo
    escena.add(new THREE.HemisphereLight(0xf1f5ee, 0xb9a585, 0.5));
    const sol = new THREE.DirectionalLight(0xfff2de, 0.9);
    sol.position.set(4.2, 9, 3.2);
    sol.castShadow = true;
    sol.shadow.mapSize.set(rival ? 1024 : 2048, rival ? 1024 : 2048);
    Object.assign(sol.shadow.camera, { left: -4.2, right: 4.2, top: 4.2, bottom: -4.2, near: 2, far: 22 });
    sol.shadow.bias = -0.0005;
    sol.shadow.normalBias = 0.02;
    escena.add(sol);

    const mate = (color, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.88, metalness: 0 }, extra));
    const plano = (color, extra) => mate(color, Object.assign({ flatShading: true }, extra));
    const conSombra = (m, recibe) => { m.castShadow = true; m.receiveShadow = !!recibe; return m; };

    // ------------------------------------------------------------ la isla: pasto, tierra y la roca que cuelga
    const isla = new THREE.Group();
    escena.add(isla);
    const pasto = new THREE.Mesh(bloque(ISLA, 0.16, ISLA, 0.55, 0.05), mate(0xb6d0bf));
    pasto.position.y = -0.16;
    pasto.receiveShadow = true;
    isla.add(pasto);
    const tierra = new THREE.Mesh(bloque(ISLA - 0.12, 0.44, ISLA - 0.12, 0.5, 0.03), [mate(0xb39874), mate(0xc9b28b)]);
    tierra.position.y = -0.6;
    isla.add(tierra);

    const geoRoca = new THREE.ConeGeometry(2.3, 2.9, 9, 4);
    geoRoca.rotateX(Math.PI);                         // la punta hacia abajo
    arrugar(geoRoca, 0.55, (x, y) => y > 1.4);        // el borde de arriba queda pegado a la tierra
    const roca = new THREE.Mesh(colorearCaras(geoRoca, ['#a58b6b', '#b89f7d', '#94795c', '#c2aa86', '#8d7458', '#a2896a', '#7f684f']),
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    roca.position.y = -0.6 - 1.45;
    isla.add(roca);
    for (const [x, y, z, r] of [[1.35, -0.95, 1.05, 0.42], [-1.25, -1.0, -0.7, 0.32], [0.3, -0.9, -1.55, 0.26]]) {
      const g = colorearCaras(arrugar(new THREE.DodecahedronGeometry(r, 0), r * 0.4), ['#9c8264', '#b49a77', '#8a7257']);
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
      m.position.set(x, y, z);
      isla.add(m);
    }
    const cristal = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), plano(0xc4674b, { emissive: 0x5a2416, emissiveIntensity: 0.4 }));
    cristal.scale.y = 1.6;
    cristal.position.y = -0.6 - 2.9 - 0.1;
    isla.add(cristal);

    // el patio de grava y las nueve casillas
    const patio = new THREE.Mesh(bloque(3 * PASO + 0.36, PATIO, 3 * PASO + 0.36, 0.26, 0.02), mate(0xe8dcc2));
    patio.receiveShadow = true;
    isla.add(patio);
    const geoPozo = new THREE.ShapeGeometry(rectRedondo(LADO + 0.02, LADO + 0.02, 0.15), 6);
    geoPozo.rotateX(-Math.PI / 2);
    const matPozo = mate(0xd4c7aa);
    const celda = i => ({ x: (i % 3 - 1) * PASO, z: (((i / 3) | 0) - 1) * PASO });
    for (let i = 0; i < 9; i++) {
      const p = new THREE.Mesh(geoPozo, matPozo);
      const c = celda(i);
      p.position.set(c.x, PATIO + 0.001, c.z);
      p.receiveShadow = true;
      isla.add(p);
    }

    // ------------------------------------------------------------ el jardín, en la orilla (no estorba a las casillas)
    function pino(x, z, s) {
      const g = new THREE.Group();
      g.add(conSombra(new THREE.Mesh(new THREE.CylinderGeometry(0.05 * s, 0.065 * s, 0.24 * s, 6), plano(0x8a6f52))));
      g.children[0].position.y = 0.12 * s;
      const abajo = conSombra(new THREE.Mesh(new THREE.ConeGeometry(0.34 * s, 0.62 * s, 7), plano(0x6f9480)));
      abajo.position.y = 0.2 * s + 0.31 * s;
      const arriba = conSombra(new THREE.Mesh(new THREE.ConeGeometry(0.25 * s, 0.48 * s, 7), plano(0x86a994)));
      arriba.position.y = 0.2 * s + 0.5 * s + 0.24 * s;
      arriba.rotation.y = 0.4;
      g.add(abajo, arriba);
      g.position.set(x, 0, z);
      isla.add(g);
    }
    pino(-2.12, -2.1, 1.2); pino(-2.2, -1.32, 0.85); pino(-1.38, -2.22, 0.78); pino(2.18, 1.1, 0.7);

    (function casita() {
      const g = new THREE.Group();
      const cuerpo = conSombra(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.4, 0.46), plano(0xefe6d2)), true);
      cuerpo.position.y = 0.2;
      const techo = conSombra(new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.34, 4), plano(0xc4674b)));
      techo.rotation.y = Math.PI / 4;
      techo.scale.set(1, 1, 0.85);
      techo.position.y = 0.4 + 0.17;
      const puerta = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.2), plano(0x5f7b86));
      puerta.position.set(0.05, 0.1, 0.231);
      const ventana = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.09), plano(0xf6f1e5, { emissive: 0xf3d9a4, emissiveIntensity: 0.35 }));
      ventana.position.set(-0.15, 0.24, 0.231);
      g.add(cuerpo, techo, puerta, ventana);
      g.position.set(2.1, 0, -2.08);
      g.rotation.y = -0.35;
      isla.add(g);
    })();

    for (const [x, z, r, c] of [[2.12, 2.08, 0.24, 0x8fae9a], [1.86, 2.22, 0.16, 0x7a9c87], [-2.2, 1.9, 0.18, 0x93b39e], [-0.6, 2.24, 0.13, 0x8fae9a]]) {
      const m = conSombra(new THREE.Mesh(arrugar(new THREE.IcosahedronGeometry(r, 0), r * 0.25), plano(c)));
      m.position.set(x, r * 0.7, z);
      m.scale.y = 0.8;
      isla.add(m);
    }
    for (let k = 0; k < 9; k++) {   // piedritas en la orilla
      const lado = k % 4, t = (azar() - 0.5) * 4.2, o = 2.05 + azar() * 0.35;
      const x = lado === 0 ? t : lado === 1 ? o : lado === 2 ? t : -o, z = lado === 0 ? o : lado === 1 ? t : lado === 2 ? -o : t;
      if (Math.abs(x) > 2.4 || Math.abs(z) > 2.4) continue;
      const m = conSombra(new THREE.Mesh(arrugar(new THREE.DodecahedronGeometry(0.06 + azar() * 0.05, 0), 0.03), plano(0xd9d2c0)));
      m.position.set(x, 0.02, z);
      m.scale.y = 0.55;
      isla.add(m);
    }
    for (const [x, z, c] of [[-0.95, 2.12, 0xc4674b], [-0.82, 2.3, 0xc39b55], [-1.1, 2.32, 0xf6f1e5], [0.4, 2.18, 0xc4674b], [0.55, 2.34, 0xf6f1e5], [2.25, -0.3, 0xc39b55], [2.3, -0.12, 0xc4674b]]) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), plano(c));
      m.position.set(x, 0.07, z);
      m.castShadow = true;
      isla.add(m);
    }

    // ------------------------------------------------------------ las nubes, que dan vueltas despacio alrededor
    const nubes = [];
    const matNube = mate(0xfbfaf5, { roughness: 1, transparent: true, opacity: 0.92 });
    for (const [ang, rad, y, s] of [[0.6, 4.3, -2.6, 0.75], [2.5, 4.6, 0.9, 0.6], [4.3, 4.4, -1.6, 0.85]]) {
      const g = new THREE.Group();
      for (const [x, yy, z, r] of [[0, 0, 0, 0.55], [0.6, 0.12, 0.05, 0.45], [-0.55, -0.05, 0.1, 0.4], [0.2, 0.3, -0.1, 0.38], [1.05, -0.08, 0, 0.3]]) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), matNube);
        m.position.set(x, yy, z);
        g.add(m);
      }
      g.scale.set(s, s * 0.7, s);
      nubes.push({ g, ang, rad, y });
      escena.add(g);
    }

    // ------------------------------------------------------------ las fichas
    const geoFicha = bloque(LADO, ALTO, LADO, 0.17, 0.06);
    const matFicha = mate(0xf6f1e5, { roughness: 0.6 });
    const geoCara = new THREE.PlaneGeometry(LADO * 0.86, LADO * 0.86);
    geoCara.rotateX(-Math.PI / 2);
    const anilloForma = rectRedondo(LADO + 0.085, LADO + 0.085, 0.2);
    anilloForma.holes.push(rectRedondo(LADO + 0.01, LADO + 0.01, 0.16));
    const geoAnillo = new THREE.ShapeGeometry(anilloForma, 6);
    geoAnillo.rotateX(-Math.PI / 2);
    const matAnillo = new THREE.MeshBasicMaterial({ color: 0xc4674b });

    const F = [];
    const tocables = [];
    for (let v = 1; v <= 8; v++) {
      const g = new THREE.Group();
      const cuerpo = new THREE.Mesh(geoFicha, matFicha);
      cuerpo.castShadow = cuerpo.receiveShadow = true;
      const dibujo = document.createElement('canvas');
      dibujo.width = dibujo.height = 256;
      const tex = new THREE.CanvasTexture(dibujo);
      tex.encoding = THREE.sRGBEncoding;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const cara = new THREE.Mesh(geoCara, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7 }));
      cara.position.y = ALTO + 0.002;
      const anillo = new THREE.Mesh(geoAnillo, matAnillo);
      anillo.position.y = 0.003;
      anillo.visible = false;
      cuerpo.userData.v = cara.userData.v = v;
      g.add(cuerpo, cara, anillo);
      isla.add(g);
      tocables.push(cuerpo, cara);
      F[v] = { v, g, dibujo, tex, anillo, x: 0, z: 0, desde: { x: 0, z: 0 }, hacia: null, t0: 0, dur: 0, alza: 0, k: 0,
        bien: false, movible: false, resaltada: null, sacudida: -1 };
    }
    function dibujarNumero(f) {
      const resaltada = f === sobre && f.movible || f === enfocada;
      const clave = resaltada + '|' + f.bien;
      if (f.resaltada === clave) return;
      f.resaltada = clave;
      const c = f.dibujo.getContext('2d');
      c.clearRect(0, 0, 256, 256);
      if (rival) { f.tex.needsUpdate = true; return; }   // la del rival: fichas lisas, no se sabe cuál es cuál
      c.fillStyle = resaltada ? '#c4674b' : '#26393f';
      c.font = '400 150px Fraunces, "Iowan Old Style", Georgia, serif';
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      const t = String(f.v), m = c.measureText(t);
      const alto = (m.actualBoundingBoxAscent || 105) - (m.actualBoundingBoxDescent || 0);
      c.fillText(t, 128, 128 + alto / 2);
      if (f.bien) { c.fillStyle = '#7e9f8a'; c.beginPath(); c.arc(218, 38, 11, 0, Math.PI * 2); c.fill(); }   // la semillita: ya está en su lugar
      f.tex.needsUpdate = true;
    }
    if (document.fonts && document.fonts.load) {
      document.fonts.load('400 150px Fraunces').then(() => { for (let v = 1; v <= 8; v++) { F[v].resaltada = null; dibujarNumero(F[v]); } }, () => {});
    }

    // ------------------------------------------------------------ lo que pide la página
    let primera = true, sobre = null, enfocada = null, olaT0 = -1;
    function pintar(s, meta, vecinos) {
      const t = performance.now();
      for (let i = 0; i < 9; i++) {
        const v = +s[i];
        if (!v) continue;
        const f = F[v], c = celda(i);
        if (!f.hacia || f.hacia.x !== c.x || f.hacia.z !== c.z) {
          f.desde = { x: f.hacia ? f.x : c.x, z: f.hacia ? f.z : c.z };
          f.hacia = c;
          f.t0 = t;
          f.dur = primera || quieto.matches ? 0 : 260;
        }
        f.k = i;
        f.bien = meta[i] === s[i];
        f.movible = vecinos.includes(i);
        dibujarNumero(f);
      }
      primera = false;
    }
    function rechazar(v) { if (F[v] && !quieto.matches) F[v].sacudida = performance.now(); }
    function ola() { if (!quieto.matches) olaT0 = performance.now(); }
    function enfocar(v) {
      enfocada = F[v] || null;
      for (let k = 1; k <= 8; k++) { F[k].anillo.visible = F[k] === enfocada; dibujarNumero(F[k]); }
    }

    // ------------------------------------------------------------ la cámara: girar, inclinar, acercar
    const vista = Object.assign({}, INICIAL);
    let base = 13, velAz = 0, velPol = 0, regreso = null;
    function ajustar() {
      const w = contenedor.clientWidth, h = contenedor.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camara.aspect = w / h;
      const vfov = camara.fov * Math.PI / 180, hfov = 2 * Math.atan(Math.tan(vfov / 2) * camara.aspect);
      base = 4.05 / Math.sin(Math.min(vfov, hfov) / 2);
      camara.updateProjectionMatrix();
    }
    function colocarCamara() {
      const R = base * vista.zoom;
      camara.position.set(
        objetivo.x + R * Math.sin(vista.pol) * Math.sin(vista.az),
        objetivo.y + R * Math.cos(vista.pol),
        objetivo.z + R * Math.sin(vista.pol) * Math.cos(vista.az));
      camara.lookAt(objetivo);
    }
    const rayo = new THREE.Raycaster(), puntero = new THREE.Vector2();
    function fichaEn(x, y) {
      const r = lienzo.getBoundingClientRect();
      puntero.set((x - r.left) / r.width * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
      rayo.setFromCamera(puntero, camara);
      const h = rayo.intersectObjects(tocables, false)[0];
      return h ? h.object.userData.v : 0;
    }
    function vistaInicial() { regreso = { desde: Object.assign({}, vista), t0: performance.now() }; velAz = velPol = 0; }

    const punteros = new Map();
    let arrastre = false, ultimoMov = 0, pellizco = null;
    if (rival) lienzo.style.pointerEvents = 'none';
    else lienzo.addEventListener('pointerdown', e => {
      if (e.button !== undefined && e.button > 0) return;
      try { lienzo.setPointerCapture(e.pointerId); } catch (_) {}
      punteros.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
      if (punteros.size === 1) { arrastre = false; velAz = velPol = 0; regreso = null; }
      if (punteros.size === 2) {
        arrastre = true;
        const [a, b] = [...punteros.values()];
        pellizco = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: vista.zoom, y: (a.y + b.y) / 2 };
      }
    });
    lienzo.addEventListener('pointermove', e => {
      const p = punteros.get(e.pointerId);
      if (!p) {   // pasar por encima: la pieza que se puede mover se levanta
        const v = fichaEn(e.clientX, e.clientY), f = F[v] || null;
        if (f !== sobre) { const antes = sobre; sobre = f; if (antes) dibujarNumero(antes); if (f) dibujarNumero(f); }
        lienzo.style.cursor = f && f.movible ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (punteros.size === 2 && pellizco) {
        const [a, b] = [...punteros.values()];
        vista.zoom = limitar(pellizco.zoom * pellizco.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), ZOOM_MIN, ZOOM_MAX);
        const my = (a.y + b.y) / 2;
        vista.pol = limitar(vista.pol - (my - pellizco.y) * 0.006, POL_MIN, POL_MAX);
        pellizco.y = my;
        return;
      }
      if (!arrastre && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 6) { arrastre = true; lienzo.style.cursor = 'grabbing'; }
      if (!arrastre) return;
      const t = performance.now(), dt = Math.max(8, t - ultimoMov) / 1000;
      ultimoMov = t;
      vista.az -= dx * 0.0085;
      vista.pol = limitar(vista.pol - dy * 0.0065, POL_MIN, POL_MAX);
      velAz = -dx * 0.0085 / dt;
      velPol = -dy * 0.0065 / dt;
    });
    function soltar(e, cancelado) {
      const p = punteros.get(e.pointerId);
      if (!p) return;
      punteros.delete(e.pointerId);
      if (punteros.size < 2) pellizco = null;
      if (!cancelado && !arrastre && punteros.size === 0) {
        const v = fichaEn(e.clientX, e.clientY);
        if (v) opciones.alTocar(v);
      }
      if (performance.now() - ultimoMov > 90) velAz = velPol = 0;   // se detuvo antes de soltar: sin inercia
      if (punteros.size === 0) lienzo.style.cursor = 'grab';
    }
    lienzo.addEventListener('pointerup', e => soltar(e, false));
    lienzo.addEventListener('pointercancel', e => soltar(e, true));
    lienzo.addEventListener('pointerleave', () => { if (sobre && !punteros.size) { const antes = sobre; sobre = null; dibujarNumero(antes); } });
    lienzo.addEventListener('dblclick', e => { if (!fichaEn(e.clientX, e.clientY)) vistaInicial(); });
    lienzo.addEventListener('wheel', e => {     // el pellizco del trackpad llega como rueda con ctrl; la rueda sola sigue bajando la página
      if (!e.ctrlKey) return;
      e.preventDefault();
      vista.zoom = limitar(vista.zoom * Math.exp(e.deltaY * 0.01), ZOOM_MIN, ZOOM_MAX);
    }, { passive: false });

    // los botones de la vista (para el teclado y para quien no arrastra)
    const accion = {
      izq: () => { regreso = null; velAz = -2.6; },
      der: () => { regreso = null; velAz = 2.6; },
      acercar: () => { vista.zoom = limitar(vista.zoom / 1.18, ZOOM_MIN, ZOOM_MAX); },
      alejar: () => { vista.zoom = limitar(vista.zoom * 1.18, ZOOM_MIN, ZOOM_MAX); },
      inicial: vistaInicial,
    };
    contenedor.querySelectorAll('[data-vista]').forEach(b => b.addEventListener('click', () => accion[b.dataset.vista]()));

    // ------------------------------------------------------------ cada cuadro
    let antes = performance.now(), visible = true, vivo = true;
    if ('IntersectionObserver' in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(contenedor);
    if ('ResizeObserver' in window) new ResizeObserver(ajustar).observe(contenedor); else addEventListener('resize', ajustar);
    ajustar();
    lienzo.addEventListener('webglcontextlost', e => { e.preventDefault(); vivo = false; if (opciones.alPerder) opciones.alPerder(); });

    function cuadro(t) {
      if (!vivo) return;
      requestAnimationFrame(cuadro);
      const dt = Math.min(0.05, (t - antes) / 1000);
      antes = t;
      if (!visible) return;
      const mueve = !quieto.matches;

      if (regreso) {
        const q = Math.min(1, (t - regreso.t0) / 700), e = 1 - Math.pow(1 - q, 3);
        let dAz = ((INICIAL.az - regreso.desde.az) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;   // por el lado corto
        vista.az = regreso.desde.az + dAz * e;
        vista.pol = regreso.desde.pol + (INICIAL.pol - regreso.desde.pol) * e;
        vista.zoom = regreso.desde.zoom + (INICIAL.zoom - regreso.desde.zoom) * e;
        if (q >= 1) regreso = null;
      } else if (!punteros.size) {
        if (rival && mueve) vista.az += dt * 0.12;
        vista.az += velAz * dt;
        vista.pol = limitar(vista.pol + velPol * dt, POL_MIN, POL_MAX);
        const freno = Math.exp(-dt * 4.5);
        velAz *= freno; velPol *= freno;
        if (Math.abs(velAz) < 0.002) velAz = 0;
        if (Math.abs(velPol) < 0.002) velPol = 0;
      }
      colocarCamara();

      isla.position.y = mueve ? Math.sin(t / 1000 * Math.PI * 2 / 9) * 0.06 : 0;
      for (const n of nubes) {
        if (mueve) n.ang += dt * 0.025;
        n.g.position.set(Math.cos(n.ang) * n.rad, n.y + (mueve ? Math.sin(t / 2600 + n.rad) * 0.12 : 0), Math.sin(n.ang) * n.rad);
      }

      for (let v = 1; v <= 8; v++) {
        const f = F[v];
        if (!f.hacia) continue;
        const q = f.dur ? Math.min(1, (t - f.t0) / f.dur) : 1, e = 1 - Math.pow(1 - q, 3);
        f.x = f.desde.x + (f.hacia.x - f.desde.x) * e;
        f.z = f.desde.z + (f.hacia.z - f.desde.z) * e;
        const quiere = (f === sobre && f.movible && !punteros.size) || f === enfocada ? 0.1 : 0;
        f.alza += (quiere - f.alza) * (mueve ? 1 - Math.exp(-dt * 16) : 1);
        let y = f.alza, dx = 0;
        if (olaT0 >= 0) {
          const o = (t - olaT0 - f.k * 70) / 900;
          if (o > 0 && o < 1) y += 0.5 * Math.pow(Math.sin(Math.PI * o), 2);
        }
        if (f.sacudida >= 0) {
          const o = (t - f.sacudida) / 380;
          if (o < 1) dx = Math.sin(o * Math.PI * 5) * 0.07 * (1 - o); else f.sacudida = -1;
        }
        f.g.position.set(f.x + dx, PATIO + y, f.z);
      }
      if (olaT0 >= 0 && t - olaT0 > 8 * 70 + 900) olaT0 = -1;
      renderer.render(escena, camara);
    }
    requestAnimationFrame(cuadro);

    return {
      pintar, rechazar, ola, enfocar, vistaInicial,
      // para las pruebas: dónde se ve cada ficha, qué ficha hay en un punto y cómo está la cámara
      pantallaDe(v) {
        const r = lienzo.getBoundingClientRect(), p = new THREE.Vector3();
        F[v].g.updateMatrixWorld(true);
        F[v].g.localToWorld(p.set(0, ALTO, 0));
        p.project(camara);
        return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
      },
      fichaEn,
      posicion: v => ({ x: F[v].x, z: F[v].z }),
      celda,
      vista: () => Object.assign({}, vista),
      fijarVista(o) { Object.assign(vista, o); velAz = velPol = 0; regreso = null; },
      lienzo,
    };
  }
  return { crear };
})();
