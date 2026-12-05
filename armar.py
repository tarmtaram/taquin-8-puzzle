from pathlib import Path


aqui = Path(__file__).resolve().parent
pagina = (aqui / 'pagina.html').read_text(encoding='utf-8')
motor = (aqui / 'motor.js').read_text(encoding='utf-8')
bloque_motor = '<script id="motor">\n</script>'
if pagina.count(bloque_motor) != 1:
    raise ValueError('pagina.html debe contener un único bloque vacío con id="motor"')

index = pagina.replace(bloque_motor, f'<script id="motor">\n{motor}</script>')
(aqui / 'index.html').write_text(index, encoding='utf-8')
cabeza = pagina.split('<script src="three.min.js">', 1)[0].rstrip() + '\n'
(aqui / 'cabeza.html').write_text(cabeza, encoding='utf-8')
print('listo: index.html y cabeza.html')
