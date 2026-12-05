"""Arma index.html: pagina.html con motor.js adentro (el trabajador de las búsquedas se hace con ese texto).

Uso:  python3 armar.py
three.min.js e isla3d.js se quedan como archivos aparte junto a index.html.
"""
from pathlib import Path

aqui = Path(__file__).resolve().parent
pagina = (aqui / 'pagina.html').read_text(encoding='utf-8')
assert pagina.count('/*MOTOR*/') == 1, 'pagina.html debe tener una sola marca /*MOTOR*/'
motor = (aqui / 'motor.js').read_text(encoding='utf-8')
(aqui / 'index.html').write_text(pagina.replace('/*MOTOR*/', motor), encoding='utf-8')
# cabeza.html: solo la presentación (estilos y marcado), para leerla aparte
(aqui / 'cabeza.html').write_text(pagina.split('<script src="three.min.js">')[0].rstrip() + '\n', encoding='utf-8')
print('listo: index.html y cabeza.html')
