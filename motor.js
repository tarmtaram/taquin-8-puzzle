// Motor del 8-puzzle: todos los métodos de búsqueda. Se usa dentro de un Web Worker en la página
// y en Node para las pruebas (module.exports al final).
'use strict';

const VECINOS = [[1, 3], [0, 2, 4], [1, 5], [0, 4, 6], [1, 3, 5, 7], [2, 4, 8], [3, 7], [4, 6, 8], [5, 7]];

function cambia(s, a, b) {
  const x = s.split('');
  const t = x[a]; x[a] = x[b]; x[b] = t;
  return x.join('');
}

function hijos(s) {
  const z = s.indexOf('0');
  return VECINOS[z].map(t => cambia(s, z, t));
}

// ------------------------------------------------------------------ solucionable
function inversiones(s) {
  const f = s.replace('0', '');
  let n = 0;
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) if (f[i] > f[j]) n++;
  return n;
}
// En 3×3 (ancho impar) mover una ficha nunca cambia la paridad de las inversiones.
function solucionable(s, meta) { return inversiones(s) % 2 === inversiones(meta) % 2; }

// ------------------------------------------------------------------ heurísticas
function posiciones(meta) {
  const p = new Array(9);
  for (let i = 0; i < 9; i++) p[+meta[i]] = i;
  return p;
}

function hDescolocadas(s, P) {
  let n = 0;
  for (let i = 0; i < 9; i++) if (s[i] !== '0' && P[+s[i]] !== i) n++;
  return n;
}

function hManhattan(s, P) {
  let d = 0;
  for (let i = 0; i < 9; i++) {
    const v = +s[i];
    if (v === 0) continue;
    const g = P[v];
    d += Math.abs(((i / 3) | 0) - ((g / 3) | 0)) + Math.abs((i % 3) - (g % 3));
  }
  return d;
}

// Conflicto lineal (Hansson, Mayer y Yung, 1991): en cada fila (y columna), las fichas que ya están en su fila
// meta pero en orden invertido tienen que salirse para dejar pasar a otra. Se suma 2 por cada ficha que hay que
// sacar: (cuántas hay) − (la subsecuencia creciente más larga). Así es admisible (contar 2 por cada PAREJA no lo es).
function lisLargo(a) {
  const d = [];
  for (const x of a) {
    let i = 0;
    while (i < d.length && d[i] < x) i++;
    d[i] = x;
  }
  return d.length;
}
function hConflicto(s, P) {
  let extra = 0;
  for (let r = 0; r < 3; r++) {
    const cols = [];
    for (let c = 0; c < 3; c++) {
      const v = +s[r * 3 + c];
      if (v !== 0 && ((P[v] / 3) | 0) === r) cols.push(P[v] % 3);
    }
    extra += 2 * (cols.length - lisLargo(cols));
  }
  for (let c = 0; c < 3; c++) {
    const filas = [];
    for (let r = 0; r < 3; r++) {
      const v = +s[r * 3 + c];
      if (v !== 0 && P[v] % 3 === c) filas.push((P[v] / 3) | 0);
    }
    extra += 2 * (filas.length - lisLargo(filas));
  }
  return hManhattan(s, P) + extra;
}

// La tabla exacta: BFS desde la meta por todo el espacio (181 440 estados). Es la «base de datos de patrones»
// perfecta: un patrón con las 8 fichas. h = la distancia verdadera.
const TABLAS = new Map();
function tablaExacta(meta) {
  if (TABLAS.has(meta)) return TABLAS.get(meta);
  const d = new Map([[meta, 0]]);
  let capa = [meta], k = 0;
  while (capa.length) {
    const sig = [];
    k++;
    for (const s of capa) for (const h of hijos(s)) if (!d.has(h)) { d.set(h, k); sig.push(h); }
    capa = sig;
  }
  TABLAS.set(meta, d);
  return d;
}

const HEURISTICAS = {
  cero: { nombre: 'h = 0', f: () => 0 },
  descolocadas: { nombre: 'Fichas fuera de lugar', f: hDescolocadas },
  manhattan: { nombre: 'Manhattan', f: hManhattan },
  conflicto: { nombre: 'Manhattan + conflicto lineal', f: hConflicto },
  exacta: { nombre: 'Tabla exacta (base de patrones)', f: null },
};
function heuristica(nombre, meta) {
  if (nombre === 'exacta') { const t = tablaExacta(meta); return s => t.get(s); }
  const P = posiciones(meta), f = HEURISTICAS[nombre].f;
  return s => f(s, P);
}

