'use strict';

const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;
const $ = id => document.getElementById(id);

let dashboard = null;
let settings = null;
let plugins = [];
let logs = [];
let logFilter = 'important';
let ramHistory = [];
let cpuHistory = [];
let currentAppUpdate = null;
let currentBotUpdate = null;
let refreshing = false;
let lastAppNotice = '';
let lastBotNotice = '';

async function call(command, args = {}) {
  try {
    return await invoke(command, args);
  } catch (error) {
    toast(String(error), 'error');
    throw error;
  }
}

function toast(message, type = '') {
  const item = document.createElement('div');
  item.className = 'toast ' + type;
  item.textContent = message;
  $('toast-region').appendChild(item);
  window.setTimeout(() => item.remove(), 3800);
}

function setDot(id, state) {
  const element = $(id);
  if (element) element.className = 'status-dot ' + (state || 'idle');
}

function setIndicator(id, state) {
  const element = $(id);
  if (element) element.className = 'connection-indicator ' + (state || '');
}

function setPill(id, text, state = 'neutral') {
  const element = $(id);
  if (!element) return;
  element.textContent = text;
  element.className = 'state-pill ' + state;
}

function switchPage(page) {
  document.querySelectorAll('.page').forEach(element => {
    element.classList.toggle('active', element.id === 'page-' + page);
  });
  document.querySelectorAll('.nav-item').forEach(element => {
    element.classList.toggle('active', element.dataset.page === page);
  });
  const labels = {
    home: 'Visão geral',
    updates: 'Atualizações',
    activity: 'Atividade',
    settings: 'Configurações'
  };
  $('topbar-page').textContent = labels[page] || 'ASTHEN';
  if (page === 'activity') loadLogs();
  if (page === 'updates') checkAllUpdates(true);
  if (page === 'settings') {
    loadSettings();
    loadPlugins();
  }
}

document.querySelectorAll('[data-page]').forEach(button => {
  button.addEventListener('click', () => switchPage(button.dataset.page));
});

function timeLabel(value) {
  if (!value) return '—';
  const number = Number(value);
  const date = new Date(number > 1e12 ? number : number * 1000);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function drawChart(id, values, lineColor, fillColor, unit) {
  const canvas = $(id);
  if (!canvas) return;

  const width = Math.max(120, canvas.clientWidth);
  const height = Math.max(76, canvas.clientHeight);
  const ratio = Math.max(1, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);

  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const left = 34;
  const right = width - 8;
  const top = 8;
  const bottom = height - 20;
  const plotWidth = right - left;
  const plotHeight = bottom - top;
  const valid = values.filter(Number.isFinite);

  if (!valid.length) {
    context.fillStyle = '#71869c';
    context.font = '11px Segoe UI';
    context.fillText('Aguardando dados', left + 6, top + 25);
    return;
  }

  const maximum = unit === '%'
    ? Math.max(100, ...valid) * 1.04
    : Math.max(64, ...valid) * 1.12;

  context.setLineDash([2, 5]);
  context.lineWidth = 1;
  context.font = '9px Segoe UI';
  context.textAlign = 'right';

  for (let index = 0; index <= 3; index += 1) {
    const y = top + (plotHeight * index / 3);
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.strokeStyle = 'rgba(155, 190, 222, .12)';
    context.stroke();
    context.fillStyle = '#71869c';
    context.fillText(
      Math.round(maximum - (maximum * index / 3)) + (unit === '%' ? '%' : ''),
      left - 7,
      y + 3
    );
  }
  context.setLineDash([]);

  const points = values.map((value, index) => {
    if (!Number.isFinite(value)) return null;
    const x = left + (values.length <= 1 ? plotWidth : plotWidth * index / (values.length - 1));
    const y = bottom - (Math.max(0, value) / maximum) * plotHeight;
    return { x, y };
  }).filter(Boolean);

  if (points.length < 2) return;

  const trace = () => {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const current = points[index];
      const middle = (previous.x + current.x) / 2;
      context.quadraticCurveTo(previous.x, previous.y, middle, (previous.y + current.y) / 2);
      if (index === points.length - 1) {
        context.quadraticCurveTo(middle, (previous.y + current.y) / 2, current.x, current.y);
      }
    }
  };

  context.beginPath();
  context.moveTo(points[0].x, bottom);
  context.lineTo(points[0].x, points[0].y);
  trace();
  context.lineTo(points[points.length - 1].x, bottom);
  context.closePath();
  const gradient = context.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, fillColor);
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fill();

  trace();
  context.strokeStyle = lineColor;
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.stroke();

  const last = points[points.length - 1];
  context.beginPath();
  context.arc(last.x, last.y, 3, 0, Math.PI * 2);
  context.fillStyle = lineColor;
  context.fill();

  context.textAlign = 'left';
  context.fillStyle = '#71869c';
  context.font = '9px Segoe UI';
  context.fillText('3 min', left, height - 3);
  context.textAlign = 'right';
  context.fillText('agora', right, height - 3);
}

