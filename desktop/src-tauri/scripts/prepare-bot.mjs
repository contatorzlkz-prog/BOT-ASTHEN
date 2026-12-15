import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(scriptDir, '../../..');
const output = path.resolve(scriptDir, '../resources/bot');

function copy(source, destination) {
  if (!fs.existsSync(source)) throw new Error('Arquivo necessário não encontrado: ' + source);
  fs.cpSync(source, destination, { recursive: true, force: true });
}

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });

for (const folder of ['src', 'bot-integration', 'windows']) {
  copy(path.join(root, folder), path.join(output, folder));
}

for (const file of ['package.json', 'package-lock.json', 'VERSION.txt', 'README.md', 'CHANGELOG.md']) {
  copy(path.join(root, file), path.join(output, file));
}

for (const file of [
  'INICIAR.bat',
  'INSTALAR.bat',
  'INICIAR-TUNEL.bat',
  'RESTAURAR.bat',
  'INSTALAR-AUTOSTART.bat',
  'REMOVER-AUTOSTART.bat'
]) {
  const source = path.join(root, file);
  if (fs.existsSync(source)) fs.copyFileSync(source, path.join(output, file));
}

fs.copyFileSync(process.execPath, path.join(output, 'node.exe'));

const isWindows = process.platform === 'win32';
const install = spawnSync(
  isWindows ? (process.env.ComSpec || 'cmd.exe') : 'npm',
  isWindows
    ? ['/d', '/s', '/c', 'npm ci --omit=dev --no-audit --no-fund --no-progress']
    : ['ci', '--omit=dev', '--no-audit', '--no-fund', '--no-progress'],
  {
    cwd: output,
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...process.env,
      npm_config_update_notifier: 'false',
      npm_config_fund: 'false',
      npm_config_audit: 'false'
    }
  }
);

if (install.error) throw install.error;
if (install.status !== 0) {
  throw new Error('Não foi possível preparar dependências do bot: ' + install.status);
}

const npmSource = path.join(path.dirname(process.execPath), 'node_modules', 'npm');
if (!fs.existsSync(path.join(npmSource, 'bin', 'npm-cli.js'))) {
  throw new Error('npm-cli.js não encontrado no Node usado pelo build.');
}
copy(npmSource, path.join(output, 'npm'));

const nodeModules = path.join(output, 'node_modules');
for (const required of ['discord.js/package.json', 'dotenv/package.json', '.package-lock.json']) {
  if (!fs.existsSync(path.join(nodeModules, required))) {
    throw new Error('Dependência local ausente: ' + required);
  }
}

console.log(
  'Runtime do ASTHEN BOT ' +
  fs.readFileSync(path.join(output, 'VERSION.txt'), 'utf8').trim() +
  ' pronto para empacotamento.'
);
