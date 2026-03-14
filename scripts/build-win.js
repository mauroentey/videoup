const packager = require('@electron/packager');
const fs = require('fs');
const path = require('path');

async function build() {
  const projectRoot = path.resolve(__dirname, '..');
  const distDir = path.join(projectRoot, 'dist');
  const iconPath = path.join(projectRoot, 'assets', 'videoup.ico');

  fs.mkdirSync(distDir, { recursive: true });

  const appPaths = await packager({
    dir: projectRoot,
    name: 'VideoUp',
    platform: 'win32',
    arch: 'x64',
    out: distDir,
    overwrite: true,
    asar: true,
    prune: true,
    icon: iconPath,
    executableName: 'VideoUp',
    ignore: [
      /^\/dist($|\/)/,
      /^\/scripts($|\/)/,
      /^\/\.git($|\/)/
    ],
    win32metadata: {
      CompanyName: 'Mauro',
      FileDescription: 'VideoUp streaming launcher',
      OriginalFilename: 'VideoUp.exe',
      ProductName: 'VideoUp',
      InternalName: 'VideoUp'
    }
  });

  for (const appPath of appPaths) {
    console.log(`Build listo en: ${appPath}`);
  }
}

build().catch((error) => {
  console.error('Fallo el empaquetado de Windows.');
  console.error(error);
  process.exit(1);
});
