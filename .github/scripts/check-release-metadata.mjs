import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readJson(relativePath) {
  const absolutePath = path.join(projectRoot, relativePath);
  return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
}

function fail(message) {
  console.error('[release-metadata] ERRO: ' + message);
  process.exitCode = 1;
}

try {
  const packageJson = readJson('package.json');
  const packageLock = readJson('package-lock.json');
  const versionFile = fs.readFileSync(path.join(projectRoot, 'VERSION.txt'), 'utf8').trim();
  const changelog = fs.readFileSync(path.join(projectRoot, 'CHANGELOG.md'), 'utf8');

  const version = String(packageJson.version || '').trim();
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw new Error('package.json precisa conter uma versão SemVer estável no formato MAJOR.MINOR.PATCH.');
  }
  if (versionFile !== version) {
    throw new Error('VERSION.txt (' + versionFile + ') diverge de package.json (' + version + ').');
  }
  if (packageLock.name !== packageJson.name || packageLock.version !== version) {
    throw new Error('O cabeçalho de package-lock.json não corresponde a package.json.');
  }

  const lockRoot = packageLock.packages && packageLock.packages[''];
  if (!lockRoot || lockRoot.name !== packageJson.name || lockRoot.version !== version) {
    throw new Error('packages[""] em package-lock.json não corresponde a package.json.');
  }
  if (JSON.stringify(lockRoot.dependencies || {}) !== JSON.stringify(packageJson.dependencies || {})) {
    const packageDependencies = Object.entries(packageJson.dependencies || {}).sort(([a], [b]) => a.localeCompare(b));
    const lockDependencies = Object.entries(lockRoot.dependencies || {}).sort(([a], [b]) => a.localeCompare(b));
    if (JSON.stringify(packageDependencies) !== JSON.stringify(lockDependencies)) {
      throw new Error('As dependências diretas de package.json divergem do lockfile.');
    }
  }

  const latestChangelogHeading = changelog.split(/\r?\n/).find(line => /^##\s+/.test(line));
  const escapedVersion = version.replace(/\./g, '\\.');
  const headingPattern = new RegExp('^##\\s+(?:\\[)?' + escapedVersion + '(?:\\])?(?:\\s|$)');
  if (!latestChangelogHeading || !headingPattern.test(latestChangelogHeading)) {
    throw new Error('A primeira versão do CHANGELOG.md não corresponde a ' + version + '.');
  }

  console.log('[release-metadata] OK: package.json, package-lock.json, VERSION.txt e CHANGELOG.md em ' + version + '.');
} catch (error) {
  fail(error.message);
}
