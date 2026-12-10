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

test('tema da Central usa azul-marinho e superfícies translúcidas moderadas', () => {
  const css = read('desktop/ui/styles.css');
  assert.ok(css.includes('--bg: #071321'));
  assert.ok(css.includes('--accent: #367eb8'));
  assert.ok(css.includes('backdrop-filter: blur(14px)'));
  assert.ok(css.includes('rgba(13, 28, 46, .86)'));
});

test('verificação de sintaxe inclui a interface da Central', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts.check.includes('node --check desktop/ui/app.js'));
});