function updateCharts(memory, cpu) {
  if (Number.isFinite(memory)) ramHistory.push(memory);
  if (Number.isFinite(cpu)) cpuHistory.push(cpu);
  if (ramHistory.length > 60) ramHistory.shift();
  if (cpuHistory.length > 60) cpuHistory.shift();

  drawChart('ram-chart', ramHistory, '#78bce9', 'rgba(65, 144, 203, .24)', 'MB');
  drawChart('cpu-chart', cpuHistory, '#8cc9de', 'rgba(76, 163, 190, .18)', '%');

  if (ramHistory.length) {
    const average = ramHistory.reduce((total, value) => total + value, 0) / ramHistory.length;
    $('ram-chart-average').textContent = 'média ' + average.toFixed(0) + ' MB';
  }
  if (cpuHistory.length) {
    const average = cpuHistory.reduce((total, value) => total + value, 0) / cpuHistory.length;
    $('cpu-chart-average').textContent = 'média ' + average.toFixed(1) + '%';
  }
}

function renderDashboardConnections() {
  if (!dashboard) return;

  const running = dashboard.botRunning;
  const discordOnline = dashboard.discordConnected;
  const minecraftOnline = dashboard.pluginOnline;

  $('connection-discord-status').textContent = discordOnline ? 'Conectado' : (running ? 'Conectando' : 'Offline');
  $('connection-discord-detail').textContent = dashboard.discordUser || (running ? 'Aguardando resposta do Discord' : 'Bot parado');
  setIndicator('connection-discord-dot', discordOnline ? 'online' : (running ? 'warn' : ''));

  $('connection-minecraft-status').textContent = minecraftOnline ? 'Conectado' : (dashboard.bridgeRunning ? 'Bridge ativa' : 'Offline');
  $('connection-minecraft-detail').textContent = minecraftOnline
    ? 'DiscordKitBridge respondeu recentemente'
    : (dashboard.bridgeRunning ? 'Aguardando o plugin Bedrock' : 'Aguardando a Bridge');
  setIndicator('connection-minecraft-dot', minecraftOnline ? 'online' : (dashboard.bridgeRunning ? 'warn' : ''));

  const supabaseReady = Boolean(settings?.supabaseReady);
  $('connection-supabase-status').textContent = supabaseReady ? 'Configurado' : 'Não configurado';
  $('connection-supabase-detail').textContent = supabaseReady ? 'Credenciais encontradas no .env' : 'Verifique o arquivo .env';
  setIndicator('connection-supabase-dot', supabaseReady ? 'online' : '');
}

