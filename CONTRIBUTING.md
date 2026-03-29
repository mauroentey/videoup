# Contributing to VideoUp

## Antes de abrir cambios

- Usa una rama propia para cada cambio.
- Mantiene el alcance pequeno y facil de revisar.
- Si tocas comportamiento de ventanas, prueba en Windows con Edge y/o Chrome instalados.

## Setup

```bash
npm install
npm start
```

## Que revisar antes de enviar un PR

- La app abre correctamente.
- El launcher muestra el branding de VideoUp.
- El reproductor externo sigue respetando `Siempre visible`.
- El modo `Sin bordes` no rompe el redimensionado manual.
- Si cambias documentacion, actualiza `README.md`.

## Estilo del proyecto

- JavaScript simple, sin dependencias innecesarias.
- Cambios pequenos y enfocados.
- Nombres claros y comportamiento explicito.

## Issues

Cuando reportes un bug, incluye:

- version de Windows
- navegador usado: Edge o Chrome
- servicio afectado
- pasos para reproducir
- resultado esperado y resultado real

## Licencia

Al contribuir, aceptas que tu cambio se publique bajo la licencia MIT del proyecto.
