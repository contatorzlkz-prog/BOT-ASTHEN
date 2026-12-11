import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Central oferece atualizações em uma página própria', () => {
  const html = read('desktop/ui/index.html');
  const app = read('desktop/ui/app.js');
  assert.ok(html.includes('data-page="updates"'));
  assert.ok(html.includes('id="page-updates"'));
  assert.ok(html.includes('id="bot-update-card"'));
  assert.ok(html.includes('id="app-update-card"'));
  assert.ok(app.includes("call('check_bot_updates')"));
  assert.ok(app.includes("call('check_updates')"));
});

test('Central lê o .env sem pedir para digitar ou expor credenciais', () => {
  const html = read('desktop/ui/index.html');
  const app = read('desktop/ui/app.js');
  const rust = read('desktop/src-tauri/src/main.rs');
  assert.ok(html.includes('id="env-file-state"'));
  assert.ok(html.includes('id="open-env-file"'));
  assert.ok(!html.includes('id="discord-token"'));
  assert.ok(!html.includes('id="supabase-key"'));
  assert.ok(!html.includes('id="bridge-secret"'));
  assert.ok(app.includes("call('get_bot_settings')"));
  assert.ok(app.includes("call('open_env_file')"));
  assert.ok(rust.includes('env_file_exists: bool'));
  assert.ok(rust.includes('discord_ready: bool'));
  assert.ok(rust.includes('supabase_ready: bool'));
  assert.ok(rust.includes('bridge_ready: bool'));
  assert.ok(rust.includes('Command::new("notepad.exe")'));
});

test('tema da Central usa azul-marinho sem filtros caros de composição', () => {
  const css = read('desktop/ui/styles.css');
  assert.ok(css.includes('--bg: #071321'));
  assert.ok(css.includes('--accent: #367eb8'));
  assert.ok(css.includes('backdrop-filter: none'));
  assert.ok(css.includes('rgba(13, 28, 46, .86)'));
  assert.ok(css.includes('.compact-strip'));
});

test('verificação de sintaxe inclui a interface da Central', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts.check.includes('node --check desktop/ui/app.js'));
});


test('Central reduz trabalho periódico e oferece presença e inicialização automáticas', () => {
  const html = read('desktop/ui/index.html');
  const app = read('desktop/ui/app.js');
  const rust = read('desktop/src-tauri/src/main.rs');
  assert.ok(html.includes('id="autostart-toggle"'));
  assert.ok(html.includes('id="bot-update-progress"'));
  assert.ok(app.includes("call('get_autostart_enabled')"));
  assert.ok(app.includes("call('set_autostart_enabled'"));
  assert.ok(app.includes("listen('bot-update-progress'"));
  assert.ok(app.includes('window.setInterval(refreshDashboard, 8000)'));
  assert.ok(!app.includes('drawChart('));
  assert.ok(rust.includes('HKCU\\\\Software\\\\Microsoft\\\\Windows\\\\CurrentVersion\\\\Run'));
  assert.ok(rust.includes('--autostart'));
  assert.ok(rust.includes('read_shared_presence'));
  assert.ok(!rust.includes('refresh_processes(ProcessesToUpdate::All'));
});

test('runtime preparado é empacotado no instalador da Central', () => {
  const config = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  const prepare = read('desktop/src-tauri/scripts/prepare.mjs');
  const workflow = read('.github/workflows/central-windows.yml');
  assert.equal(config.bundle.resources['resources/bot/'], 'bot/');
  assert.ok(prepare.includes("npm ci --omit=dev --no-audit --no-fund"));
  assert.ok(prepare.includes("'INICIAR.bat'"));
  assert.ok(workflow.includes('node desktop/src-tauri/scripts/prepare.mjs'));
});