// ------------------------------------------------------------------ montículo (cola de prioridad)
class Monticulo {
  constructor(menor) { this.a = []; this.menor = menor; }
  get size() { return this.a.length; }
  push(x) {
    const a = this.a; a.push(x);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.menor(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], u = a.pop();
    if (a.length) {
      a[0] = u;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && this.menor(a[l], a[m])) m = l;
        if (r < a.length && this.menor(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
}

// ------------------------------------------------------------------ utilidades
function camino(padre, fin) {
  const c = [fin];
  let s = fin;
  while (padre.get(s) !== null) { s = padre.get(s); c.push(s); }
  return c.reverse();
}
function ahora() { return (typeof performance !== 'undefined' ? performance : Date).now(); }
const TOPE = 2000000;   // expansiones: más que esto y el método se rinde (no cuelga la página)
const SEGUNDOS = 8;     // ni más tiempo que esto
let hasta = Infinity;
// Cada 2048 expansiones: ¿ya se pasó del tiempo?
function vencido(exp) { return (exp & 2047) === 0 && ahora() > hasta; }
const RINDE = 'Se rindió: pasó el tope de ' + SEGUNDOS + ' s o de expansiones.';

function resultado(base, extra) { return Object.assign({ encontrado: false, camino: null, expandidos: 0, generados: 0, fronteraMax: 0, memoria: 0, nota: '' }, base, extra); }

// ------------------------------------------------------------------ sin información
function bfs(ini, meta) {
  if (ini === meta) return resultado({}, { encontrado: true, camino: [ini] });
  const padre = new Map([[ini, null]]);
  let cola = [ini], i = 0, exp = 0, gen = 0, fmax = 1;
  while (i < cola.length) {
    const s = cola[i++]; exp++;
    for (const h of hijos(s)) {
      gen++;
      if (padre.has(h)) continue;
      padre.set(h, s);
      if (h === meta) return resultado({}, { encontrado: true, camino: camino(padre, h), expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size });
      cola.push(h);
    }
    fmax = Math.max(fmax, cola.length - i);
  }
  return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size, nota: 'Se acabaron los estados.' });
}

function dfs(ini, meta) {
  // Búsqueda en profundidad de grafo: pila explícita y lista de visitados. Completa en un espacio finito,
  // pero el camino que encuentra es larguísimo.
  const padre = new Map([[ini, null]]);
  const pila = [ini];
  let exp = 0, gen = 0, fmax = 1;
  while (pila.length) {
    const s = pila.pop();
    if (s === meta) return resultado({}, { encontrado: true, camino: camino(padre, s), expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size });
    exp++;
    if (exp > TOPE || vencido(exp)) return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size, nota: RINDE });
    const hs = hijos(s);
    for (let k = hs.length - 1; k >= 0; k--) {
      const h = hs[k]; gen++;
      if (padre.has(h)) continue;
      padre.set(h, s);
      pila.push(h);
    }
    fmax = Math.max(fmax, pila.length);
  }
  return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size });
}

// Profundidad limitada: recursiva, sin lista de visitados (solo evita volver a un estado del camino actual).
function dls(ini, meta, limite, cuenta) {
  const enCamino = new Set([ini]), ruta = [ini];
  let cortado = false;
  function va(s, prof) {
    if (s === meta) return true;
    if (prof === limite) { cortado = true; return false; }
    cuenta.exp++;
    if (cuenta.exp > cuenta.tope || vencido(cuenta.exp)) throw new Error('tope');
    for (const h of hijos(s)) {
      cuenta.gen++;
      if (enCamino.has(h)) continue;
      enCamino.add(h); ruta.push(h);
      cuenta.fmax = Math.max(cuenta.fmax, ruta.length);
      if (va(h, prof + 1)) return true;
      enCamino.delete(h); ruta.pop();
    }
    return false;
  }
  const ok = va(ini, 0);
  return { ok, ruta: ok ? ruta.slice() : null, cortado };
}

