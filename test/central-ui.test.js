import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Central usa WPF/XAML e mantém o runtime nativo do Windows', () => {
  const project = read('desktop/wpf/ASTHEN-CENTRAL-WPF.csproj');
  const app = read('desktop/wpf/App.xaml');
  const window = read('desktop/wpf/MainWindow.xaml');
  const code = read('desktop/wpf/MainWindow.xaml.cs');

  assert.ok(project.includes('<TargetFramework>net48</TargetFramework>'));
  assert.ok(project.includes('<UseWPF>true</UseWPF>'));
  assert.ok(project.includes('<UseWindowsForms>true</UseWindowsForms>'));
  assert.ok(project.includes('<ApplicationDefinition Include="App.xaml">'));
  assert.ok(project.includes('<Page Include="MainWindow.xaml">'));
  assert.ok(app.includes('RowApproveButtonStyle'));
  assert.ok(window.includes('OverviewPage'));
  assert.ok(window.includes('OrdersPage'));
  assert.ok(window.includes('TicketsPage'));
  assert.ok(window.includes('PerformancePage'));
  assert.ok(window.includes('CpuChart'));
  assert.ok(window.includes('MemoryChart'));
  assert.ok(code.includes('DoubleAnimation'));
  assert.ok(code.includes('DrawChart'));
  assert.ok(!window.toLowerCase().includes('webgl'));
  assert.ok(!window.includes('WebView'));
});

test('ícones vetoriais de Discord, Supabase e Minecraft e avatar do bot', () => {
  const app = read('desktop/wpf/App.xaml');
  const window = read('desktop/wpf/MainWindow.xaml');
  const service = read('desktop/wpf/CentralService.cs');
  const code = read('desktop/wpf/MainWindow.xaml.cs');

  assert.ok(app.includes('IconDiscord'));
  assert.ok(app.includes('IconSupabase'));
  assert.ok(window.includes('IconMinecraftTop'));
  assert.ok(window.includes('BotAvatar'));
  assert.ok(service.includes('https://discord.com/api/v10/users/@me'));
  assert.ok(service.includes('https://cdn.discordapp.com/avatars/'));
  assert.ok(code.includes('LoadBotAvatarAsync'));
});

test('status do dashboard usa o heartbeat real e métricas operacionais de tickets', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const publisher = read('src/manager-status.js');
  const index = read('src/index.js');

  assert.ok(service.includes('ReadSharedPresenceCachedAsync'));
  assert.ok(service.includes('result.DiscordOnline = Bool(discord, "connected")'));
  assert.ok(service.includes('TicketsOpen'));
  assert.ok(service.includes('OrdersPending'));
  assert.ok(service.includes('RecentTickets'));
  assert.ok(publisher.includes('getTicketStatus'));
  assert.ok(publisher.includes('tickets,'));
  assert.ok(index.includes('getTicketStatus: () =>'));
  assert.ok(index.includes('ordersPending: pendingOrders.length'));
  assert.ok(index.includes('openCount: open.length'));
});

test('aprovar, recusar e fechar usam as rotinas existentes do ASTHEN BOT', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const manager = read('src/manager-control.js');
  const actions = read('src/interactions.js');
  const index = read('src/index.js');
  const window = read('desktop/wpf/MainWindow.xaml');

  assert.ok(service.includes('SendManagerActionAsync'));
  assert.ok(service.includes('ASTHEN_CENTRAL_RESULT:'));
  assert.ok(manager.includes("command?.type !== 'central-action'"));
  assert.ok(manager.includes('onCommand(command)'));
  assert.ok(index.includes('handleCentralAction(client, command)'));
  assert.ok(actions.includes('export async function handleCentralAction'));
  assert.ok(actions.includes("action === 'order.approve'"));
  assert.ok(actions.includes("action === 'order.reject'"));
  assert.ok(actions.includes("action === 'ticket.close'"));
  assert.ok(actions.includes('await decideOrder(interaction'));
  assert.ok(actions.includes('await closeTicket(interaction'));
  assert.ok(actions.includes('findExistingOrderStaffPanel'));
  assert.ok(window.includes('ApproveOrder_Click'));
  assert.ok(window.includes('RejectOrder_Click'));
  assert.ok(window.includes('CloseTicket_Click'));
});

test('ações de ticket só ficam disponíveis quando o processo local está conectado', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  const app = read('desktop/wpf/App.xaml');

  assert.ok(service.includes('ticket.ActionsAvailable = result.LocalControl && result.DiscordOnline'));
  assert.ok(code.includes('if (service.IsLocalRunning)'));
  assert.ok(code.includes('data.Remote'));
  assert.ok(app.includes('Binding ActionsAvailable'));
});

test('inicialização, bandeja e ações locais podem ser controladas pela Central', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  const app = read('desktop/wpf/App.xaml');

  assert.ok(service.includes('public void SetAutostart(bool enabled)'));
  assert.ok(service.includes('NotifyIcon') === false);
  assert.ok(code.includes('CreateTrayIcon'));
  assert.ok(code.includes('HideToTray'));
  assert.ok(code.includes('Autostart_Changed'));
  assert.ok(read('desktop/wpf/MainWindow.xaml').includes('AutostartCheckBox'));
});

test('runtime local e instalação preservam dados e credenciais existentes', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const prepare = read('desktop/wpf/scripts/prepare.mjs');
  const workflow = read('.github/workflows/central-windows.yml');
  const installer = read('desktop/wpf/Installer.iss');

  assert.ok(prepare.includes('npm ci --omit=dev --no-audit --no-fund'));
  assert.ok(service.includes('PreservedRoot'));
  for (const name of ['".env"', '"data"', '"backups"', '"plugins"', '"logs"']) assert.ok(service.includes(name));
  assert.ok(installer.includes('DefaultDirName={localappdata}\\Programs\\ASTHEN Central'));
  assert.ok(installer.includes('CloseApplications=yes'));
  assert.ok(workflow.includes('ASTHEN-CENTRAL-WPF.csproj'));
  assert.ok(workflow.includes('Inno Setup'));
});

test('atualizações oficiais usam SHA-256 e manifestos separados', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const workflow = read('.github/workflows/central-windows.yml');
  const botManifest = JSON.parse(read('desktop/update-bot.json'));
  const appManifest = JSON.parse(read('desktop/update-central.json'));

  assert.ok(service.includes('BotManifestUrl'));
  assert.ok(service.includes('AppManifestUrl'));
  assert.ok(service.includes('SHA256.Create()'));
  assert.ok(service.includes('DownloadVerifiedAsync'));
  assert.ok(workflow.includes('ASTHEN-CENTRAL-v$version-setup.exe'));
  assert.equal(botManifest.sha256.length, 64);
  assert.equal(appManifest.sha256.length, 64);
});

test('catálogo Minecraft diferencia kits recebidos, listados e vendáveis', () => {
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