async function refreshDashboard() {
  if (refreshing) return;
  refreshing = true;
  try {
    dashboard = await call('get_dashboard');
    const running = dashboard.botRunning;

    $('bot-chip').textContent = running ? 'EM EXECUÇÃO' : 'PARADO';
    setDot('bot-dot', running ? 'online' : 'idle');
    setPill('home-status', running ? 'EM EXECUÇÃO' : 'PARADO', running ? 'success' : 'neutral');
    $('bot-description').textContent = running
      ? (dashboard.discordConnected ? 'Conectado ao Discord e executando neste computador.' : 'Processo ativo · aguardando conexão com o Discord.')
      : (dashboard.botFolderReady ? 'Pronto para iniciar nesta máquina.' : 'Selecione a pasta extraída do bot para começar.');

    $('topbar-state').textContent = running ? (dashboard.discordConnected ? 'Bot online' : 'Iniciando') : 'Bot parado';
    setDot('topbar-dot', running ? (dashboard.discordConnected ? 'online' : 'warn') : 'idle');
    $('last-update').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    $('bot-folder-path').textContent = dashboard.botFolder || 'Nenhuma pasta selecionada';
    $('settings-bot-path').textContent = dashboard.botFolder || 'Nenhuma pasta selecionada';
    $('bot-folder-state').textContent = dashboard.botFolderReady ? 'Vinculada' : 'Não vinculada';
    $('select-bot-folder').textContent = dashboard.botFolderReady ? 'Trocar pasta' : 'Selecionar pasta';
    $('settings-select-folder').textContent = dashboard.botFolderReady ? 'Trocar pasta' : 'Selecionar pasta';

    $('start-bot').disabled = running || !dashboard.botFolderReady;
    $('restart-bot').disabled = !running;
    $('stop-bot').disabled = !running;
    $('queue-count').textContent = String(dashboard.pendingJobs ?? 0);
    $('guild-count').textContent = String(dashboard.guildCount ?? 0);
    $('manager-version').textContent = dashboard.managerVersion || '—';
    $('bot-version-side').textContent = dashboard.botVersion || '—';

    $('ram-chart-value').textContent = dashboard.memoryMb == null ? '—' : dashboard.memoryMb.toFixed(0);
    $('cpu-chart-value').textContent = dashboard.cpuPercent == null ? '—' : dashboard.cpuPercent.toFixed(1);
    updateCharts(dashboard.memoryMb, dashboard.cpuPercent);
    renderDashboardConnections();

    const tunnelRunning = Boolean(dashboard.cloudflareRunning);
    setPill('cloudflare-state', tunnelRunning ? 'Ativo' : 'Desligado', tunnelRunning ? 'success' : 'neutral');
    $('start-tunnel').disabled = !running || tunnelRunning;
    $('stop-tunnel').disabled = !tunnelRunning;
    $('cloudflare-url').value = dashboard.cloudflareUrl || '';
    $('copy-tunnel-url').disabled = !dashboard.cloudflareUrl;
  } catch (_) {
    $('topbar-state').textContent = 'Sem resposta';
    setDot('topbar-dot', 'warn');
  } finally {
    refreshing = false;
  }
}

function isImportantLog(item) {
  return ['error', 'warning', 'success'].includes(item.level)
    || /iniciad|encerrad|conectad|desconectad|online|túnel|atualiza/i.test(item.message || '');
}

function filteredLogs() {
  if (logFilter === 'all') return logs;
  if (logFilter === 'error') return logs.filter(item => ['error', 'warning'].includes(item.level));
  return logs.filter(isImportantLog);
}

function renderRecentLogs() {
  const target = $('recent-logs');
  target.replaceChildren();
  const recent = logs.filter(isImportantLog).slice(-4).reverse();
  if (!recent.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum evento importante ainda.';
    target.appendChild(empty);
    return;
  }

  for (const item of recent) {
    const row = document.createElement('div');
    row.className = 'recent-item';
    const marker = document.createElement('i');
    marker.className = 'recent-marker ' + (item.level || 'info');
    const message = document.createElement('span');
    message.textContent = item.message || '';
    const time = document.createElement('time');
    time.textContent = timeLabel(item.timestamp);
    row.append(marker, message, time);
    target.appendChild(row);
  }
}

function renderLogs() {
  const visible = filteredLogs().slice(-300).reverse();
  $('logs-total').textContent = visible.length + (visible.length === 1 ? ' evento' : ' eventos');
  $('log-count').textContent = logs.length > 99 ? '99+' : String(logs.length);

  const target = $('logs-list');
  target.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum evento para este filtro.';
    target.appendChild(empty);
    return;
  }

  for (const item of visible) {
    const row = document.createElement('div');
    row.className = 'log-entry';

    const time = document.createElement('span');
    time.className = 'log-time';
    time.textContent = timeLabel(item.timestamp);

    const source = document.createElement('span');
    source.className = 'log-source';
    source.textContent = item.source === 'central' ? 'Central' : item.source === 'stderr' ? 'Bot · erro' : 'Bot';

    const message = document.createElement('span');
    message.className = 'log-message';
    message.textContent = item.message || '';

    const level = document.createElement('span');
    level.className = 'log-level ' + (item.level || 'info');
    level.textContent = item.level === 'error' ? 'Erro' : item.level === 'warning' ? 'Aviso' : item.level === 'success' ? 'OK' : 'Info';

    row.append(time, source, message, level);
    target.appendChild(row);
  }
}