function profundidadLimitada(ini, meta, limite) {
  const c = { exp: 0, gen: 0, fmax: 1, tope: TOPE };
  try {
    const r = dls(ini, meta, limite, c);
    return resultado({}, { encontrado: r.ok, camino: r.ruta, expandidos: c.exp, generados: c.gen, fronteraMax: c.fmax, memoria: c.fmax,
      nota: r.ok ? '' : (r.cortado ? 'No hay solución dentro del límite de ' + limite + '.' : 'Sin solución.') });
  } catch (e) {
    return resultado({}, { expandidos: c.exp, generados: c.gen, fronteraMax: c.fmax, memoria: c.fmax, nota: RINDE });
  }
}

function iddfs(ini, meta) {
  const c = { exp: 0, gen: 0, fmax: 1, tope: TOPE * 10 };
  try {
    for (let L = 0; L <= 40; L++) {
      const r = dls(ini, meta, L, c);
      if (r.ok) return resultado({}, { encontrado: true, camino: r.ruta, expandidos: c.exp, generados: c.gen, fronteraMax: c.fmax, memoria: c.fmax, nota: 'Llegó en la vuelta con límite ' + L + '.' });
      if (!r.cortado) break;
    }
  } catch (e) {
    return resultado({}, { expandidos: c.exp, generados: c.gen, fronteraMax: c.fmax, memoria: c.fmax, nota: RINDE });
  }
  return resultado({}, { expandidos: c.exp, generados: c.gen, fronteraMax: c.fmax, memoria: c.fmax, nota: 'Sin solución.' });
}

// Costo uniforme (Dijkstra). Con costo 1 por movimiento da lo mismo que BFS, pero con cola de prioridad.
function costoUniforme(ini, meta) { return mejorPrimero(ini, meta, () => 0, 1, 0); }

function bidireccional(ini, meta) {
  if (ini === meta) return resultado({}, { encontrado: true, camino: [ini] });
  const pa = new Map([[ini, null]]), pb = new Map([[meta, null]]);
  let fa = [ini], fb = [meta], exp = 0, gen = 0, fmax = 2;
  while (fa.length && fb.length) {
    // Se expande la frontera más chica, una capa completa.
    const deA = fa.length <= fb.length;
    const front = deA ? fa : fb, mio = deA ? pa : pb, otro = deA ? pb : pa;
    const sig = [];
    for (const s of front) {
      exp++;
      for (const h of hijos(s)) {
        gen++;
        if (mio.has(h)) continue;
        mio.set(h, s);
        if (otro.has(h)) {
          const ida = camino(pa, h);
          const vuelta = camino(pb, h).reverse();
          return resultado({}, { encontrado: true, camino: ida.concat(vuelta.slice(1)), expandidos: exp, generados: gen, fronteraMax: Math.max(fmax, fa.length + fb.length), memoria: pa.size + pb.size });
        }
        sig.push(h);
      }
    }
    if (deA) fa = sig; else fb = sig;
    fmax = Math.max(fmax, fa.length + fb.length);
  }
  return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: pa.size + pb.size, nota: 'Sin solución.' });
}

// ------------------------------------------------------------------ con información
// f = wg·g + wh·h. A*: (1, 1). Voraz: (0, 1). A* ponderado: (1, w). Costo uniforme: (1, 0).
function mejorPrimero(ini, meta, h, wg, wh) {
  const g = new Map([[ini, 0]]), padre = new Map([[ini, null]]), cerrados = new Set();
  const hi = h(ini);
  const cola = new Monticulo((a, b) => a.f < b.f || (a.f === b.f && a.h < b.h));
  cola.push({ s: ini, f: wg * 0 + wh * hi, h: hi });
  let exp = 0, gen = 0, fmax = 1;
  while (cola.size) {
    const n = cola.pop();
    if (cerrados.has(n.s)) continue;
    if (n.s === meta) return resultado({}, { encontrado: true, camino: camino(padre, n.s), expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size });
    cerrados.add(n.s); exp++;
    if (exp > TOPE || vencido(exp)) return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size, nota: RINDE });
    const gs = g.get(n.s) + 1;
    for (const x of hijos(n.s)) {
      gen++;
      if (cerrados.has(x)) continue;
      if (g.has(x) && g.get(x) <= gs) continue;
      g.set(x, gs); padre.set(x, n.s);
      const hx = h(x);
      cola.push({ s: x, f: wg * gs + wh * hx, h: hx });
    }
    fmax = Math.max(fmax, cola.size);
  }
  return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: padre.size, nota: 'Sin solución.' });
}

