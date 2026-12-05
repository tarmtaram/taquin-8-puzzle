<p align="center">
  <img src="./taquin-jugar.jpg" width="100%" alt="Taquín en la vista Jugar. Ocho fichas de marfil descansan sobre una isla flotante con pinos y una casa terracota, bajo un cielo verde salvia.">
</p>

<h1 align="center">Taquín</h1>
<p align="center"><em>Ocho piezas, un hueco.</em><br>Un rompecabezas deslizante en un jardín flotante.</p>

## El tablero es la isla

El 8-puzzle sucede en el patio de un jardín suspendido. Las fichas tienen grosor, cantos y sombras. A su alrededor, los pinos, la casa y las nubes que orbitan ayudan a distinguir el tamaño y la profundidad de la isla. La escena parte de la atmósfera de [SKYPOST](https://exp.utuvo.app/experimental/skypost).

## Luz, color y letra

| Color | Papel en la escena |
| :-- | :-- |
| Salvia · `#CDDCD3` | El cielo se aclara hacia el horizonte. |
| Menta · `#B6D0BF` | El pasto rodea el tablero. |
| Papel · `#F6F1E5` | Las tarjetas de ayuda y del cuaderno comparten un fondo cálido. |
| Marfil · `#FBF8F1` | La superficie clara de las fichas destaca sobre el patio. |
| Terracota · `#C4674B` | El tejado y el cristal bajo la isla concentran el acento. |

**Fraunces** lleva la voz del juego en los títulos y en las fichas. **Manrope** mantiene legibles los controles y las pistas. **DM Mono** distingue tiempos y medidas en el cuaderno.

## Cómo se siente jugar

Arrastra la escena para mirar la isla desde otro ángulo, acércate con pellizco o con los botones y vuelve al encuadre inicial con doble clic. Al colocar una ficha en su sitio aparece una pequeña semilla. Las pistas se despliegan cuando las necesitas y las flechas del teclado también mueven las fichas.

<details>
<summary><strong>Jugar en tu computadora</strong></summary>

Con Python 3, ejecuta este comando desde la carpeta del proyecto.

```sh
python3 servidor.py
```

Abre localhost:8080 en tu computadora después de ejecutar el comando. **Resolver** reproduce una solución y **Comparar** permite probar los 15 métodos de búsqueda. Para jugar de a dos, abre la dirección de red que imprime el servidor en ambos dispositivos y comparte el código de la sala.

</details>

<details>
<summary><strong>Explorar el código del diseño</strong></summary>

- [isla3d.js](isla3d.js) contiene la escena WebGL, los materiales, la iluminación y la cámara orbital.
- [pagina.html](pagina.html) reúne la interfaz, los estilos y el tablero CSS para navegadores sin WebGL. Ejecuta `python3 armar.py` para regenerar `index.html` después de editar la plantilla o el motor.
- [LICENSE-three.txt](LICENSE-three.txt) contiene la licencia de Three.js r149.

</details>
