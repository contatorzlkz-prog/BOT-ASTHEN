const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;

let dashboard = null;
let settings = null;
let plugins = [];
let logs = [];
let logFilter = 'important';
let ramHistory = [];
let cpuHistory = [];
let currentUpdate = null;
let refreshing = false;

const $ = id => document.getElementById(id);

function toast(message, type) {
  const item = document.createElement('div');
  item.className = 'toast ' + (type || '');
  item.textContent = message;
  $('toast-region').appendChild(item);
  window.setTimeout(() => item.remove(), 3800);
}

async function call(command, args) {
  try { return await invoke(command, args || {}); }
  catch (error) {
    toast(String(error), 'error');
    throw error;
  }
}

function switchPage(name) {
  document.querySelectorAll('.page').forEach(page => page.classList.toggle('active', page.id === 'page-' + name));
  document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item.dataset.page === name));
  const labels = { dashboard: 'Visão geral', logs: 'Atividade', plugins: 'Plugins', settings: 'Configurações' };
  $('topbar-page').textContent = labels[name] || 'ASTHEN';
  if (name === 'logs') renderLogs();
  if (name === 'plugins') loadPlugins();
  if (name === 'settings') loadSettings();
}

document.querySelectorAll('[data-page]').forEach(button => {
  button.addEventListener('click', () => switchPage(button.dataset.page));
});

function setStatusDot(id, mode) {
  const element = $(id);
  if (!element) return;
  element.className = 'status-dot ' + mode;
}
function setIndicator(id, mode) {
  const element = $(id);
  if (!element) return;
  element.className = 'connection-indicator ' + mode;
}

