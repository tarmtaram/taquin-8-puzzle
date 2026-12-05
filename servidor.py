"""Taquín en red local: sirve la página y hace de árbitro de las partidas de dos jugadores.

Uso:  python3 servidor.py            (puerto 8080)
      python3 servidor.py 9000       (otro puerto)

Luego, en cada aparato de la misma red, abrir la dirección que imprime (http://192.168.x.x:8080).

El árbitro es el servidor, no los navegadores:
  · escoge el mismo tablero para los dos, a la distancia pedida de la meta;
  · revisa que cada movimiento sea legal (una ficha junto al hueco);
  · lleva el tiempo con su propio reloj;
  · al acabarse el tiempo, cuenta con su propia tabla (un recorrido en anchura desde la meta) cuántos movimientos
    le faltaban a cada uno.
Al rival solo le manda dónde está el hueco del otro y cuántos movimientos lleva: no el tablero, para que nadie
pueda ver cómo lo resuelve el otro.

Solo usa la biblioteca estándar de Python. Del lado del navegador: partida.js.
"""
import json
import os
import queue
import random
import secrets
import socket
import sys
import threading
import time
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

AQUI = os.path.dirname(os.path.abspath(__file__))
META = '123456780'
# Solo estos archivos se sirven: el resto de la carpeta no sale a la red.
ARCHIVOS = {
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/index.html': ('index.html', 'text/html; charset=utf-8'),
    '/three.min.js': ('three.min.js', 'text/javascript; charset=utf-8'),
    '/isla3d.js': ('isla3d.js', 'text/javascript; charset=utf-8'),
    '/partida.js': ('partida.js', 'text/javascript; charset=utf-8'),
}
NIVELES = {'6', '14', '22', '28', '31', 'azar'}
CUENTA_ATRAS = 4.0          # segundos entre «empezar» y el primer movimiento permitido
SEG_MIN, SEG_MAX = 5, 1800  # el tiempo límite que se acepta (la página ofrece de 1 a 10 minutos)
GRACIA = 10.0               # segundos que se espera a alguien que se desconectó antes de darlo por ido

# ---------------------------------------------------------------------------- las reglas (las mismas de motor.js)
VECINOS = [[1, 3], [0, 2, 4], [1, 5], [0, 4, 6], [1, 3, 5, 7], [2, 4, 8], [3, 7], [4, 6, 8], [5, 7]]


def cambia(s, i, j):
    l = list(s)
    l[i], l[j] = l[j], l[i]
    return ''.join(l)


def es_movimiento(a, b):
    """b sale de a moviendo una ficha que estaba junto al hueco."""
    za, zb = a.find('0'), b.find('0')
    return za >= 0 and zb in VECINOS[za] and cambia(a, za, zb) == b


def tabla_exacta(meta):
    """La distancia real a la meta de los 181 440 estados con solución."""
    dist = {meta: 0}
    cola = deque([meta])
    while cola:
        s = cola.popleft()
        d = dist[s] + 1
        z = s.index('0')
        for v in VECINOS[z]:
            t = cambia(s, z, v)
            if t not in dist:
                dist[t] = d
                cola.append(t)
    return dist


print('Calculando la tabla del árbitro…', flush=True)
TABLA = tabla_exacta(META)
POR_DISTANCIA = {}
for _s, _d in TABLA.items():
    POR_DISTANCIA.setdefault(_d, []).append(_s)

# ---------------------------------------------------------------------------- las salas
candado = threading.RLock()
salas = {}


def ahora_ms():
    return int(time.time() * 1000)


class Jugador:
    def __init__(self, nombre):
        self.id = secrets.token_hex(8)
        self.nombre = nombre
        self.colas = []          # una por cada conexión abierta (normalmente una)
        self.conectado_desde = None
        self.ido_desde = time.time()
        self.estado = None
        self.movs = 0
        self.termino = None      # ms desde el inicio, si completó

    def publico(self):
        return {'id': self.id, 'nombre': self.nombre, 'conectado': bool(self.colas)}


