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


test('INICIAR.bat roda sem ASTHEN Central e mantém o CMD visível no uso manual', () => {
  const launcher = read('INICIAR.bat');
  assert.ok(launcher.includes('where node'));
  assert.ok(launcher.includes('src/index.js'));
  assert.ok(launcher.includes('NODE_EXE'));
  assert.ok(launcher.includes('%~dp0node.exe'));
  assert.ok(launcher.includes('pause'));
  assert.ok(!/ASTHEN[- ]CENTRAL/i.test(launcher));
  assert.ok(!launcher.includes('ASTHEN-CENTRAL.exe'));
});

test('o mesmo INICIAR.bat funciona em modo oculto pela Central sem travar em erros', () => {
  const launcher = read('INICIAR.bat');
  const central = read('desktop/src-tauri/src/bin/native.rs');
  assert.ok(central.includes('call INICIAR.bat'));
  assert.ok(central.includes('.env("ASTHEN_MANAGER_MODE", "1")'));
  assert.ok(central.includes('creation_flags(0x08000000)'));
  assert.ok(launcher.includes('if "%ASTHEN_MANAGER_MODE%"=="1" exit /b 0'));
  assert.ok(launcher.includes('if "%ASTHEN_MANAGER_MODE%"=="1" exit /b 1'));
  assert.ok(central.includes('taskkill'));
});

test('a Central não anuncia atualização do bot sem pasta local vinculada', () => {
  const central = read('desktop/src-tauri/src/bin/native.rs');
  assert.ok(central.includes('let bot_folder_ready = is_bot_folder(&paths.bot);'));
  assert.ok(central.includes('if bot_folder_ready'));
  assert.ok(central.includes('Selecione a pasta do bot para verificar atualizações.'));
});


test('CMD e Central compartilham data e backups na pasta extraída do bot', () => {
  const launcher = read('INICIAR.bat');
  const installer = read('INSTALAR.bat');
  const central = read('desktop/src-tauri/src/bin/native.rs');
  assert.ok(launcher.includes('set "ASTHEN_DATA_DIR=%CD%\\data"'));
  assert.ok(launcher.includes('set "ASTHEN_BACKUP_DIR=%CD%\\backups"'));
  assert.ok(installer.includes('if not exist backups mkdir backups'));
  assert.ok(central.includes('paths.bot.join("data")'));
  assert.ok(central.includes('paths.bot.join("backups")'));
  assert.ok(central.includes('.env("ASTHEN_DATA_DIR", paths.bot.join("data"))'));
  assert.ok(central.includes('.env("ASTHEN_BACKUP_DIR", paths.bot.join("backups"))'));
});