// IDA* (Korf, 1985): profundización iterativa con cota en f = g + h. Memoria lineal.
function idaEstrella(ini, meta, h) {
  const ruta = [ini], enCamino = new Set([ini]);
  let exp = 0, gen = 0, fmax = 1;
  let cota = h(ini);
  function va(s, gs) {
    const f = gs + h(s);
    if (f > cota) return f;
    if (s === meta) return -1;
    exp++;
    if (exp > TOPE * 5 || vencido(exp)) throw new Error('tope');
    let min = Infinity;
    for (const x of hijos(s)) {
      gen++;
      if (enCamino.has(x)) continue;
      ruta.push(x); enCamino.add(x);
      fmax = Math.max(fmax, ruta.length);
      const t = va(x, gs + 1);
      if (t === -1) return -1;
      if (t < min) min = t;
      ruta.pop(); enCamino.delete(x);
    }
    return min;
  }
  let vueltas = 0;
  try {
    for (;;) {
      vueltas++;
      const t = va(ini, 0);
      if (t === -1) return resultado({}, { encontrado: true, camino: ruta.slice(), expandidos: exp, generados: gen, fronteraMax: fmax, memoria: fmax, nota: vueltas + ' vueltas; la última con cota ' + cota + '.' });
      if (t === Infinity) break;
      cota = t;
    }
  } catch (e) {
    return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: fmax, nota: RINDE });
  }
  return resultado({}, { expandidos: exp, generados: gen, fronteraMax: fmax, memoria: fmax, nota: 'Sin solución.' });
}

// ------------------------------------------------------------------ búsqueda local
// No guardan árbol: solo el estado actual. Pueden quedarse atoradas.
function quitarVueltas(c) {
  const out = [], donde = new Map();
  for (const s of c) {
    if (donde.has(s)) {
      const k = donde.get(s);
      for (const x of out.splice(k + 1)) donde.delete(x);
    } else { donde.set(s, out.length); out.push(s); }
  }
  return out;
}

function escalada(ini, meta, h) {
  let s = ini, exp = 0, gen = 0;
  const ruta = [s];
  while (s !== meta) {
    exp++;
    let mejor = null, hm = h(s);
    for (const x of hijos(s)) { gen++; const hx = h(x); if (hx < hm) { hm = hx; mejor = x; } }
    if (!mejor) return resultado({}, { camino: ruta, expandidos: exp, generados: gen, fronteraMax: 1, memoria: 1, nota: 'Se atoró en un mínimo local (h = ' + h(s) + '): ningún vecino mejora.' });
    s = mejor; ruta.push(s);
  }
  return resultado({}, { encontrado: true, camino: ruta, expandidos: exp, generados: gen, fronteraMax: 1, memoria: 1 });
}

// Recocido simulado: acepta pasos peores con probabilidad e^(−Δ/T); T baja poco a poco. Semilla fija para que
// la comparación se pueda repetir.
function recocido(ini, meta, h, semilla) {
  let r = semilla >>> 0 || 1;
  const azar = () => { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; return (r >>> 0) / 4294967296; };
  let s = ini, hs = h(s), T = 4, exp = 0, gen = 0;
  const ruta = [s];
  const pasos = 300000;
  for (let i = 0; i < pasos && s !== meta; i++) {
    exp++;
    const hs2 = hijos(s), x = hs2[(azar() * hs2.length) | 0]; gen++;
    const hx = h(x), d = hx - hs;
    if (d <= 0 || azar() < Math.exp(-d / T)) { s = x; hs = hx; ruta.push(s); }
    T = Math.max(0.05, T * 0.99997);
  }
  const limpio = quitarVueltas(ruta);
  if (s !== meta) return resultado({}, { camino: limpio, expandidos: exp, generados: gen, fronteraMax: 1, memoria: 1, nota: 'No llegó en ' + pasos.toLocaleString('es-MX') + ' pasos (h final = ' + hs + ').' });
  return resultado({}, { encontrado: true, camino: limpio, expandidos: exp, generados: gen, fronteraMax: 1, memoria: 1,
    nota: 'Dio ' + (ruta.length - 1).toLocaleString('es-MX') + ' pasos; quitando las vueltas, quedan ' + (limpio.length - 1).toLocaleString('es-MX') + '.' });
}