class Sala:
    def __init__(self, codigo):
        self.codigo = codigo
        self.jugadores = []
        self.anfitrion = None
        self.fase = 'espera'     # espera | jugando | fin
        self.config = {'nivel': '14', 'segundos': 180}
        self.partida = 0         # sube con cada partida: así un reloj viejo no termina una nueva
        self.tablero = None
        self.inicio = 0
        self.limite = 0
        self.resultado = None
        self.usados = {}         # nivel → tableros que ya se jugaron en esta sala

    def jugador(self, jid):
        return next((j for j in self.jugadores if j.id == jid), None)

    def rival_de(self, j):
        return next((o for o in self.jugadores if o is not j), None)

    def foto(self):
        return {'codigo': self.codigo, 'fase': self.fase, 'anfitrion': self.anfitrion,
                'jugadores': [j.publico() for j in self.jugadores], 'config': self.config}

    def mandar(self, j, tipo, datos):
        datos = dict(datos, ahora=ahora_ms())
        for c in list(j.colas):
            c.put((tipo, datos))

    def a_todos(self, tipo, datos):
        for j in self.jugadores:
            self.mandar(j, tipo, datos)

    def avisar_sala(self):
        self.a_todos('sala', self.foto())

    def empieza_para(self, j):
        r = self.rival_de(j)
        return {'tablero': self.tablero, 'meta': META, 'inicio': self.inicio, 'limite': self.limite,
                'partida': self.partida, 'tu': {'estado': j.estado, 'movs': j.movs},
                'rival': {'nombre': r.nombre if r else '', 'hueco': r.estado.find('0') if r else -1, 'movs': r.movs if r else 0}}

    def empezar(self, nivel, segundos):
        # Sin repetir en la misma sala: cada nivel es una bolsa, y no sale un tablero dos veces hasta haberlos
        # jugado todos (el nivel 31 solo tiene dos en todo el puzzle).
        lista = [s for d, l in POR_DISTANCIA.items() if d > 0 for s in l] if nivel == 'azar' else POR_DISTANCIA[int(nivel)]
        usados = self.usados.setdefault(nivel, set())
        quedan = [s for s in lista if s not in usados] if nivel != 'azar' else lista
        if not quedan:
            usados.clear()
            quedan = lista
        tablero = random.choice(quedan)
        usados.add(tablero)
        self.config = {'nivel': nivel, 'segundos': segundos}
        self.partida += 1
        self.fase = 'jugando'
        self.tablero = tablero
        self.inicio = ahora_ms() + int(CUENTA_ATRAS * 1000)
        self.limite = segundos * 1000
        self.resultado = None
        for j in self.jugadores:
            j.estado, j.movs, j.termino = tablero, 0, None
        numero = self.partida
        t = threading.Timer(CUENTA_ATRAS + segundos + 0.05, lambda: se_acabo_el_tiempo(self.codigo, numero))
        t.daemon = True
        t.start()
        self.avisar_sala()
        for j in self.jugadores:
            self.mandar(j, 'empieza', self.empieza_para(j))

    def terminar(self, motivo, ganador):
        self.fase = 'fin'
        filas = []
        for j in self.jugadores:
            filas.append({'id': j.id, 'nombre': j.nombre, 'movs': j.movs, 'tiempo': j.termino,
                          'faltaban': TABLA.get(j.estado), 'estado': j.estado})
        self.resultado = {'motivo': motivo, 'ganador': ganador, 'jugadores': filas,
                          'tablero': self.tablero, 'partida': self.partida}
        self.avisar_sala()
        self.a_todos('fin', self.resultado)


def se_acabo_el_tiempo(codigo, numero):
    with candado:
        s = salas.get(codigo)
        if not s or s.fase != 'jugando' or s.partida != numero:
            return
        # Gana el que quedó más cerca de la meta, según la tabla del árbitro. Si quedaron igual, empate.
        faltan = sorted(((TABLA.get(j.estado, 99), j.id) for j in s.jugadores))
        ganador = faltan[0][1] if len(faltan) == 1 or faltan[0][0] < faltan[1][0] else None
        s.terminar('tiempo', ganador)


def revisar_ido(codigo, jid):
    """Alguien cerró la página: si no volvió a tiempo, sale de la sala (y si estaba jugando, pierde)."""
    with candado:
        s = salas.get(codigo)
        j = s and s.jugador(jid)
        if not j or j.colas or time.time() - j.ido_desde < GRACIA - 0.2:
            return
        if s.fase == 'jugando':
            otro = s.rival_de(j)
            s.terminar('abandono', otro.id if otro else None)
        quitar(s, j)


