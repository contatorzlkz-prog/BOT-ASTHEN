import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Central usa Slint como interface nativa, sem WebView HTML/CSS/JavaScript', () => {
  const slint = read('desktop/src-tauri/ui/main.slint');
  const cargo = read('desktop/src-tauri/Cargo.toml');
  const build = read('desktop/src-tauri/build.rs');
  const config = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));

  assert.ok(cargo.includes('slint = { version = "=1.19.1"'));
  assert.ok(build.includes('slint_build::compile("ui/main.slint")'));
  assert.ok(slint.includes('export component MainWindow inherits Window'));
  assert.ok(slint.includes('inherits SystemTrayIcon'));
  assert.ok(slint.includes('vertical-scrollbar-policy: as-needed'));
  assert.deepEqual(config.app.windows, []);
  assert.equal(config.build.frontendDist, '../native-shell');
});

test('status só é ONLINE quando o Discord confirma Ready', () => {
  const native = read('desktop/src-tauri/src/bin/native.rs');
  const publisher = read('src/manager-status.js');
  const index = read('src/index.js');

  assert.ok(native.includes('"CONECTANDO".to_string()'));
  assert.ok(native.includes('.get("connected")'));
  assert.ok(native.includes('watch_bot_connection'));
  assert.ok(native.includes('ensure_bot_runtime'));
  assert.ok(publisher.includes('Boolean(client?.isReady?.())'));
  assert.ok(publisher.includes('rssMb'));
  assert.ok(publisher.includes('cpuPercent'));
  assert.ok(index.includes('startManagerStatusPublisher(client, getBridgeStatus'));
  assert.ok(index.includes('retryPendingCatalogSync'));
});

test('monitoramento do Minecraft diferencia Bridge, kits recebidos, catálogo e venda', () => {
  const store = read('src/store.js');
  const publisher = read('src/manager-status.js');
  const native = read('desktop/src-tauri/src/bin/native.rs');

  assert.ok(store.includes('export function getPluginCatalogStatus'));
  assert.ok(publisher.includes('receivedKitCount'));
  assert.ok(publisher.includes('listedKitCount'));
  assert.ok(publisher.includes('forSaleKitCount'));
  assert.ok(native.includes('receivedKitCount'));
  assert.ok(native.includes('listedKitCount'));
  assert.ok(native.includes('saleable_kits'));
});

test('runtime local é preparado antes de iniciar e não exige npm install a cada clique', () => {
  const native = read('desktop/src-tauri/src/bin/native.rs');
  const prepare = read('desktop/src-tauri/scripts/prepare.mjs');
  const workflow = read('.github/workflows/central-windows.yml');

  assert.ok(native.includes('ensure_bot_runtime(runtime, tx)?'));
  assert.ok(native.includes('watch_bot_connection'));
  assert.ok(native.includes('attach_bot_folder'));
  assert.ok(prepare.includes('npm ci --omit=dev --no-audit --no-fund'));
  assert.ok(workflow.includes('Compilar interface Slint/Rust'));
  assert.ok(workflow.includes('Build NSIS installer and publish release'));
});

test('inicialização do Windows pode ser desativada sem ser reativada em todo boot', () => {
  const native = read('desktop/src-tauri/src/bin/native.rs');
  const slint = read('desktop/src-tauri/ui/main.slint');

  assert.ok(native.includes('initialize_default_autostart'));
  assert.ok(native.includes('autostart-initialized'));
  assert.ok(native.includes('StartupApproved'));
  assert.ok(slint.includes('Iniciar com o Windows'));
});

test('atualização usa manifesto versionado e verifica SHA-256 antes de substituir arquivos', () => {
  const native = read('desktop/src-tauri/src/bin/native.rs');
  const workflow = read('.github/workflows/central-windows.yml');
  const botManifest = JSON.parse(read('desktop/update-bot.json'));
  const appManifest = JSON.parse(read('desktop/update-central.json'));

  assert.ok(native.includes('BOT_MANIFEST_URL'));
  assert.ok(native.includes('APP_MANIFEST_URL'));
  assert.ok(native.includes('Sha256::digest'));
  assert.ok(native.includes('enclosed_name()'));
  assert.ok(workflow.includes('ASTHEN-CENTRAL-v$version-setup.exe'));
  assert.ok(botManifest.sha256.length === 64);
  assert.ok(appManifest.sha256.length === 64);
});

test('o instalador Tauri só empacota a UI nativa e os recursos privados do bot', () => {
  const config = JSON.parse(read('desktop/src-tauri/tauri.conf.json'));
  const launcher = read('desktop/src-tauri/src/main.rs');
  assert.equal(config.bundle.resources['resources/bot/'], 'bot/');
  assert.equal(config.bundle.resources['resources/native/'], 'native/');
  assert.ok(launcher.includes('asthen-central-native.exe'));
  assert.ok(!launcher.includes('WebviewWindow'));
});


test('status Minecraft diferencia kits recebidos de kits salvos e vendáveis na loja', () => {
  const interactions = read('src/interactions.js');
  const store = read('src/store.js');

  assert.ok(interactions.includes('getPluginCatalogStatus(interaction.guildId)'));
  assert.ok(interactions.includes("name: 'Recebidos pela API'"));
  assert.ok(interactions.includes("name: 'No catálogo da loja'"));
  assert.ok(interactions.includes("name: 'Disponíveis para venda'"));
  assert.ok(interactions.includes('catalogProblem'));
  assert.ok(store.includes('kit.missingFromPlugin !== true'));
  assert.ok(store.includes('export function getPluginCatalogStatus'));
});
