import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const version = fs.readFileSync(path.join(root, 'desktop/CENTRAL_VERSION.txt'), 'utf8').trim();
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error('A versão do Central Asthen precisa estar em SemVer estável.');
}
const target = path.join(root, 'desktop/wpf/VersionInfo.cs');
let source = fs.readFileSync(target, 'utf8');
source = source.replace(/AssemblyVersion\("[^"]+"\)/, 'AssemblyVersion("' + version + '.0")');
source = source.replace(/AssemblyFileVersion\("[^"]+"\)/, 'AssemblyFileVersion("' + version + '.0")');
source = source.replace(/AssemblyInformationalVersion\("[^"]+"\)/, 'AssemblyInformationalVersion("' + version + '")');
fs.writeFileSync(target, source);
console.log('Central Asthen Windows ' + version);
