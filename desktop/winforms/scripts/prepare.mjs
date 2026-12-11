import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '../../..');
const output = path.resolve(scriptDir, '../resources/bot');

function copy(source, destination) {
  fs.cpSync(source, destination, { recursive: true, force: true });
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const folder of ['src', 'bot-integration', 'windows']) {
  copy(path.join(root, folder), path.join(output, folder));
}
for (const file of ['package.json', 'package-lock.json', 'VERSION.txt', 'README.md', 'CHANGELOG.md']) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}
for (const file of [
  'INICIAR.bat', 'INSTALAR.bat', 'INICIAR-TUNEL.bat',
  'RESTAURAR.bat', 'INSTALAR-AUTOSTART.bat', 'REMOVER-AUTOSTART.bat'
]) {
  if (fs.existsSync(path.join(root, file))) fs.copyFileSync(path.join(root, file), path.join(output, file));
}
fs.copyFileSync(process.execPath, path.join(output, 'node.exe'));

const install = spawnSync(process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npm',
  process.platform === 'win32'
    ? ['/d', '/s', '/c', 'npm ci --omit=dev --no-audit --no-fund --no-progress']
    : ['ci', '--omit=dev', '--no-audit', '--no-fund', '--no-progress'],
  { cwd: output, stdio: 'inherit', windowsHide: true });
if (install.error) throw install.error;
if (install.status !== 0) throw new Error('Não foi possível preparar dependências do bot: ' + install.status);

const npmSource = path.join(path.dirname(process.execPath), 'node_modules', 'npm');
if (!fs.existsSync(path.join(npmSource, 'bin', 'npm-cli.js'))) throw new Error('npm-cli.js não encontrado no Node usado pelo build.');
copy(npmSource, path.join(output, 'npm'));
console.log('Runtime local do ASTHEN BOT ' + fs.readFileSync(path.join(output, 'VERSION.txt'), 'utf8').trim() + ' preparado.');
