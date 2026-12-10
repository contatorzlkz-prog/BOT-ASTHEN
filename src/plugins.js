import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

function resolvePluginRoot(dataDir) {
  const base = path.resolve(
    String(dataDir || process.env.ASTHEN_DATA_DIR || path.resolve(process.cwd(), 'data'))
  );
  return path.join(base, 'plugins');
}

export function listLocalPlugins({ dataDir } = {}) {
  const root = resolvePluginRoot(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const plugins = [];

  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !PLUGIN_ID_PATTERN.test(entry.name)) continue;
    const directory = path.join(root, entry.name);
    const manifestPath = path.join(directory, 'plugin.json');
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const id = String(manifest.id || '');
      const main = String(manifest.main || 'index.js');
      const entryPath = path.resolve(directory, main);
      const insideDirectory = entryPath.startsWith(directory + path.sep);
      if (!PLUGIN_ID_PATTERN.test(id) || id !== entry.name || !insideDirectory) continue;
      plugins.push({
        id,
        name: String(manifest.name || id).slice(0, 80),
        version: String(manifest.version || '0.0.0').slice(0, 32),
        description: String(manifest.description || '').slice(0, 240),
        enabled: manifest.enabled === true,
        installed: fs.existsSync(entryPath)
      });
    } catch (error) {
      plugins.push({
        id: entry.name,
        name: entry.name,
        version: '—',
        description: 'Manifesto inválido: ' + error.message,
        enabled: false,
        installed: false,
        invalid: true
      });
    }
  }
  return plugins.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

export async function loadLocalPlugins(client, {
  dataDir,
  logger = console
} = {}) {
  const root = resolvePluginRoot(dataDir);
  const plugins = listLocalPlugins({ dataDir });
  const loaded = [];
  const botRequire = createRequire(path.resolve(process.cwd(), 'package.json'));
  const discord = botRequire('discord.js');

  for (const plugin of plugins) {
    if (!plugin.enabled || !plugin.installed || plugin.invalid) continue;
    const directory = path.join(root, plugin.id);
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'plugin.json'), 'utf8'));
    const entryPath = path.resolve(directory, String(manifest.main || 'index.js'));
    try {
      const imported = await import(pathToFileURL(entryPath).href);
      const setup = typeof imported.setup === 'function'
        ? imported.setup
        : typeof imported.default?.setup === 'function'
          ? imported.default.setup
          : typeof imported.default === 'function'
            ? imported.default
            : null;
      if (!setup) throw new Error('O módulo precisa exportar setup(context).');
      await setup({
        client,
        discord,
        logger,
        dataDir: directory,
        manifest: { id: plugin.id, name: plugin.name, version: plugin.version }
      });
      loaded.push(plugin.id);
      logger.info?.('[Plugin] ' + plugin.name + ' carregado.');
    } catch (error) {
      logger.error?.('[Plugin] Falha ao carregar ' + plugin.name + ':', error.message);
    }
  }
  return loaded;
}