async function loadLogs() {
  try {
    logs = await call('get_logs');
    renderLogs();
    renderRecentLogs();
  } catch (_) {}
}

async function clearLogs() {
  try {
    await call('clear_logs');
    logs = [];
    renderLogs();
    renderRecentLogs();
    toast('Atividade limpa.', 'success');
  } catch (_) {}
}

function setEnvStatus(dotId, textId, ready, detail) {
  setDot(dotId, ready ? 'online' : 'warn');
  $(textId).textContent = detail || (ready ? 'Encontrado no .env' : 'Ausente ou incompleto');
}

async function loadSettings() {
  try {
    settings = await call('get_bot_settings');
    $('env-file-state').textContent = settings.envFileExists ? 'Arquivo .env encontrado' : 'Arquivo .env não encontrado';
    $('env-file-path').textContent = settings.envPath || 'Vincule uma pasta válida do ASTHEN BOT';
    $('open-env-file').disabled = !settings.envFileExists;
    $('open-env-file').textContent = 'Abrir .env';

    setEnvStatus('env-discord-dot', 'env-discord-state', settings.discordReady, settings.discordReady
      ? 'Token e Application ID encontrados'
      : 'Token ou Application ID ausente');
    setEnvStatus('env-supabase-dot', 'env-supabase-state', settings.supabaseReady, settings.supabaseReady
      ? 'URL e chave detectadas'
      : 'URL ou chave ausente');
    setEnvStatus('env-bridge-dot', 'env-bridge-state', settings.bridgeReady, settings.bridgeReady
      ? 'Chave e porta detectadas'
      : 'Chave da Bridge ausente ou incompleta');

    renderDashboardConnections();
  } catch (_) {}
}

async function renderPlugins() {
  const target = $('plugins-list');
  target.replaceChildren();
  $('plugin-count').textContent = plugins.length + (plugins.length === 1 ? ' plugin' : ' plugins');
  if (!plugins.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Nenhum plugin local encontrado.';
    target.appendChild(empty);
    return;
  }

  for (const plugin of plugins) {
    const row = document.createElement('div');
    row.className = 'plugin-row';
    const symbol = document.createElement('div');
    symbol.className = 'plugin-symbol';
    symbol.textContent = 'P';

    const copy = document.createElement('div');
    copy.className = 'plugin-copy';
    const name = document.createElement('strong');
    name.textContent = plugin.name;
    const detail = document.createElement('small');
    detail.textContent = plugin.description || ('Versão ' + plugin.version);
    copy.append(name, detail);

    const toggle = document.createElement('button');
    toggle.className = 'plugin-toggle' + (plugin.enabled ? ' on' : '');
    toggle.disabled = !plugin.installed || plugin.invalid;
    toggle.title = plugin.enabled ? 'Desativar' : 'Ativar';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.addEventListener('click', async () => {
      toggle.disabled = true;
      try {
        await call('set_plugin_enabled', { pluginId: plugin.id, enabled: !plugin.enabled });
        plugin.enabled = !plugin.enabled;
        await renderPlugins();
        toast('Plugin atualizado. Reinicie o bot para aplicar.', 'success');
      } catch (_) {
        toggle.disabled = false;
      }
    });

    row.append(symbol, copy, toggle);
    target.appendChild(row);
  }
}

function updateNavIndicator(available) {
  $('update-nav-indicator').classList.toggle('hidden', !available);
}

function renderBotUpdate() {
  if (!currentBotUpdate) return;
  const linked = currentBotUpdate.currentVersion && currentBotUpdate.currentVersion !== '—';
  $('bot-update-current').textContent = linked ? currentBotUpdate.currentVersion : '—';
  $('bot-update-latest').textContent = currentBotUpdate.latestVersion || (linked ? currentBotUpdate.currentVersion : '—');
  $('install-bot-update').disabled = !currentBotUpdate.available || Boolean(dashboard?.botRunning);

  if (currentBotUpdate.available) {
    setPill('bot-update-state', 'Atualização disponível', 'info');
    $('bot-update-notes').textContent = currentBotUpdate.notes || 'Uma nova versão do bot está pronta para instalar.';
    updateNavIndicator(true);
  } else if (!linked) {
    setPill('bot-update-state', 'Pasta não vinculada', 'warning');
    $('bot-update-notes').textContent = 'Selecione a pasta do bot na Visão geral para verificar atualizações.';
  } else {
    setPill('bot-update-state', 'Em dia', 'success');
    $('bot-update-notes').textContent = 'O bot já está na versão mais recente publicada.';
  }
}

