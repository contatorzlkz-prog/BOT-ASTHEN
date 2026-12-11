import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, '../../..');
const resourceDirectory = path.resolve(scriptDirectory, '../resources/bot');

function copy(source, destination) {
  fs.cpSync(source, destination, { recursive: true, force: true });
}

fs.rmSync(resourceDirectory, { recursive: true, force: true });
fs.mkdirSync(resourceDirectory, { recursive: true });

for (const directory of ['src', 'bot-integration', 'windows']) {
  copy(path.join(repositoryRoot, directory), path.join(resourceDirectory, directory));
}
for (const filename of ['package.json', 'package-lock.json', 'VERSION.txt', 'README.md', 'CHANGELOG.md']) {
  fs.copyFileSync(path.join(repositoryRoot, filename), path.join(resourceDirectory, filename));
}

for (const filename of [
  'INICIAR.bat',
  'INSTALAR.bat',
  'INICIAR-TUNEL.bat',
  'RESTAURAR.bat',
  'INSTALAR-AUTOSTART.bat',
  'REMOVER-AUTOSTART.bat'
]) {
  fs.copyFileSync(path.join(repositoryRoot, filename), path.join(resourceDirectory, filename));
}
fs.copyFileSync(process.execPath, path.join(resourceDirectory, 'node.exe'));

const install = process.platform === 'win32'
  ? spawnSync(process.env.ComSpec || 'cmd.exe', [
      '/d', '/s', '/c', 'npm ci --omit=dev --no-audit --no-fund'
    ], {
      cwd: resourceDirectory,
      stdio: 'inherit',
      windowsHide: true
    })
  : spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
      cwd: resourceDirectory,
      stdio: 'inherit'
    });
if (install.error) throw install.error;
if (install.status !== 0) {
  throw new Error('Falha ao preparar as dependências locais do bot. Código: ' + install.status);
}

const npmSource = path.join(path.dirname(process.execPath), 'node_modules', 'npm');
if (!fs.existsSync(path.join(npmSource, 'bin', 'npm-cli.js'))) {
  throw new Error('O Node.js utilizado na compilação não contém o npm-cli.js esperado.');
}
copy(npmSource, path.join(resourceDirectory, 'npm'));

console.log('ASTHEN BOT ' + fs.readFileSync(path.join(resourceDirectory, 'VERSION.txt'), 'utf8').trim() + ' preparado.');
