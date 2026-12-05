# Taquín · El 8-puzzle en 3D

Rompecabezas deslizante en una isla 3D. Puedes jugar, resolver el tablero paso a paso, comparar 15 algoritmos de búsqueda o competir con otra persona en red local.

## Cómo jugar

Ejecuta `python3 servidor.py` desde esta carpeta y abre [localhost:8080](http://localhost:8080).

Para jugar de a dos, abre la dirección de red que muestra el servidor en ambos dispositivos. Desde **Dos jugadores**, crea una sala y comparte su código. Los dos dispositivos deben estar en la misma red.

## Cómo regenerar la página

Después de editar `pagina.html` o `motor.js`, ejecuta `python3 armar.py`.

El tablero 3D usa Three.js r149. Su licencia está en [LICENSE-three.txt](LICENSE-three.txt).