function drawChart(canvasId, values, maxValue) {
  const canvas = $(canvasId);
  if (!canvas) return;
  const width = Math.max(100, canvas.clientWidth);
  const height = Math.max(50, canvas.clientHeight);
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);

  for (let i = 1; i < 4; i++) {
    const y = (height / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.strokeStyle = 'rgba(170,181,199,.10)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  if (values.length < 2) return;
  const max = Math.max(1, maxValue || Math.max(...values));
  const points = values.map((value, index) => ({
    x: (width / (values.length - 1)) * index,
    y: height - 5 - (Math.max(0, value) / max) * (height - 12)
  }));
  ctx.beginPath();
  points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
  ctx.strokeStyle = '#9872a5';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
  const last = points[points.length - 1];
  ctx.beginPath();
  ctx.arc(last.x, last.y, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = '#c9adcf';
  ctx.fill();
}

function updateCharts(ram, cpu) {
  ramHistory.push(Number(ram) || 0);
  cpuHistory.push(Number(cpu) || 0);
  if (ramHistory.length > 38) ramHistory.shift();
  if (cpuHistory.length > 38) cpuHistory.shift();
  drawChart('ram-chart', ramHistory, Math.max(128, ...ramHistory) * 1.15);
  drawChart('cpu-chart', cpuHistory, Math.max(100, ...cpuHistory) * 1.1);
}

function ago(value) {
  if (!value) return 'Sem contato';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sem contato';
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return 'há ' + seconds + ' s';
  if (seconds < 3600) return 'há ' + Math.floor(seconds / 60) + ' min';
  return date.toLocaleString('pt-BR');
}

async function refreshDashboard() {
  if (refreshing) return;
  refreshing = true;
  try {
    dashboard = await call('get_dashboard');
    const running = dashboard.botRunning;
    $('bot-state').textContent = running ? 'ASTHEN está ativo' : 'ASTHEN está parado';
    $('bot-description').textContent = running
      ? 'O processo do bot está executando nesta máquina.'
      : 'Inicie o bot para conectar ao Discord e ao Minecraft.';
    $('bot-chip').innerHTML = '';
    const chipDot = document.createElement('i');
    chipDot.className = 'status-dot ' + (running ? 'online' : 'idle');
    $('bot-chip').append(chipDot, document.createTextNode(running ? ' Em execução' : ' Parado'));
    $('topbar-state').textContent = running ? (dashboard.discordConnected ? 'Discord conectado' : 'Bot em inicialização') : 'Desconectado';
    setStatusDot('topbar-dot', running ? (dashboard.discordConnected ? 'online' : 'warn') : 'idle');
    $('ram-value').textContent = dashboard.memoryMb == null ? '—' : dashboard.memoryMb.toFixed(0) + ' MB';
    $('cpu-value').textContent = dashboard.cpuPercent == null ? '—' : dashboard.cpuPercent.toFixed(1) + '%';
    $('bot-version').textContent = dashboard.botVersion || '—';
    $('pid-value').textContent = dashboard.pid ? String(dashboard.pid) : '—';
    $('manager-version').textContent = dashboard.managerVersion || '0.1.0';
    $('start-bot').disabled = running;
    $('stop-bot').disabled = !running;
    $('restart-bot').disabled = !running;
    $('discord-state').textContent = dashboard.discordConnected ? 'Conectado' : (running ? 'Conectando...' : 'Desconectado');
    $('discord-detail').textContent = dashboard.discordUser || (dashboard.discordConnected ? 'Sessão ativa' : 'Aguardando inicialização');
    $('guild-count').textContent = dashboard.guildCount + (dashboard.guildCount === 1 ? ' servidor' : ' servidores');
    setIndicator('discord-indicator', dashboard.discordConnected ? 'online' : (running ? 'warn' : ''));
    $('minecraft-state').textContent = dashboard.pluginOnline ? 'Conectado' : (dashboard.bridgeRunning ? 'Aguardando plugin' : 'Desconectado');
    $('minecraft-detail').textContent = dashboard.pluginOnline ? 'DiscordKitBridge respondeu recentemente' : (dashboard.bridgeRunning ? 'API local ativa · aguardando Minecraft' : 'API local indisponível');
    $('queue-count').textContent = dashboard.pendingJobs + (dashboard.pendingJobs === 1 ? ' pedido na fila' : ' pedidos na fila');
    setIndicator('minecraft-indicator', dashboard.pluginOnline ? 'online' : (dashboard.bridgeRunning ? 'warn' : ''));
    $('ram-chart-value').textContent = dashboard.memoryMb == null ? '—' : dashboard.memoryMb.toFixed(0);
    $('cpu-chart-value').textContent = dashboard.cpuPercent == null ? '—' : dashboard.cpuPercent.toFixed(1);
    $('ram-chart-average').textContent = ramHistory.length > 2 ? 'Histórico recente' : 'Aguardando dados';
    $('cpu-chart-average').textContent = cpuHistory.length > 2 ? 'Histórico recente' : 'Aguardando dados';
    $('last-update').textContent = dashboard.lastStatusUpdate ? 'Estado ' + ago(dashboard.lastStatusUpdate) : 'Atualizado agora';
    $('supabase-state').textContent = settings && settings.supabaseKeyConfigured ? 'Chave configurada' : 'Aguardando configuração';
    $('supabase-indicator').className = 'mini-status ' + (settings && settings.supabaseKeyConfigured ? 'online' : '');
    updateCharts(dashboard.memoryMb, dashboard.cpuPercent);
  } catch (error) {
    $('last-update').textContent = 'Falha ao atualizar';
  } finally {
    refreshing = false;
  }
}

function logIsImportant(item) {
  return item.level === 'error' || item.level === 'warning' || item.level === 'success'
    || /online|iniciad|encerrad|conectad|desconectad/i.test(item.message);
}

function filteredLogs() {
  if (logFilter === 'error') return logs.filter(item => item.level === 'error');
  if (logFilter === 'all') return logs;
  return logs.filter(logIsImportant);
}

function renderLogs() {
  const list = $('logs-list');
  list.replaceChildren();
  const visible = filteredLogs().slice().reverse();
  $('logs-total').textContent = visible.length + (visible.length === 1 ? ' registro' : ' registros');
  $('log-count').textContent = String(logs.length);
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum evento para este filtro.';
    list.appendChild(empty);
    return;
  }
  for (const item of visible) {
    const row = document.createElement('div');
    row.className = 'log-row';
    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = new Date(item.timestamp * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const source = document.createElement('span');
    source.className = 'log-source';
    source.textContent = item.source === 'central' ? 'Central' : item.source === 'stderr' ? 'Bot · erro' : 'Bot';
    const message = document.createElement('span');
    message.className = 'log-message';
    message.textContent = item.message;
    const level = document.createElement('span');
    level.className = 'log-level ' + item.level;
    level.textContent = item.level === 'error' ? 'Erro' : item.level === 'warning' ? 'Atenção' : item.level === 'success' ? 'OK' : 'Info';
    row.append(time, source, message, level);
    list.appendChild(row);
  }
}

function addLog(item) {
  if (!item || typeof item.message !== 'string') return;
  logs.push(item);
  if (logs.length > 900) logs.shift();
  $('log-count').textContent = String(logs.length);
  if ($('page-logs').classList.contains('active')) renderLogs();
}

async function loadLogs() {
  try {
    logs = await call('get_logs');
    $('log-count').textContent = String(logs.length);
    renderLogs();
  } catch (_) {}
}

async function clearLogs() {
  if (!window.confirm('Limpar o histórico de atividade desta central? Isso não altera os dados do bot no Discord.')) return;
  try {
    await call('clear_logs');
    logs = [];
    renderLogs();
    toast('Histórico limpo.', 'success');
  } catch (_) {}
}

async function loadSettings() {
  try {
    settings = await call('get_bot_settings');
    $('client-id').value = settings.clientId || '';
    $('guild-id').value = settings.guildId || '';
    $('supabase-url').value = settings.supabaseUrl || '';
    $('token-state').textContent = settings.tokenConfigured ? 'Token salvo localmente' : 'Ainda não configurado';
    $('supabase-key-state').textContent = settings.supabaseKeyConfigured ? 'Chave salva localmente' : 'Ainda não configurada';
    $('bridge-state').textContent = settings.bridgeSecretConfigured ? 'Chave salva localmente' : 'Será gerada automaticamente se ficar vazia';
  } catch (_) {}
}

async function saveSettings(event) {
  event.preventDefault();
  const button = $('save-settings');
  button.disabled = true;
  try {
    settings = await call('save_bot_settings', {
      input: {
        discordToken: $('discord-token').value,
        clientId: $('client-id').value,
        guildId: $('guild-id').value,
        supabaseUrl: $('supabase-url').value,
        supabaseKey: $('supabase-key').value,
        bridgeSecret: $('bridge-secret').value
      }
    });
    $('discord-token').value = '';
    $('supabase-key').value = '';
    $('bridge-secret').value = '';
    await loadSettings();
    await refreshDashboard();
    toast('Configurações salvas no computador.', 'success');
  } catch (_) {
  } finally {
    button.disabled = false;
  }
}

async function loadPlugins() {
  try {
    plugins = await call('list_plugins');
    renderPlugins();
  } catch (_) {}
}

function renderPlugins() {
  const target = $('plugins-list');
  target.replaceChildren();
  $('plugin-count').textContent = plugins.length + (plugins.length === 1 ? ' plugin' : ' plugins');
  $('plugin-summary').textContent = plugins.filter(plugin => plugin.enabled && plugin.installed).length + ' ativos';
  if (!plugins.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum plugin instalado. Abra a pasta para adicionar uma extensão.';
    target.appendChild(empty);
    return;
  }
  for (const plugin of plugins) {
    const card = document.createElement('article');
    card.className = 'plugin-card';
    const symbol = document.createElement('div');
    symbol.className = 'plugin-symbol';
    symbol.innerHTML = '<svg viewBox="0 0 24 24"><path d="M8 4v4M16 4v4M4 9h16v10H4zM9 13h.01M15 13h.01"/></svg>';
    const copy = document.createElement('div');
    copy.className = 'plugin-copy';
    const name = document.createElement('strong');
    name.textContent = plugin.name;
    const description = document.createElement('span');
    description.textContent = plugin.description || ('Versão ' + plugin.version);
    copy.append(name, description);
    const meta = document.createElement('span');
    meta.className = 'plugin-meta';
    meta.textContent = plugin.installed ? 'v' + plugin.version : 'Incompleto';
    const toggle = document.createElement('button');
    toggle.className = 'plugin-toggle' + (plugin.enabled ? ' on' : '');
    toggle.title = plugin.enabled ? 'Desativar plugin' : 'Ativar plugin';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.disabled = !plugin.installed || plugin.invalid;
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      try {
        await call('set_plugin_enabled', { pluginId: plugin.id, enabled: !plugin.enabled });
        plugin.enabled = !plugin.enabled;
        renderPlugins();
        toast('Plugin atualizado. Reinicie o bot para aplicar.', 'success');
      } catch (_) {
        toggle.disabled = false;
      }
    });
    card.append(symbol, copy, meta, toggle);
    target.appendChild(card);
  }
}