function renderAppUpdate() {
  if (!currentAppUpdate) return;
  $('app-update-current').textContent = currentAppUpdate.currentVersion || '—';
  $('app-update-latest').textContent = currentAppUpdate.latestVersion || currentAppUpdate.currentVersion || '—';
  $('install-update').disabled = !currentAppUpdate.available;

  if (currentAppUpdate.available) {
    setPill('app-update-state', 'Atualização disponível', 'info');
    $('app-update-notes').textContent = currentAppUpdate.notes || 'Uma nova versão da Central está pronta para instalar.';
    updateNavIndicator(true);
  } else {
    setPill('app-update-state', 'Em dia', 'success');
    $('app-update-notes').textContent = 'Você está usando a versão mais recente publicada da Central.';
  }
}

async function checkBotUpdates(silent = true) {
  try {
    currentBotUpdate = await call('check_bot_updates');
    renderBotUpdate();
    if (currentBotUpdate.available && lastBotNotice !== currentBotUpdate.latestVersion) {
      lastBotNotice = currentBotUpdate.latestVersion;
      if (!silent) toast('Nova versão do ASTHEN BOT disponível.', 'success');
      if (!silent) {
        call('notify_user', {
          title: 'Atualização do ASTHEN BOT',
          body: 'A versão ' + currentBotUpdate.latestVersion + ' está pronta para instalar.'
        }).catch(() => {});
      }
    }
  } catch (_) {
    if (!silent) toast('Não foi possível verificar o bot.', 'error');
  }
}

async function checkAppUpdates(silent = true) {
  try {
    currentAppUpdate = await call('check_updates');
    renderAppUpdate();
    if (currentAppUpdate.available && lastAppNotice !== currentAppUpdate.latestVersion) {
      lastAppNotice = currentAppUpdate.latestVersion;
      if (!silent) toast('Nova versão da Central disponível.', 'success');
      if (!silent) {
        call('notify_user', {
          title: 'Atualização da ASTHEN Central',
          body: 'A versão ' + currentAppUpdate.latestVersion + ' está pronta para instalar.'
        }).catch(() => {});
      }
    }
  } catch (_) {
    if (!silent) toast('Não foi possível verificar a Central.', 'error');
  }
}

async function checkAllUpdates(silent = true) {
  $('update-checked').textContent = 'Verificando versões...';
  await Promise.allSettled([checkBotUpdates(silent), checkAppUpdates(silent)]);
  $('update-checked').textContent = 'Última verificação às ' + new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit'
  });
  $('updates-summary').textContent = (currentBotUpdate?.available || currentAppUpdate?.available)
    ? 'Há atualização disponível'
    : 'Nenhuma atualização pendente';
}

async function installBotUpdate() {
  const button = $('install-bot-update');
  button.disabled = true;
  button.textContent = 'Baixando...';
  try {
    const version = await call('install_bot_update');
    toast('ASTHEN BOT atualizado para ' + version + '.', 'success');
    await Promise.all([refreshDashboard(), loadSettings(), checkBotUpdates(true)]);
  } catch (_) {
  } finally {
    button.textContent = 'Atualizar bot';
    renderBotUpdate();
  }
}

async function installAppUpdate() {
  if (!currentAppUpdate?.available) return;
  const button = $('install-update');
  button.disabled = true;
  button.textContent = 'Instalando...';
  try {
    await call('install_update', {
      assetUrl: currentAppUpdate.assetUrl,
      checksumUrl: currentAppUpdate.checksumUrl
    });
  } catch (_) {
    button.textContent = 'Atualizar Central';
    renderAppUpdate();
  }
}

async function selectBotFolder() {
  try {
    const path = await call('select_bot_folder');
    if (path) {
      toast('Pasta do bot vinculada.', 'success');
      await Promise.all([refreshDashboard(), loadSettings(), checkBotUpdates(true)]);
    }
  } catch (_) {}
}

async function openEnvFile() {
  try {
    await call('open_env_file');
    toast('Arquivo .env aberto no Bloco de Notas.', 'success');
  } catch (_) {}
}

