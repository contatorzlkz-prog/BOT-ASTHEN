import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const versionPath = path.join(root, 'desktop/CENTRAL_VERSION.txt');
const version = String(fs.readFileSync(versionPath, 'utf8') || '').trim();

if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error('A versão da ASTHEN Central precisa estar em SemVer estável.');
}

const cargoPath = path.join(root, 'desktop/src-tauri/Cargo.toml');
const cargo = fs.readFileSync(cargoPath, 'utf8');
const nextCargo = cargo.replace(/^version\s*=\s*"[^"]+"/m, 'version = "' + version + '"');
if (nextCargo === cargo && !cargo.includes('version = "' + version + '"')) {
  throw new Error('Não foi possível atualizar a versão do Cargo.toml.');
}
fs.writeFileSync(cargoPath, nextCargo);

const tauriPath = path.join(root, 'desktop/src-tauri/tauri.conf.json');
const tauri = JSON.parse(fs.readFileSync(tauriPath, 'utf8'));
tauri.version = version;
fs.writeFileSync(tauriPath, JSON.stringify(tauri, null, 2) + '\n');

console.log('ASTHEN Central será compilada como versão ' + version + '.');
