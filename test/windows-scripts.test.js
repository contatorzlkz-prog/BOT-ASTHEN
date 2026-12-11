import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('launcher do túnel chama o PowerShell dedicado', () => {
  const launcher = read('INICIAR-TUNEL.bat');
  const script = read('windows/start-tunnel.ps1');
  assert.ok(launcher.includes('windows\\start-tunnel.ps1'));
  assert.ok(script.includes('127.0.0.1'));
  assert.ok(script.includes('/healthz'));
  assert.ok(script.includes('$attempt -le 5'));
  assert.ok(script.includes('ASTHEN BOT'));
  assert.ok(script.includes('cloudflared'));
  assert.ok(script.includes('trycloudflare.com'));
  assert.ok(script.includes('AddSeconds(30)'));
});

test('o health check do túnel verifica o processo do ASTHEN BOT antes de iniciar cloudflared', () => {
  const script = read('windows/start-tunnel.ps1');
  assert.ok(script.includes('asthen.pid'));
  assert.ok(script.includes('Win32_Process'));
  assert.ok(script.includes('index\\.js'));
  assert.ok(script.includes('/healthz'));
  assert.ok(script.includes('TUNEL_JA_ATIVO'));
});

test('restauração consulta o estado da tarefa e preserva ENABLED, DISABLED ou ABSENT', () => {
  const script = read('RESTAURAR.bat');
  const helper = read('windows/get-autostart-state.ps1');
  assert.ok(script.includes('get-autostart-state.ps1'));
  assert.ok(script.includes('AUTOSTART_STATE'));
  assert.ok(script.includes(':finalize'));
  assert.ok(helper.includes('Get-ScheduledTask'));
  assert.ok(helper.includes('ABSENT'));
  assert.ok(helper.includes('DISABLED'));
  assert.ok(helper.includes('ENABLED'));
  assert.ok(helper.includes('exit 1'));
});

test('workflow de release monitora scripts de Windows e audita dependências', () => {
  const workflow = read('.github/workflows/release-zip.yml');
  const builder = read('.github/scripts/build-release-zip.py');
  for (const path of [
    'windows/**',
    'RESTAURAR.bat',
    'INICIAR-TUNEL.bat',
    'INSTALAR-AUTOSTART.bat',
    'REMOVER-AUTOSTART.bat'
  ]) assert.ok(workflow.includes(path), 'path ausente: ' + path);
  assert.ok(workflow.includes('npm audit --audit-level=high'));
  assert.ok(builder.includes('SKIP_COMPONENTS'));
  assert.ok(builder.includes('SKIP_NAMES'));
  assert.ok(builder.includes('SECRET_PATTERNS'));
});

test('documentação do túnel usa /healthz sem confundir liveness com conexão do plugin', () => {
  const docs = read('docs/TUNNEL-SETUP.md');
  assert.ok(docs.includes('127.0.0.1:8787/healthz'));
  assert.ok(docs.includes('/healthz no navegador'));
  assert.ok(docs.includes('HTTP 200'));
  assert.ok(docs.includes('não prova que o plugin está conectado'));
  assert.ok(!docs.includes('HTTP 401 na raiz'));
});

test('empacotador exclui arquivos .env com sufixos e dados locais', () => {
  const builder = read('.github/scripts/build-release-zip.py');
  assert.ok(builder.includes('.env'));
  assert.ok(builder.includes('SKIP_SUFFIXES'));
  assert.ok(builder.includes('SECRET_PATTERNS'));
  assert.ok(builder.includes('REQUIRED_FILES'));
});

test('INICIAR.bat segue independente da ASTHEN Central e mantém o CMD visível', () => {
  const launcher = read('INICIAR.bat');
  assert.ok(launcher.includes('where node'));
  assert.ok(launcher.includes('src/index.js'));
  assert.ok(launcher.includes('NODE_EXE'));
  assert.ok(launcher.includes('%~dp0node.exe'));
  assert.ok(launcher.includes('pause'));
  assert.ok(!/ASTHEN[- ]CENTRAL/i.test(launcher));
  assert.ok(!launcher.includes('ASTHEN-CENTRAL.exe'));
});

test('o runtime WPF gerencia o bot por stdin sem criar outro processo de gerenciamento', () => {
  const launcher = read('INICIAR.bat');
  const service = read('desktop/wpf/CentralService.cs');
  const manager = read('src/manager-control.js');
  assert.ok(service.includes('Arguments = "src/index.js"'));
  assert.ok(service.includes('ASTHEN_MANAGER_MODE'));
  assert.ok(service.includes('ASTHEN_DATA_DIR'));
  assert.ok(service.includes('WriteLineAsync("shutdown")'));
  assert.ok(service.includes('SendManagerActionAsync'));
  assert.ok(manager.includes("raw.toLowerCase() === 'shutdown'"));
  assert.ok(manager.includes("command?.type !== 'central-action'"));
  assert.ok(launcher.includes('set "ASTHEN_DATA_DIR=%CD%\\data"'));
});

test('CMD e Central compartilham data, backups e .env da pasta do bot', () => {
  const launcher = read('INICIAR.bat');
  const installer = read('INSTALAR.bat');
  const service = read('desktop/wpf/CentralService.cs');
  assert.ok(launcher.includes('set "ASTHEN_DATA_DIR=%CD%\\data"'));
  assert.ok(launcher.includes('set "ASTHEN_BACKUP_DIR=%CD%\\backups"'));
  assert.ok(installer.includes('if not exist backups mkdir backups'));
  assert.ok(service.includes('Path.Combine(BotPath, "data")'));
  assert.ok(service.includes('Path.Combine(BotPath, "backups")'));
  assert.ok(service.includes('ASTHEN_DATA_DIR'));
  assert.ok(service.includes('".env"'));
});