async function startCloudflare() {
  const button = $('start-tunnel');
  button.disabled = true;
  button.textContent = 'Iniciando...';
  try {
    const url = await call('start_tunnel');
    $('cloudflare-url').value = url || '';
    await refreshDashboard();
    toast('Túnel Cloudflare iniciado.', 'success');
  } catch (_) {
  } finally {
    button.textContent = 'Iniciar túnel';
    button.disabled = Boolean(dashboard?.cloudflareRunning) || !dashboard?.botRunning;
  }
}

async function stopCloudflare() {
  try {
    await call('stop_tunnel');
    $('cloudflare-url').value = '';
    await refreshDashboard();
    toast('Túnel encerrado.', 'success');
  } catch (_) {}
}

async function copyTunnelUrl() {
  const value = $('cloudflare-url').value;
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    toast('Endereço copiado.', 'success');
  } catch (_) {
    $('cloudflare-url').select();
    toast('Selecione o endereço e copie manualmente.', 'error');
  }
}

function bindActions() {
  $('start-bot').addEventListener('click', async () => {
    $('start-bot').disabled = true;
    try {
      await call('start_bot');
      toast('Bot iniciado.', 'success');
      await refreshDashboard();
    } catch (_) {
      $('start-bot').disabled = false;
    }
  });

  $('stop-bot').addEventListener('click', async () => {
    try {
      await call('stop_bot');
      await refreshDashboard();
    } catch (_) {}
  });

  $('restart-bot').addEventListener('click', async () => {
    try {
      await call('restart_bot');
      toast('Bot reiniciado.', 'success');
      await refreshDashboard();
    } catch (_) {}
  });

  $('select-bot-folder').addEventListener('click', selectBotFolder);
  $('settings-select-folder').addEventListener('click', selectBotFolder);
  $('open-bot-folder').addEventListener('click', () => call('open_bot_folder'));
  $('open-data-folder').addEventListener('click', () => call('open_data_folder'));
  $('open-env-file').addEventListener('click', openEnvFile);
  $('reload-env').addEventListener('click', loadSettings);
  $('open-plugins-folder').addEventListener('click', () => call('open_plugins_folder'));

  $('check-updates').addEventListener('click', () => checkAllUpdates(false));
  $('install-bot-update').addEventListener('click', installBotUpdate);
  $('install-update').addEventListener('click', installAppUpdate);

  $('start-tunnel').addEventListener('click', startCloudflare);
  $('stop-tunnel').addEventListener('click', stopCloudflare);
  $('copy-tunnel-url').addEventListener('click', copyTunnelUrl);

  $('refresh-logs').addEventListener('click', loadLogs);
  $('clear-logs').addEventListener('click', clearLogs);
  $('minimize-window').addEventListener('click', () => call('minimize_window'));
  $('maximize-window').addEventListener('click', () => call('toggle_maximize'));
  $('hide-window').addEventListener('click', () => call('hide_window'));

  document.querySelectorAll('[data-filter]').forEach(button => {
    button.addEventListener('click', () => {
      logFilter = button.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(item => {
        item.classList.toggle('active', item === button);
      });
      renderLogs();
    });
  });
}

async function init() {
  bindActions();

  await listen('central-log', event => {
    logs.push(event.payload);
    if (logs.length > 900) logs.shift();
    renderRecentLogs();
    if ($('page-activity').classList.contains('active')) renderLogs();
  });

  await listen('cloudflare-url', event => {
    $('cloudflare-url').value = String(event.payload || '');
    $('copy-tunnel-url').disabled = !event.payload;
  });

  await Promise.all([loadSettings(), loadLogs()]);
  await Promise.all([loadPlugins(), refreshDashboard()]);
  await checkAllUpdates(true);

  window.setInterval(refreshDashboard, 3000);
  window.setInterval(() => checkAllUpdates(true), 5 * 60 * 1000);
  window.setInterval(() => {
    if ($('page-settings').classList.contains('active')) loadSettings();
  }, 10000);
  window.setInterval(() => {
    if ($('page-activity').classList.contains('active')) loadLogs();
  }, 12000);

  window.addEventListener('resize', () => {
    drawChart('ram-chart', ramHistory, '#78bce9', 'rgba(65, 144, 203, .24)', 'MB');
    drawChart('cpu-chart', cpuHistory, '#8cc9de', 'rgba(76, 163, 190, .18)', '%');
  });
}

init().catch(error => toast(String(error), 'error'));