// ------------------------------------------------------------------ el catálogo
const METODOS = [
  { id: 'bfs', grupo: 'Sin información', nombre: 'Anchura (BFS)', optimo: true, correr: (i, m) => bfs(i, m) },
  { id: 'dfs', grupo: 'Sin información', nombre: 'Profundidad (DFS)', optimo: false, correr: (i, m) => dfs(i, m) },
  { id: 'dls', grupo: 'Sin información', nombre: 'Profundidad limitada (31)', optimo: false, correr: (i, m) => profundidadLimitada(i, m, 31) },
  { id: 'iddfs', grupo: 'Sin información', nombre: 'Profundización iterativa (IDDFS)', optimo: true, correr: (i, m) => iddfs(i, m) },
  { id: 'ucs', grupo: 'Sin información', nombre: 'Costo uniforme (Dijkstra)', optimo: true, correr: (i, m) => costoUniforme(i, m) },
  { id: 'bidi', grupo: 'Sin información', nombre: 'Bidireccional', optimo: true, correr: (i, m) => bidireccional(i, m) },
  { id: 'voraz', grupo: 'Con heurística', nombre: 'Voraz (primero el mejor)', optimo: false, correr: (i, m) => mejorPrimero(i, m, heuristica('conflicto', m), 0, 1) },
  { id: 'a1', grupo: 'Con heurística', nombre: 'A* · fichas fuera de lugar', optimo: true, correr: (i, m) => mejorPrimero(i, m, heuristica('descolocadas', m), 1, 1) },
  { id: 'a2', grupo: 'Con heurística', nombre: 'A* · Manhattan', optimo: true, correr: (i, m) => mejorPrimero(i, m, heuristica('manhattan', m), 1, 1) },
  { id: 'a3', grupo: 'Con heurística', nombre: 'A* · Manhattan + conflicto lineal', optimo: true, correr: (i, m) => mejorPrimero(i, m, heuristica('conflicto', m), 1, 1) },
  { id: 'a4', grupo: 'Con heurística', nombre: 'A* · tabla exacta', optimo: true, correr: (i, m) => mejorPrimero(i, m, heuristica('exacta', m), 1, 1) },
  { id: 'aw', grupo: 'Con heurística', nombre: 'A* ponderado (w = 2)', optimo: false, correr: (i, m) => mejorPrimero(i, m, heuristica('conflicto', m), 1, 2) },
  { id: 'ida', grupo: 'Con heurística', nombre: 'IDA* · conflicto lineal', optimo: true, correr: (i, m) => idaEstrella(i, m, heuristica('conflicto', m)) },
  { id: 'esc', grupo: 'Búsqueda local', nombre: 'Escalada (hill climbing)', optimo: false, correr: (i, m) => escalada(i, m, heuristica('manhattan', m)) },
  { id: 'rs', grupo: 'Búsqueda local', nombre: 'Recocido simulado', optimo: false, correr: (i, m) => recocido(i, m, heuristica('manhattan', m), 2026) },
];

function correr(id, ini, meta) {
  const m = METODOS.find(x => x.id === id);
  const t0 = ahora();
  hasta = t0 + SEGUNDOS * 1000;
  const r = m.correr(ini, meta);
  hasta = Infinity;
  r.ms = ahora() - t0;
  r.id = id;
  r.movimientos = r.camino ? r.camino.length - 1 : null;
  return r;
}

// La distribución completa: cuántos estados hay a cada distancia de la meta.
function distribucion(meta) {
  const t = tablaExacta(meta), cuenta = [];
  let lejanos = [];
  for (const [s, d] of t) {
    cuenta[d] = (cuenta[d] || 0) + 1;
    if (d === cuenta.length - 1) {
      if (lejanos.length && t.get(lejanos[0]) < d) lejanos = [];
      lejanos.push(s);
    }
  }
  const max = cuenta.length - 1;
  return { cuenta, total: t.size, max, lejanos: [...t].filter(([, d]) => d === max).map(([s]) => s) };
}

if (typeof module !== 'undefined') module.exports = { METODOS, correr, distribucion, solucionable, inversiones, hijos, heuristica, tablaExacta };
