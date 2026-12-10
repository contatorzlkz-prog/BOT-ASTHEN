import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('launcher do túnel chama o PowerShell dedicado', () => {
  const launcher = read('INICIAR-TUNEL.bat');
  const script = read('windows/start-tunnel.ps1');
  assert.match(launcher, /windows\\\\start-tunnel\\.ps1/);
  assert.match(script, /127\\.0\\.0\\.1/);
  assert.match(script, /\\/healthz/);
  assert.match(script, /for \\(\$attempt = 1; \$attempt -le 5; \$attempt\+\+\\)/);
  assert.match(script, /ASTHEN BOT/);
  assert.match(script, /cloudflared/);
  assert.match(script, /trycloudflare\\.com/);
  assert.match(script, /AddSeconds\(30\)/);
});

test('o health check do túnel verifica o processo do ASTHEN BOT antes de iniciar cloudflared', () => {
  const script = read('windows/start-tunnel.ps1');
  assert.match(script, /asthen\\.pid/);
  assert.match(script, /Win32_Process/);
  assert.match(script, /src\\\\index\\\\\\.js/);
  assert.match(script, /No credentials are sent to \/healthz/);
  assert.match(script, /TUNEL_JA_ATIVO/);
});

test('restauração consulta o estado da tarefa e preserva ENABLED, DISABLED ou ABSENT', () => {
  const script = read('RESTAURAR.bat');
  const helper = read('windows/get-autostart-state.ps1');
  assert.match(script, /get-autostart-state\\.ps1/);
  assert.match(script, /AUTOSTART_STATE/);
  assert.match(script, /:finalize/);
  assert.match(helper, /Get-ScheduledTask/);
  assert.match(helper, /ABSENT/);
  assert.match(helper, /DISABLED/);
  assert.match(helper, /ENABLED/);
  assert.match(helper, /exit 1/);
});

test('workflow de release monitora scripts de Windows e audita dependências', () => {
  const workflow = read('.github/workflows/release-zip.yml');
  for (const path of [
    'windows/**',
    'RESTAURAR.bat',
    'INICIAR-TUNEL.bat',
    'INSTALAR-AUTOSTART.bat',
    'REMOVER-AUTOSTART.bat'
  ]) assert.ok(workflow.includes(path), 'path ausente: ' + path);
  assert.match(workflow, /npm audit --audit-level=high/);
  assert.match(workflow, /Pacote contem dados locais/);
});

test('documentação do túnel usa /healthz sem confundir liveness com conexão do plugin', () => {
  const docs = read('docs/TUNNEL-SETUP.md');
  assert.match(docs, /127\\.0\\.0\\.1:8787\\/healthz/);
  assert.match(docs, /\\/healthz no navegador/);
  assert.match(docs, /HTTP 200/);
  assert.match(docs, /não prova que o plugin está conectado|não confirma que o plugin está conectado/i);
  assert.doesNotMatch(docs, /HTTP 401 na raiz/);
});

test('workflow exclui arquivos .env com sufixos, além de dados e backups', () => {
  const workflow = read('.github/workflows/release-zip.yml');
  assert.ok(workflow.includes("--exclude='.env*'"));
  assert.ok(workflow.includes("--exclude='*/.env*'"));
  assert.match(workflow, /\\\\\\\.env\[\^\/\]\*\$/);
});