async function checkUpdates(silent) {
  try {
    currentUpdate = await call('check_updates');
    const banner = $('update-banner');
    if (currentUpdate.available) {
      banner.classList.remove('hidden');
      $('update-title').textContent = 'ASTHEN Central ' + currentUpdate.latestVersion + ' disponível';
      $('update-notes').textContent = (currentUpdate.notes || 'Atualização pronta para instalar.') .replace(/\s+/g, ' ').slice(0, 160);
      if (!silent) {
        toast('Uma atualização da central está disponível.', 'success');
        await call('notify_user', { title: 'ASTHEN Central', body: 'Uma nova versão está pronta para instalar.' }).catch(() => {});
      }
    } else {
      banner.classList.add('hidden');
      if (!silent) toast('A central já está atualizada.', 'success');
    }
  } catch (_) {
    if (!silent) toast('Não foi possível verificar atualizações no GitHub.', 'error');
  }
}

async function installUpdate() {
  if (!currentUpdate || !currentUpdate.available) return;
  const button = $('install-update');
  button.disabled = true;
  button.textContent = 'Verificando e instalando...';
  try {
    await call('install_update', {
      assetUrl: currentUpdate.assetUrl,
      checksumUrl: currentUpdate.checksumUrl
    });
    toast('Atualização verificada. A central será reiniciada.', 'success');
  } catch (_) {
    button.disabled = false;
    button.textContent = 'Atualizar central';
  }
}

