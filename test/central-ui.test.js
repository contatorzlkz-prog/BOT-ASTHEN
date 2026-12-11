import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Central é WinForms nativo, sem WebView, HTML ou WebGL', () => {
  const project = read('desktop/winforms/ASTHEN-CENTRAL.csproj');
  const form = read('desktop/winforms/CentralForm.cs');
  const service = read('desktop/winforms/CentralService.cs');

  assert.ok(project.includes('<TargetFrameworkVersion>v4.8</TargetFrameworkVersion>'));
  assert.ok(project.includes('System.Windows.Forms'));
  assert.ok(project.includes('System.Drawing'));
  assert.ok(form.includes('SmoothingMode.AntiAlias'));
  assert.ok(form.includes('NotifyIcon'));
  assert.ok(form.includes('ModernButton'));
  assert.ok(!form.toLowerCase().includes('webgl'));
  assert.ok(!form.includes('WebView'));
  assert.ok(!service.toLowerCase().includes('webview'));
});

test('status só é ONLINE quando o Discord confirma Ready e heartbeat continua válido', () => {
  const service = read('desktop/winforms/CentralService.cs');
  const publisher = read('src/manager-status.js');
  const index = read('src/index.js');

  assert.ok(service.includes('Bool(discord, "connected")'));
  assert.ok(service.includes('IsFresh'));
  assert.ok(service.includes('"expiresAt"'));
  assert.ok(publisher.includes('Boolean(client?.isReady?.())'));
  assert.ok(publisher.includes('rssMb'));
  assert.ok(publisher.includes('cpuPercent'));
  assert.ok(index.includes('startManagerStatusPublisher(client, getBridgeStatus'));
  assert.ok(index.includes('retryPendingCatalogSync'));
});

test('monitoramento do Minecraft diferencia Bridge, kits recebidos, catálogo e venda', () => {
  const store = read('src/store.js');
  const publisher = read('src/manager-status.js');
  const service = read('desktop/winforms/CentralService.cs');

  assert.ok(store.includes('export function getPluginCatalogStatus'));
  assert.ok(publisher.includes('receivedKitCount'));
  assert.ok(publisher.includes('listedKitCount'));
  assert.ok(publisher.includes('forSaleKitCount'));
  assert.ok(service.includes('"receivedKitCount"'));
  assert.ok(service.includes('"listedKitCount"'));
  assert.ok(service.includes('"forSaleKitCount"'));
  assert.ok(service.includes('asthen_runtime_presence'));
});

test('runtime local é preparado antes de iniciar e o Node é incluído no instalador', () => {
  const service = read('desktop/winforms/CentralService.cs');
  const prepare = read('desktop/winforms/scripts/prepare.mjs');
  const workflow = read('.github/workflows/central-windows.yml');

  assert.ok(service.includes('await PrepareAsync()'));
  assert.ok(service.includes('Arguments = "src/index.js"'));
  assert.ok(service.includes('ASTHEN_MANAGER_MODE'));
  assert.ok(service.includes('ASTHEN_DATA_DIR'));
  assert.ok(service.includes('node.exe'));
  assert.ok(prepare.includes('npm ci --omit=dev --no-audit --no-fund'));
  assert.ok(workflow.includes('msbuild desktop/winforms/ASTHEN-CENTRAL.csproj'));
  assert.ok(workflow.includes('resources\\bot\\node.exe'));
});

test('inicialização do Windows pode ser ligada e desligada pelo aplicativo', () => {
  const service = read('desktop/winforms/CentralService.cs');
  const form = read('desktop/winforms/CentralForm.cs');

  assert.ok(service.includes('Registry.CurrentUser.OpenSubKey(RunKey, true)'));
  assert.ok(service.includes('public void SetAutostart(bool enabled)'));
  assert.ok(service.includes('ASTHEN Central'));
  assert.ok(form.includes('Iniciar a Central e o bot com o Windows'));
});

test('atualização usa manifesto oficial e verifica SHA-256 antes de instalar', () => {
  const service = read('desktop/winforms/CentralService.cs');
  const workflow = read('.github/workflows/central-windows.yml');
  const botManifest = JSON.parse(read('desktop/update-bot.json'));
  const appManifest = JSON.parse(read('desktop/update-central.json'));

  assert.ok(service.includes('BotManifestUrl'));
  assert.ok(service.includes('AppManifestUrl'));
  assert.ok(service.includes('SHA256.Create()'));
  assert.ok(service.includes('DownloadVerifiedAsync'));
  assert.ok(service.includes('asset.StartsWith(prefix'));
  assert.ok(workflow.includes('ASTHEN-CENTRAL-v$version-setup.exe'));
  assert.equal(botManifest.sha256.length, 64);
  assert.equal(appManifest.sha256.length, 64);
});

test('instalador Inno Setup preserva dados existentes e fecha a Central antiga', () => {
  const installer = read('desktop/winforms/Installer.iss');
  const service = read('desktop/winforms/CentralService.cs');
  const workflow = read('.github/workflows/central-windows.yml');

  assert.ok(installer.includes('DefaultDirName={localappdata}\\Programs\\ASTHEN Central'));
  assert.ok(installer.includes('taskkill.exe'));
  assert.ok(installer.includes('recursesubdirs'));
  assert.ok(service.includes('PreservedRoot'));
  assert.ok(service.includes('".env"'));
  assert.ok(service.includes('"data"'));
  assert.ok(service.includes('"backups"'));
  assert.ok(service.includes('"plugins"'));
  assert.ok(workflow.includes('Inno Setup'));
});

test('a Central usa a arte do Bedrock e carrega o avatar do próprio bot no Discord', () => {
  const form = read('desktop/winforms/CentralForm.cs');
  const service = read('desktop/winforms/CentralService.cs');

  assert.ok(form.includes('minecraft-bedrock.gif'));
  assert.ok(form.includes('BrandArt.Discord'));
  assert.ok(form.includes('BrandArt.Supabase'));
  assert.ok(service.includes('https://discord.com/api/v10/users/@me'));
  assert.ok(service.includes('https://cdn.discordapp.com/avatars/'));
});

test('status compartilhado de outro computador é identificado separadamente do processo local', () => {
  const service = read('desktop/winforms/CentralService.cs');
  assert.ok(service.includes('Remote = remoteFresh && !local'));
  assert.ok(service.includes('read_shared_presence') === false);
  assert.ok(service.includes('asthen_runtime_presence'));
  assert.ok(service.includes('result.LocalControl = local'));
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
