# Taquín · Un pequeño mundo en orden

Una interpretación visual del 8-puzzle. Ocho fichas de marfil se deslizan sobre el patio de un jardín flotante, entre pinos, nubes y una casa de techo terracota.

![Pantalla de juego de Taquín con una isla 3D, fichas de marfil y un cielo verde salvia](taquin-jugar.jpg)

## Diseño de la experiencia

- **El tablero es parte del paisaje.** La isla está construida con geometría 3D en Three.js. El jardín enmarca las fichas y la roca que cuelga debajo le da volumen. Se puede girar la escena arrastrando, acercarla con pellizco o con los controles y volver a la vista inicial con doble clic.
- **Una paleta de cielo y papel.** El verde salvia del fondo se desvanece en bruma. Las fichas, las tarjetas y los controles comparten tonos de marfil. La terracota se reserva para detalles como el tejado y el cristal bajo la isla.
- **Una interfaz con ritmo de cuaderno.** Fraunces da carácter a los títulos y a los números de las fichas. Manrope se usa en los controles y DM Mono en las medidas. Las pistas se despliegan a demanda, y las vistas de juego, solución y aprendizaje se separan en pestañas.
- **La escena responde al juego.** Las fichas tienen canto y sombra, y una pequeña semilla marca las que ya están en su lugar. Se puede jugar con el teclado. Si WebGL no está disponible, el tablero conserva el aspecto de la isla mediante CSS.

La atmósfera de la isla flotante se inspiró en [SKYPOST](https://exp.utuvo.app/experimental/skypost).

## Probar Taquín

Con Python 3, ejecuta este comando desde la carpeta del proyecto.

```sh
python3 servidor.py
```

Abre [localhost:8080](http://localhost:8080). En **Jugar** puedes mover las fichas con clic, toque o flechas. **Resolver** reproduce una solución paso a paso y **Comparar** muestra cómo se comportan 15 métodos de búsqueda. Para jugar de a dos, ambos dispositivos deben abrir la misma dirección de red que imprime el servidor y usar el código de la sala.

## Dónde está el diseño

- [isla3d.js](isla3d.js) contiene la geometría, la iluminación y la cámara.
- [pagina.html](pagina.html) reúne el estilo, el marcado y los controles. Tras editarlo, ejecuta `python3 armar.py` para regenerar `index.html`.
- [LICENSE-three.txt](LICENSE-three.txt) contiene la licencia de la copia de Three.js incluida en el proyecto.