$('start-bot').addEventListener('click', async () => {
  try {
    const result = await call('start_bot');
    toast('Bot iniciado · PID ' + result, 'success');
    await refreshDashboard();
  } catch (_) {}
});
$('stop-bot').addEventListener('click', async () => {
  try { await call('stop_bot'); await refreshDashboard(); }
  catch (_) {}
});
$('restart-bot').addEventListener('click', async () => {
  try { await call('restart_bot'); toast('Bot reiniciado.', 'success'); await refreshDashboard(); }
  catch (_) {}
});
$('refresh-dashboard').addEventListener('click', refreshDashboard);
$('refresh-logs').addEventListener('click', loadLogs);
$('clear-logs').addEventListener('click', clearLogs);
$('settings-form').addEventListener('submit', saveSettings);
$('install-update').addEventListener('click', installUpdate);
$('dismiss-update').addEventListener('click', () => $('update-banner').classList.add('hidden'));
$('open-plugins-folder').addEventListener('click', () => call('open_plugins_folder'));
$('open-bot-folder').addEventListener('click', () => call('open_bot_folder'));
$('open-data-folder').addEventListener('click', () => call('open_data_folder'));

document.querySelectorAll('[data-filter]').forEach(button => {
  button.addEventListener('click', () => {
    logFilter = button.dataset.filter;
    document.querySelectorAll('[data-filter]').forEach(item => item.classList.toggle('active', item === button));
    renderLogs();
  });
});

$('minimize-window').addEventListener('click', () => call('minimize_window'));
$('maximize-window').addEventListener('click', () => call('toggle_maximize'));
$('hide-window').addEventListener('click', () => call('hide_window'));

async function init() {
  try {
    await listen('central-log', event => addLog(event.payload));
    await loadLogs();
    await loadSettings();
    await loadPlugins();
    await refreshDashboard();
    await checkUpdates(true);
    toast('ASTHEN Central pronta.', 'success');
  } catch (error) {
    toast(String(error), 'error');
  }
  window.setInterval(refreshDashboard, 3000);
  window.setInterval(() => {
    if ($('page-logs').classList.contains('active')) loadLogs();
  }, 10000);
  window.setInterval(() => checkUpdates(true), 15 * 60 * 1000);
  window.addEventListener('resize', () => {
    drawChart('ram-chart', ramHistory, Math.max(128, ...ramHistory) * 1.15);
    drawChart('cpu-chart', cpuHistory, Math.max(100, ...cpuHistory) * 1.1);
  });
}

init();
