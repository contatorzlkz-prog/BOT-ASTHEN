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
  assert.ok(project.includes('<UseWPF>true</UseWPF>'));
  assert.ok(project.includes('<UseWindowsForms>true</UseWindowsForms>'));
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
  assert.ok(installer.includes('DefaultDirName={localappdata}\\Programs\\Central Asthen'));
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
  assert.ok(workflow.includes('Central-COIN-v$version-setup.exe'));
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

test('janela usa barra nativa personalizada, arrastar, maximizar e botões de controle', () => {
  const app = read('desktop/wpf/App.xaml');
  const window = read('desktop/wpf/MainWindow.xaml');
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  assert.ok(app.includes('ChromeButtonStyle'));
  assert.ok(app.includes('IconSettings'));
  assert.ok(window.includes('WindowStyle="None"'));
  assert.ok(window.includes('WindowChrome CaptionHeight="36"'));
  assert.ok(window.includes('MinimizeWindow_Click'));
  assert.ok(window.includes('MaximizeWindow_Click'));
  assert.ok(window.includes('CloseWindow_Click'));
  assert.ok(code.includes('TitleBar_MouseLeftButtonDown'));
  assert.ok(code.includes('DragMove()'));
  assert.ok(code.includes('ToggleMaximize()'));
});

test('menu da bandeja usa identidade preta e dourada, translucidez e blur do Windows', () => {
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  assert.ok(code.includes('ShowTrayMenu'));
  assert.ok(code.includes('Color.FromRgb(255, 196, 0)'));
  assert.ok(code.includes('Text = "C"'));
  assert.ok(code.includes('AllowsTransparency = true'));
  assert.ok(code.includes('DwmEnableBlurBehindWindow'));
  assert.ok(code.includes('CreateTrayMenuItem'));
  assert.ok(code.includes('Reiniciar bot'));
  assert.ok(code.includes('ExitApplicationAsync'));
});

test('atividade estrutura eventos e remove duplicações de console', () => {
  const app = read('desktop/wpf/MainWindow.xaml');
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  const service = read('desktop/wpf/CentralService.cs');
  assert.ok(app.includes('ActivityLogTemplate'));
  assert.ok(app.includes('Binding LevelBrush'));
  assert.ok(code.includes('ParseLogEntry'));
  assert.ok(code.includes('LevelBack'));
  assert.ok(code.includes('lastLogKey'));
  assert.ok(service.includes('central.previous.log'));
});

test('tickets usam heartbeat e fallback local sem depender de uma única forma de array', () => {
  const service = read('desktop/wpf/CentralService.cs');
  const index = read('src/index.js');
  assert.ok(service.includes('ReadLocalTicketStatus'));
  assert.ok(service.includes('Path.Combine(BotPath, "data", "state.json")'));
  assert.ok(service.includes('System.Collections.IEnumerable rows'));
  assert.ok(index.includes('summaryVersion: 1'));
  assert.ok(index.includes('.slice(0, 100)'));
  assert.ok(index.includes("String(ticket.status || '').trim().toLowerCase()"));
});

test('atualizador libera cópia local quando host remoto está online e baixa exe com SHA antes de abrir', () => {
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  const service = read('desktop/wpf/CentralService.cs');
  assert.ok(code.includes('!service.IsLocalRunning && !actionBusy'));
  assert.ok(!code.includes('!service.IsLocalRunning && !remote'));
  assert.ok(service.includes('DownloadVerifiedToFileAsync'));
  assert.ok(service.includes('HttpCompletionOption.ResponseHeadersRead'));
  assert.ok(service.includes('File.Move(temporary, destination)'));
  assert.ok(service.includes('SHA-256 não corresponde ao manifesto'));
  assert.ok(service.includes('UseShellExecute = true'));
  assert.ok(service.includes('IsBotFolder(BotPath)'));
});

test('falha de sincronização dos kits é repetida e o snapshot remoto é confirmado', () => {
  const index = read('src/index.js');
  const bridge = read('src/bridge.js');
  const server = read('bot-integration/coin-bridge.js');
  const manager = read('src/manager-status.js');
  const interactions = read('src/interactions.js');

  assert.ok(index.includes('else if (result.failed)'));
  assert.ok(index.includes('A sincronização será repetida.'));
  assert.ok(index.includes('await confirmCatalogSnapshotInSupabase(result)'));
  assert.ok(index.includes('await flushSupabaseSync()'));
  assert.ok(index.includes('getSupabaseStatus()'));
  assert.ok(server.includes('lastUnauthorizedRoute = String(url.pathname'));
  assert.ok(bridge.includes('lastUnauthorizedRoute:'));
  assert.ok(manager.includes('lastAuthErrorAt: bridge.lastUnauthorizedAt'));
  assert.ok(interactions.includes('Autenticação recusada'));
  assert.ok(interactions.includes('Snapshot Supabase'));
});


test('identidade do aplicativo é Central COIN e não mantém o codinome ONYX', () => {
  const app = read('desktop/wpf/App.xaml');
  const window = read('desktop/wpf/MainWindow.xaml');
  const code = read('desktop/wpf/MainWindow.xaml.cs');
  const metadata = read('desktop/wpf/VersionInfo.cs');
  const installer = read('desktop/wpf/Installer.iss');

  for (const source of [app, window, code, metadata, installer]) {
    assert.doesNotMatch(source, /onyx/i);
  }
  assert.ok(window.includes('Title="Central COIN"'));
  assert.ok(window.includes('Text="Central COIN"'));
  assert.ok(window.includes('Text="v1"'));
  assert.ok(metadata.includes('AssemblyProduct("Central COIN")'));
  assert.ok(installer.includes('#define AppName "Central COIN"'));
  assert.ok(installer.includes('DeleteFile(ExpandConstant'), 'atalhos com o nome antigo devem ser removidos sem usar a função Pascal de strings');
  assert.ok(installer.includes('DefaultDirName={localappdata}\\Programs\\Central Asthen'),
    'o caminho existente é mantido para atualizar sem criar uma segunda instalação');
});