def quitar(s, j):
    s.jugadores.remove(j)
    if not s.jugadores:
        salas.pop(s.codigo, None)
        return
    if s.anfitrion == j.id:
        s.anfitrion = s.jugadores[0].id
    if s.fase != 'espera':
        s.fase = 'espera'
    s.avisar_sala()
    s.a_todos('aviso', {'texto': j.nombre + ' salió de la sala.'})


def nombre_limpio(n, porDefecto):
    n = ' '.join(str(n or '').split())[:24]
    return n or porDefecto


# ---------------------------------------------------------------------------- HTTP
class Manejador(BaseHTTPRequestHandler):
    server_version = 'Taquin/1'

    def log_message(self, fmt, *args):
        pass  # sin ruido en la terminal

    def responder(self, codigo, datos):
        cuerpo = json.dumps(datos).encode('utf-8')
        self.send_response(codigo)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(cuerpo)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(cuerpo)

    def leer(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > 20000:
            return {}
        try:
            return json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            return {}

    def do_GET(self):
        url = urlparse(self.path)
        if url.path in ARCHIVOS:
            nombre, tipo = ARCHIVOS[url.path]
            try:
                with open(os.path.join(AQUI, nombre), 'rb') as f:
                    cuerpo = f.read()
            except OSError:
                return self.responder(404, {'error': 'falta ' + nombre})
            self.send_response(200)
            self.send_header('Content-Type', tipo)
            self.send_header('Content-Length', str(len(cuerpo)))
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            self.wfile.write(cuerpo)
        elif url.path == '/api/hola':
            self.responder(200, {'ok': True, 'direcciones': direcciones(), 'puerto': self.server.server_address[1], 'ahora': ahora_ms()})
        elif url.path == '/api/eventos':
            q = parse_qs(url.query)
            self.eventos(q.get('sala', [''])[0], q.get('jugador', [''])[0])
        else:
            self.responder(404, {'error': 'no existe'})

    def eventos(self, codigo, jid):
        """Server-Sent Events: lo que pasa en la sala, al momento."""
        with candado:
            s = salas.get(codigo)
            j = s and s.jugador(jid)
            if not j:
                return self.responder(404, {'error': 'Esa sala ya no existe.'})
            cola = queue.Queue()
            j.colas.append(cola)
            s.avisar_sala()
            if s.fase == 'jugando':
                cola.put(('empieza', dict(s.empieza_para(j), ahora=ahora_ms())))
            elif s.fase == 'fin' and s.resultado:
                cola.put(('fin', dict(s.resultado, ahora=ahora_ms())))
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Accel-Buffering', 'no')
        self.end_headers()
        try:
            self.wfile.write(b'retry: 1500\n\n')
            self.wfile.flush()
            while True:
                try:
                    tipo, datos = cola.get(timeout=4)
                except queue.Empty:
                    tipo, datos = 'hora', {'ahora': ahora_ms()}
                self.wfile.write(('event: %s\ndata: %s\n\n' % (tipo, json.dumps(datos))).encode('utf-8'))
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with candado:
                if cola in j.colas:
                    j.colas.remove(cola)
                if not j.colas:
                    j.ido_desde = time.time()
                    if s.codigo in salas:
                        s.avisar_sala()
                    t = threading.Timer(GRACIA, lambda: revisar_ido(codigo, jid))
                    t.daemon = True
                    t.start()

    def do_POST(self):
        ruta = urlparse(self.path).path
        d = self.leer()
        with candado:
            if ruta == '/api/crear':
                codigo = None
                while not codigo or codigo in salas:
                    codigo = '%04d' % random.randint(0, 9999)
                s = Sala(codigo)
                j = Jugador(nombre_limpio(d.get('nombre'), 'Jugador 1'))
                s.jugadores.append(j)
                s.anfitrion = j.id
                salas[codigo] = s
                return self.responder(200, {'ok': True, 'sala': codigo, 'jugador': j.id})

            s = salas.get(str(d.get('sala', '')).strip())
            if ruta == '/api/unirse':
                if not s:
                    return self.responder(200, {'ok': False, 'error': 'No hay ninguna sala con ese código.'})
                if len(s.jugadores) >= 2:
                    return self.responder(200, {'ok': False, 'error': 'Esa sala ya tiene dos jugadores.'})
                otro = s.jugadores[0].nombre if s.jugadores else ''
                j = Jugador(nombre_limpio(d.get('nombre'), 'Jugador 2'))
                if j.nombre == otro:
                    j.nombre += ' (2)'
                s.jugadores.append(j)
                if s.fase != 'espera':
                    s.fase = 'espera'
                s.avisar_sala()
                return self.responder(200, {'ok': True, 'sala': s.codigo, 'jugador': j.id})

            j = s and s.jugador(d.get('jugador'))
            if not j:
                return self.responder(200, {'ok': False, 'error': 'Esa sala ya no existe.', 'perdida': True})

            if ruta == '/api/empezar':
                if j.id != s.anfitrion:
                    return self.responder(200, {'ok': False, 'error': 'Solo quien creó la sala puede empezar.'})
                if len(s.jugadores) < 2:
                    return self.responder(200, {'ok': False, 'error': 'Falta el otro jugador.'})
                if s.fase == 'jugando':
                    return self.responder(200, {'ok': False, 'error': 'Ya hay una partida en curso.'})
                nivel = str(d.get('nivel', '14'))
                try:
                    segundos = int(d.get('segundos', 180))
                except (TypeError, ValueError):
                    segundos = 180
                if nivel not in NIVELES:
                    nivel = '14'
                s.empezar(nivel, max(SEG_MIN, min(SEG_MAX, segundos)))
                return self.responder(200, {'ok': True})

            if ruta == '/api/mover':
                return self.responder(200, self.mover(s, j, d.get('camino')))

            if ruta == '/api/otra':      # de regreso a la sala, para la revancha
                if s.fase == 'fin':
                    s.fase = 'espera'
                    s.avisar_sala()
                return self.responder(200, {'ok': True})

            if ruta == '/api/salir':
                if s.fase == 'jugando':
                    otro = s.rival_de(j)
                    s.terminar('abandono', otro.id if otro else None)
                quitar(s, j)
                return self.responder(200, {'ok': True})

        self.responder(404, {'error': 'no existe'})

    def mover(self, s, j, camino):
        """Un tramo de movimientos (los que el navegador juntó mientras esperaba la respuesta anterior)."""
        if s.fase != 'jugando':
            return {'ok': False, 'error': 'La partida no está en curso.', 'estado': j.estado}
        t = ahora_ms()
        if t < s.inicio - 150:
            return {'ok': False, 'error': 'Todavía no empieza.', 'estado': j.estado}
        if t > s.inicio + s.limite:
            return {'ok': False, 'error': 'Se acabó el tiempo.', 'estado': j.estado}
        if not isinstance(camino, list) or not camino or len(camino) > 400:
            return {'ok': False, 'error': 'Movimientos inválidos.', 'estado': j.estado}
        huecos = []
        for b in camino:
            if not isinstance(b, str) or not es_movimiento(j.estado, b):
                return {'ok': False, 'error': 'Ese movimiento no es válido.', 'estado': j.estado}
            j.estado = b
            j.movs += 1
            huecos.append(b.find('0'))
        r = s.rival_de(j)
        if r:
            s.mandar(r, 'rival', {'huecos': huecos, 'movs': j.movs})
        if j.estado == META:
            j.termino = t - s.inicio
            s.terminar('completo', j.id)
        return {'ok': True, 'movs': j.movs}


def direcciones():
    """Las IP de esta computadora en la red local (para escribirlas en el otro aparato)."""
    ips = set()
    try:
        u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        u.connect(('192.0.2.1', 9))   # no manda nada: solo pregunta por cuál interfaz saldría
        ips.add(u.getsockname()[0])
        u.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith('127.'))


def main():
    puerto = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    servidor = ThreadingHTTPServer(('0.0.0.0', puerto), Manejador)
    servidor.daemon_threads = True
    print('Taquín en red: listo.')
    print('  En esta computadora:  http://localhost:%d' % puerto)
    for ip in direcciones():
        print('  En la red local:      http://%s:%d' % (ip, puerto))
    print('Para apagarlo: Ctrl+C')
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        print('\nApagado.')


if __name__ == '__main__':
    main()
