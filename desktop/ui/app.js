'use strict';

const invoke = window.__TAURI__.core.invoke;
const listen = window.__TAURI__.event.listen;
const $ = id => document.getElementById(id);

let dashboard = null;
let settings = null;
let plugins = [];
let logs = [];
let logFilter = 'important';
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
      ? (dashboard.discordConnected ? 'Bot operacional e conectado ao Discord.' : 'Bot em execução · aguardando o Discord.')
      : (dashboard.botFolderReady ? 'Pronto para iniciar.' : 'Selecione a pasta do bot.');

    $('topbar-state').textContent = running ? (dashboard.discordConnected ? 'Bot online' : 'Iniciando') : 'Bot parado';
    setDot('topbar-dot', running ? (dashboard.discordConnected ? 'online' : 'warn') : 'idle');
    $('last-update').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    $('bot-folder-path').textContent = dashboard.botFolder || 'Nenhuma pasta selecionada';
    $('settings-bot-path').textContent = dashboard.botFolder || 'Nenhuma pasta selecionada';
    $('bot-folder-state').textContent = dashboard.botFolderReady ? 'Vinculada' : 'Não vinculada';
    $('select-bot-folder').textContent = dashboard.botFolderReady ? 'Trocar pasta' : 'Selecionar pasta';
    $('settings-select-folder').textContent = dashboard.botFolderReady ? 'Trocar pasta' : 'Selecionar pasta';

    $('start-bot').disabled = running || !dashboard.botFolderReady;
    const localRunning = Boolean(dashboard.localBotRunning);
    $('restart-bot').disabled = !localRunning;
    $('stop-bot').disabled = !localRunning;
    $('queue-count').textContent = String(dashboard.pendingJobs ?? 0);
    $('guild-count').textContent = String(dashboard.guildCount ?? 0);
    $('manager-version').textContent = dashboard.managerVersion || '—';
    $('bot-version-side').textContent = dashboard.botVersion || '—';

    renderDashboardConnections();

    const tunnelRunning = Boolean(dashboard.cloudflareRunning);
    setPill('cloudflare-state', tunnelRunning ? 'Ativo' : 'Desligado', tunnelRunning ? 'success' : 'neutral');
    $('start-tunnel').disabled = !dashboard.localBotRunning || tunnelRunning;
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
    const [settingsView, autostartEnabled] = await Promise.all([
      call('get_bot_settings'),
      call('get_autostart_enabled')
    ]);
    settings = settingsView;
    $('autostart-toggle').checked = Boolean(autostartEnabled);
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

function renderBotUpdateProgress(progress) {
  const root = $('bot-update-progress');
  const percent = Math.max(0, Math.min(100, Number(progress?.percent) || 0));
  root.classList.remove('hidden');
  $('bot-update-progress-label').textContent = progress?.message || 'Preparando atualização...';
  $('bot-update-progress-value').textContent = Math.round(percent) + '%';
  $('bot-update-progress-bar').style.width = percent + '%';
}

async function installBotUpdate() {
  const button = $('install-bot-update');
  button.disabled = true;
  button.textContent = 'Atualizando...';
  renderBotUpdateProgress({ message: 'Iniciando atualização...', percent: 0 });
  try {
    const version = await call('install_bot_update');
    renderBotUpdateProgress({ message: 'Concluído · versão ' + version, percent: 100 });
    toast('ASTHEN BOT atualizado para ' + version + '.', 'success');
    await Promise.all([refreshDashboard(), loadSettings(), checkBotUpdates(true)]);
  } catch (_) {
    $('bot-update-progress-label').textContent = 'Não foi possível concluir a atualização.';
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

  $('autostart-toggle').addEventListener('change', async event => {
    const enabled = event.currentTarget.checked;
    event.currentTarget.disabled = true;
    try {
      await call('set_autostart_enabled', { enabled });
      toast(enabled ? 'Inicialização automática ativada.' : 'Inicialização automática desativada.', 'success');
    } catch (_) {
      event.currentTarget.checked = !enabled;
    } finally {
      event.currentTarget.disabled = false;
    }
  });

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

  await listen('bot-update-progress', event => {
    renderBotUpdateProgress(event.payload || {});
  });

  await Promise.all([loadSettings(), loadLogs()]);
  await Promise.all([loadPlugins(), refreshDashboard()]);
  await checkAllUpdates(true);

  window.setInterval(refreshDashboard, 8000);
  window.setInterval(() => checkAllUpdates(true), 5 * 60 * 1000);
  window.setInterval(() => {
    if ($('page-settings').classList.contains('active')) loadSettings();
  }, 10000);
  window.setInterval(() => {
    if ($('page-activity').classList.contains('active')) loadLogs();
  }, 12000);

}

init().catch(error => toast(String(error), 'error'));
