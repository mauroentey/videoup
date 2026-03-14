# VideoUp

VideoUp es un launcher de streaming hecho con Electron para Windows. Abre Netflix, Max, Disney+ o cualquier URL compatible en una ventana dedicada y mantiene controles para dejar el reproductor siempre visible y con una presentacion mas limpia.

![Logo de VideoUp](./assets/videoup.png)

## Que hace

- Abre servicios de streaming en Edge o Chrome del sistema cuando el contenido requiere DRM.
- Mantiene una opcion de `Siempre visible` para reforzar la ventana del reproductor.
- Permite una vista `Sin bordes` sin romper el redimensionado manual.
- Guarda la ultima URL usada y reutiliza perfiles dedicados para conservar el login.
- Incluye accesos rapidos a Netflix, Max, Disney+ y YouTube.

## Stack

- Electron
- JavaScript
- PowerShell para ajustar la ventana externa en Windows

## Requisitos

- Windows 10 u 11
- Node.js 20 o superior
- Microsoft Edge o Google Chrome instalados para contenido con DRM

## Desarrollo local

```bash
npm install
npm start
```

## Build para Windows

```bash
npm run dist:win
```

El ejecutable portable queda en:

- `dist/VideoUp-win32-x64/VideoUp.exe`

## Como funciona el modo DRM

Electron no resuelve bien algunos flujos de reproduccion protegida. Por eso VideoUp abre Netflix, Max y Disney+ en una ventana app de Edge o Chrome con un perfil separado.

En ese flujo:

- la sesion queda guardada entre aperturas
- la ventana puede marcarse como `Siempre visible`
- la app intenta aplicar una presentacion sin bordes desde Windows

## Limitaciones conocidas

- El control `Siempre visible` depende del comportamiento de Edge o Chrome y de Windows.
- Algunos servicios pueden cambiar sus restricciones de reproduccion sin previo aviso.
- El icono del ejecutable todavia no se inyecta en el build de Windows porque el repo solo incluye el logo PNG. Si quieres icono nativo, agrega un `.ico`.

## Estructura del proyecto

```text
assets/                 Logo y recursos visuales
scripts/build-win.js    Empaquetado para Windows
src/main.js             Proceso principal de Electron
src/preload.js          API segura expuesta al renderer
src/renderer/           Interfaz del launcher
```

## Publicacion en Git

Pasos recomendados antes de subirlo:

```bash
npm install
npm start
npm run dist:win
```

Luego publica el repo con:

```bash
git init
git add .
git commit -m "Initial open source release"
git branch -M main
git remote add origin <tu-repo>
git push -u origin main
```

## Contribuciones

Las contribuciones son bienvenidas. Revisa [CONTRIBUTING.md](./CONTRIBUTING.md) antes de abrir un PR.

## Creador

Creado por Mauro en Bogota, Colombia.

- Web personal: [digitalmauro.com](https://digitalmauro.com)
- Web: [entey.net](https://entey.net)
- Agencia: Entey SAS

## Licencia

Este proyecto se publica bajo la licencia MIT. Revisa [LICENSE](./LICENSE).
