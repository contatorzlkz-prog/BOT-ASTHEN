import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('script do túnel valida a API pelo endpoint HTTP de saúde, com limite de tentativas', () => {
  const script = read('INICIAR-TUNEL.bat');
  assert.match(script, /127\.0\.0\.1:8787\/health/);
  assert.match(script, /for \/L %%I in \(1,1,10\)/);
  assert.match(script, /cloudflared\.exe/);
  assert.doesNotMatch(script, /API ativa em http:\/\/127\.0\.0\.1:8787/);
});

test('script de restauração registra e preserva o estado anterior da tarefa agendada', () => {
  const script = read('RESTAURAR.bat');
  assert.match(script, /Get-ScheduledTask/);
  assert.match(script, /TASK_STATE=UNKNOWN/);
  assert.match(script, /NOT_FOUND/);
  assert.match(script, /TASK_STATE.*ENABLED/);
  assert.match(script, /TASK_STATE.*DISABLED/);
  assert.match(script, /:restore_task_state/);
  assert.doesNotMatch(script, /schtasks \/Change \/TN "ASTHEN BOT" \/Enable >nul 2>nul\s*pause\s*exit/);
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


test('documentação do túnel usa o health check e não o teste antigo por HTTP 401 na raiz', () => {
  const docs = read('docs/TUNNEL-SETUP.md');
  assert.match(docs, /127\.0\.0\.1:8787\/health/);
  assert.match(docs, /\/health no navegador/);
  assert.match(docs, /HTTP 200/);
  assert.doesNotMatch(docs, /HTTP 401 na raiz/);
});

test('workflow exclui arquivos .env com sufixos, além de dados e backups', () => {
  const workflow = read('.github/workflows/release-zip.yml');
  assert.ok(workflow.includes("--exclude='.env*'"));
  assert.ok(workflow.includes("--exclude='*/.env*'"));
  assert.match(workflow, /\\\.env\[\^\/\]\*\$/);
});
