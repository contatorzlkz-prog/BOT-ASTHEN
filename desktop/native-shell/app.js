(() => {
  "use strict";
  const tauri = window.__TAURI__;
  const invoke = tauri?.core?.invoke;
  const listen = tauri?.event?.listen;
  const $ = (id) => document.getElementById(id);
  const state = { dashboard: null, settings: null, server: null, activity: [], consoleKey: "", toastTimer: 0, busy: false, cpuSamples: [], memorySamples: [] };

  async function call(command, args = {}) {
    if (!invoke) throw new Error("A interface precisa ser iniciada pelo aplicativo CENTRAL ASTHEN.");
    return invoke(command, args);
  }
  function toast(message) {
    const box = $("toast");
    $("toast-message").textContent = String(message || "Operação concluída.");
    box.classList.add("visible");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => box.classList.remove("visible"), 3600);
  }
  async function action(command, args = {}, success) {
    try {
      const result = await call(command, args);
      if (success) toast(success);
      return result;
    } catch (error) {
      toast(error?.message || String(error));
      return null;
    }
  }
  function setBusy(value, label = "Processando") {
    state.busy = Boolean(value);
    $("busy-label").textContent = label;
    $("busy-overlay").classList.toggle("visible", state.busy);
  }
  function setProgress(data) {
    const dock = $("progress-dock");
    dock.classList.toggle("visible", Boolean(data.visible));
    $("progress-message").textContent = data.message || "Preparando";
    const percent = Math.max(0, Math.min(100, Number(data.percent) || 0));
    $("progress-percent").textContent = percent + "%";
    $("progress-fill").style.width = percent + "%";
  }
  function setService(prefix, online, detail, stateText) {
    const pill = $(prefix + "-pill");
    pill.textContent = stateText || (online ? "Online" : "Offline");
    pill.classList.toggle("online", Boolean(online));
    pill.classList.toggle("warning", !online && Boolean(detail));
    $(prefix + "-detail").textContent = detail || "—";
    $(prefix + "-state").textContent = stateText || (online ? "Conectado" : "Desconectado");
  }
  function setDetailDot(id, online) {
    $(id).classList.toggle("online", Boolean(online));
  }
  function ticketStatus(ticket) {
    if (ticket.type !== "shop") return "Aberto";
    if (ticket.order_status === "pending") return "Pendente";
    if (ticket.order_status === "approved") return "Aprovado";
    if (ticket.order_status === "rejected") return "Recusado";
    return ticket.order_status || "Pedido";
  }
  function ticketAge(value) {
    const date = new Date(value || "");
    if (Number.isNaN(date.getTime())) return "—";
    const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return "Agora";
    if (minutes < 60) return minutes + " min";
    if (minutes < 1440) return Math.floor(minutes / 60) + " h";
    return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  }
  function createTicketButton(label, className, disabled, handler) {
    const button = document.createElement("button");
    button.className = "button " + className;
    button.type = "button";
    button.textContent = label;
    button.disabled = Boolean(disabled);
    button.addEventListener("click", handler);
    return button;
  }
  async function runTicketAction(ticket, actionName) {
    if (!ticket.actions_available) {
      toast("Inicie o ASTHEN BOT nesta Central para liberar as ações.");
      return;
    }
    const prompts = {
      "order.approve": "Aprovar o pagamento de " + (ticket.minecraft_nick || "este jogador") + " pelo produto " + (ticket.kit_name || "selecionado") + "? A entrega seguirá o fluxo normal do bot.",
      "order.reject": "Recusar este pedido? O bot vai arquivar o ticket pelo fluxo normal.",
      "ticket.close": "Fechar e arquivar este ticket? A transcrição seguirá para o canal de logs."
    };
    if (!window.confirm(prompts[actionName] || "Executar esta ação?")) return;
    setBusy(true, "Aguardando resposta do ASTHEN BOT");
    const result = await action("manager_action", { action: actionName, channelId: ticket.channel_id });
    setBusy(false);
    if (result) {
      toast(result);
      await refreshDashboard();
    }
  }
  function buildTicketRow(ticket) {
    const row = document.createElement("article");
    row.className = "ticket-row";
    const main = document.createElement("div");
    main.className = "ticket-main";
    const title = document.createElement("strong");
    title.textContent = ticket.type === "shop" ? (ticket.kit_name || "Pedido") : "Suporte";
    const subtitle = document.createElement("small");
    subtitle.textContent = ticket.type === "shop"
      ? [ticket.minecraft_nick, ticket.delivery_status].filter(Boolean).join(" · ") || ("Ticket #" + String(ticket.channel_id || "").slice(-5))
      : "Ticket #" + String(ticket.channel_id || "").slice(-5);
    main.append(title, subtitle);

    const status = document.createElement("span");
    const orderState = String(ticket.order_status || "").toLowerCase();
    status.className = "ticket-status" + (orderState === "pending" ? " pending" : orderState === "approved" ? " approved" : orderState === "rejected" ? " rejected" : "");
    status.textContent = ticketStatus(ticket);

    const price = document.createElement("div");
    price.className = "ticket-meta";
    const priceLabel = document.createElement("span");
    priceLabel.textContent = "VALOR";
    const priceValue = document.createElement("strong");
    priceValue.textContent = ticket.price || "—";
    price.append(priceLabel, priceValue);

    const age = document.createElement("div");
    age.className = "ticket-meta";
    const ageLabel = document.createElement("span");
    ageLabel.textContent = "ABERTO";
    const ageValue = document.createElement("strong");
    ageValue.textContent = ticketAge(ticket.created_at);
    age.append(ageLabel, ageValue);

    const actions = document.createElement("div");
    actions.className = "ticket-actions";
    actions.append(createTicketButton("Abrir", "button-quiet", false, () =>
      action("open_discord_channel", { guildId: ticket.guild_id, channelId: ticket.channel_id })
    ));
    const canManage = Boolean(ticket.actions_available);
    const isPending = ticket.type === "shop" && orderState === "pending";
    if (isPending) {
      actions.append(createTicketButton("Aprovar", "button-primary", !canManage, () => runTicketAction(ticket, "order.approve")));
      actions.append(createTicketButton("Recusar", "button-danger", !canManage, () => runTicketAction(ticket, "order.reject")));
    }
    if (ticket.can_close) {
      actions.append(createTicketButton("Fechar", "button-secondary", !canManage, () => runTicketAction(ticket, "ticket.close")));
    }
    row.append(main, status, price, age, actions);
    return row;
  }
  function renderTicketLists(data) {
    const tickets = Array.isArray(data.recent_tickets) ? data.recent_tickets : [];
    const orders = tickets.filter(ticket => ticket.type === "shop");
    const render = (targetId, rows, emptyText) => {
      const target = $(targetId);
      target.replaceChildren();
      if (!rows.length) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = emptyText;
        target.append(empty);
        return;
      }
      rows.forEach(ticket => target.append(buildTicketRow(ticket)));
    };
    render("orders-list", orders, "Nenhum pedido em andamento.");
    render("tickets-list", tickets, "Nenhum ticket aberto.");
    $("order-pending-count").textContent = String(data.orders_pending || 0);
    $("orders-open-count").textContent = String(data.shop_open || 0);
    $("tickets-open-value").textContent = String(data.tickets_open || 0);
    $("tickets-support-value").textContent = String(data.support_open || 0);
    $("tickets-shop-value").textContent = String(data.shop_open || 0);
    $("tickets-today-value").textContent = String(data.tickets_today || 0);
    const actionsAvailable = Boolean(data.local_control && data.discord_online);
    $("orders-actions-hint").hidden = actionsAvailable;
    $("tickets-actions-hint").hidden = actionsAvailable;
  }
  function addPerformanceSample(value, samples) {
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) return;
    samples.push(number);
    if (samples.length > 60) samples.shift();
  }
  function drawPerformanceChart(id, samples, maxValue) {
    const svg = $(id);
    svg.replaceChildren();
    const ns = "http://www.w3.org/2000/svg";
    const width = 500, height = 160, left = 12, right = 488, top = 12, bottom = 144;
    for (let i = 0; i < 4; i++) {
      const y = top + i * ((bottom - top) / 3);
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", String(left));
      line.setAttribute("x2", String(right));
      line.setAttribute("y1", String(y));
      line.setAttribute("y2", String(y));
      line.setAttribute("class", "chart-grid");
      svg.append(line);
    }
    if (!samples.length) return;
    const points = samples.map((value, index) => {
      const x = samples.length === 1 ? width / 2 : left + index * ((right - left) / (samples.length - 1));
      const y = bottom - Math.min(1, value / Math.max(1, maxValue)) * (bottom - top);
      return [x, y];
    });
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("class", "chart-line");
    line.setAttribute("points", points.map(point => point.join(",")).join(" "));
    const area = document.createElementNS(ns, "polygon");
    area.setAttribute("class", "chart-area");
    area.setAttribute("points", String(left) + "," + String(bottom) + " " + points.map(point => point.join(",")).join(" ") + " " + String(right) + "," + String(bottom));
    svg.append(area, line);
  }
  function updatePerformance(data) {
    addPerformanceSample(data.cpu_value, state.cpuSamples);
    addPerformanceSample(data.memory_value, state.memorySamples);
    $("cpu-large-value").textContent = data.cpu_value && data.cpu_value !== "—" ? data.cpu_value + "%" : "—";
    $("memory-large-value").textContent = data.memory_value && data.memory_value !== "—" ? data.memory_value + " MB" : "—";
    $("performance-guilds").textContent = data.server_value || "—";
    $("performance-pending").textContent = data.pending_value || "—";
    $("performance-saleable").textContent = data.saleable_value || "—";
    drawPerformanceChart("cpu-chart", state.cpuSamples, 100);
    const memoryMax = Math.max(512, ...state.memorySamples) * 1.15;
    drawPerformanceChart("memory-chart", state.memorySamples, memoryMax);
  }
  function applyDashboard(data) {
    if (!data) return;
    state.dashboard = data;
    const botOnline = Boolean(data.bot_running);
    $("global-state").textContent = botOnline ? (data.discord_online ? "Serviços operacionais" : "Bot em execução") : "Central pronta";
    $("sidebar-status-text").textContent = botOnline ? "Bot em execução" : "Central pronta";
    $("sidebar-led").classList.toggle("online", botOnline);
    $("hero-bot-state").textContent = botOnline ? "EM EXECUÇÃO" : "OFFLINE";
    $("hero-bot-state").classList.toggle("online-text", botOnline);
    $("bot-status-title").textContent = data.bot_state || (botOnline ? "Em execução" : "Desligado");
    $("bot-status-description").textContent = data.bot_description || "O processo do bot não está em execução.";
    $("bot-version").textContent = "versão " + (data.bot_version || "—");
    $("runtime-line").textContent = data.runtime_line || "Runtime local não detectado.";
    $("bot-folder-path").textContent = data.folder_path || "Pasta do bot não vinculada.";
    $("settings-folder-path").textContent = data.folder_path || "Pasta do bot não vinculada.";
    $("cpu-value").textContent = data.cpu_value && data.cpu_value !== "—" ? data.cpu_value + "%" : "—";
    $("memory-value").textContent = data.memory_value && data.memory_value !== "—" ? data.memory_value + " MB" : "—";
    $("pending-value").textContent = data.pending_value || "0";
    $("guild-value").textContent = data.server_value || "0";
    renderTicketLists(data);
    updatePerformance(data);
    setService("discord", data.discord_online, data.discord_detail, data.discord_state);
    setService("bridge", data.bridge_online, data.minecraft_detail, data.minecraft_state);
    setService("supabase", data.supabase_online, data.supabase_detail, data.supabase_state);
    $("bot-discord-detail").textContent = data.discord_state || "—";
    $("bot-minecraft-detail").textContent = data.minecraft_state || "—";
    $("bot-supabase-detail").textContent = data.supabase_state || "—";
    setDetailDot("bot-discord-dot", data.discord_online);
    setDetailDot("bot-minecraft-dot", data.minecraft_online);
    setDetailDot("bot-supabase-dot", data.supabase_online);
    $("bot-start").disabled = botOnline;
    $("bot-stop").disabled = !data.local_control;
    $("bot-restart").disabled = !data.local_control;
    $("quick-start-bot").disabled = botOnline;
    $("quick-start-bot").classList.toggle("is-disabled", botOnline);
  }
  function applySettings(data) {
    if (!data) return;
    state.settings = data;
    $("env-file-state").textContent = data.env_file_state || "—";
    $("env-path").textContent = data.env_path || "—";
    $("env-discord-state").textContent = data.env_discord_state || "—";
    $("env-supabase-state").textContent = data.env_supabase_state || "—";
    $("env-bridge-state").textContent = data.env_bridge_state || "—";
    $("autostart-toggle").checked = Boolean(data.autostart_enabled);
    $("settings-folder-path").textContent = data.folder_path || $("settings-folder-path").textContent;
  }
  function applyServer(data, syncFields = false) {
    if (!data) return;
    state.server = data;
    const online = Boolean(data.running);
    $("hero-server-state").textContent = online ? "ONLINE" : "OFFLINE";
    $("hero-server-state").classList.toggle("online-text", online);
    $("paper-pill").textContent = online ? "Online" : "Offline";
    $("paper-pill").classList.toggle("online", online);
    $("paper-detail").textContent = online ? "Processo Paper ativo" : "Servidor Minecraft";
    $("paper-state").textContent = online ? "Em execução" : "Parado";
    $("server-state-chip").classList.toggle("online", online);
    $("server-state-chip").querySelector("span").textContent = data.state || (online ? "Online" : "Offline");
    $("server-start").disabled = online;
    $("server-stop").disabled = !online;
    $("save-server-config").disabled = online;
    $("server-dir").disabled = online;
    $("server-jar").disabled = online;
    $("server-java").disabled = online;
    $("server-xms").disabled = online;
    $("server-xmx").disabled = online;
    $("server-title").textContent = data.config?.jar || "Minecraft Server";
    $("server-path-summary").textContent = data.config?.dir || "Pasta não configurada";
    $("players-count").textContent = data.players || "—";
    $("players-names").textContent = data.player_names || "Nenhum jogador online";
    $("server-uptime").textContent = data.uptime || "Offline";
    if (syncFields || !["server-dir","server-jar","server-java","server-xms","server-xmx"].includes(document.activeElement?.id)) {
      $("server-dir").value = data.config?.dir || "";
      $("server-jar").value = data.config?.jar || "paper.jar";
      $("server-java").value = data.config?.java || "java";
      $("server-xms").value = data.config?.xms || "2G";
      $("server-xmx").value = data.config?.xmx || "4G";
    }
    renderConsole(data.logs || []);
  }
  function renderConsole(lines) {
    const chronological = [...lines].reverse();
    const key = chronological.join("\n");
    if (key === state.consoleKey) return;
    const screen = $("server-console");
    const nearBottom = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 30;
    state.consoleKey = key;
    screen.replaceChildren();
    if (!chronological.length) {
      const welcome = document.createElement("div");
      welcome.className = "console-welcome";
      welcome.textContent = "ASTHEN // Aguardando inicialização do servidor.";
      screen.append(welcome);
    } else {
      for (const line of chronological) {
        const row = document.createElement("div");
        row.className = "console-line" + (line.toLowerCase().includes("[erro]") ? " error" : "");
        row.textContent = line;
        screen.append(row);
      }
    }
    $("console-line-count").textContent = chronological.length + (chronological.length === 1 ? " linha" : " linhas");
    if (nearBottom) screen.scrollTop = screen.scrollHeight;
  }
  function renderActivity(lines) {
    state.activity = Array.isArray(lines) ? lines : [];
    $("activity-count").textContent = state.activity.length + " EVENTOS";
    const list = $("activity-list");
    list.replaceChildren();
    if (!state.activity.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Nenhuma atividade registrada.";
      list.append(empty);
      return;
    }
    for (const line of state.activity) {
      const text = String(line);
      const match = text.match(/^(\d{2}:\d{2}:\d{2})\s+\[?([A-Z]+)?\]?\s*(.*)$/);
      const row = document.createElement("div");
      row.className = "activity-row";
      const time = document.createElement("span"); time.className = "activity-time"; time.textContent = match?.[1] || "";
      const level = document.createElement("span"); level.className = "activity-level"; level.textContent = match?.[2] || "EVENTO";
      const source = document.createElement("span"); source.className = "activity-source"; source.textContent = "CENTRAL";
      const message = document.createElement("span"); message.className = "activity-message"; message.textContent = match?.[3] || text;
      row.append(time, level, source, message); list.append(row);
    }
  }
  function applyUpdate(data, type) {
    const update = data?.Ok || data;
    const error = data?.Err;
    if (error) {
      $(type + "-update-notes").textContent = "Não foi possível consultar: " + error;
      return;
    }
    if (!update || typeof update !== "object") return;
    if (type === "central") {
      $("central-current").textContent = "v" + (update.current || "—");
      $("central-latest").textContent = "v" + (update.latest || "—");
      $("central-update-notes").textContent = update.notes || "Verificação concluída.";
      $("install-central-update").disabled = !update.available;
    } else {
      $("bot-current").textContent = "v" + (update.current || "—");
      $("bot-latest").textContent = "v" + (update.latest || "—");
      $("bot-update-notes").textContent = update.notes || "Verificação concluída.";
      $("install-bot-update").disabled = !update.available;
    }
  }
  function handleEvent(payload) {
    if (!payload) return;
    const data = payload.data;
    switch (payload.event) {
      case "dashboard": applyDashboard(data); break;
      case "settings": applySettings(data); break;
      case "log": {
        const current = state.activity || [];
        renderActivity([data?.line, ...current].filter(Boolean).slice(0, 250));
        break;
      }
      case "toast": toast(data?.message); break;
      case "busy": setBusy(data?.value); break;
      case "progress": setProgress(data); break;
      case "bot-update": applyUpdate(data, "bot"); break;
      case "app-update": applyUpdate(data, "central"); break;
      case "update-check-finished": $("update-status").textContent = "Verificado às " + (data?.label || "agora"); break;
    }
  }
  function showPage(name) {
    document.querySelectorAll(".nav-item").forEach(button => button.classList.toggle("active", button.dataset.page === name));
    document.querySelectorAll(".page").forEach(page => page.classList.toggle("active", page.id === "page-" + name));
    const content = document.querySelector(".content-area");
    content.scrollTop = 0;
    if (name === "orders" || name === "tickets" || name === "performance") refreshDashboard();
    if (name === "activity") refreshActivity();
    if (name === "server") refreshServer();
    if (name === "settings") refreshSettings();
  }
  async function refreshDashboard() {
    const data = await action("dashboard");
    if (data) applyDashboard(data);
  }
  async function refreshSettings() {
    const data = await action("settings");
    if (data) applySettings(data);
  }
  async function refreshActivity() {
    const data = await action("activity");
    if (data) renderActivity(data);
  }
  async function refreshServer() {
    const data = await action("server_snapshot");
    if (data) applyServer(data);
  }
  function serverConfigFromForm() {
    return {
      dir: $("server-dir").value.trim(),
      jar: $("server-jar").value.trim(),
      java: $("server-java").value.trim(),
      xms: $("server-xms").value.trim(),
      xmx: $("server-xmx").value.trim()
    };
  }
  function bindClick(id, handler) {
    const element = $(id);
    if (element) element.addEventListener("click", handler);
  }

  document.querySelectorAll(".nav-item").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));
  document.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", async () => {
    const actionName = button.dataset.action;
    const command = actionName === "minimize" ? "minimize_window" : actionName === "maximize" ? "toggle_maximize" : "close_window";
    await action(command);
  }));

  bindClick("refresh-overview", refreshDashboard);
  bindClick("refresh-orders", refreshDashboard);
  bindClick("refresh-tickets", refreshDashboard);
  bindClick("quick-start-server", async () => { await action("start_server"); await refreshServer(); });
  bindClick("quick-start-bot", () => action("start_bot"));
  bindClick("quick-open-folder", () => action("open_bot_folder"));
  bindClick("server-start", async () => { setBusy(true, "Iniciando servidor Minecraft"); const result = await action("start_server"); setBusy(false); if (result) applyServer(result); });
  bindClick("server-stop", async () => { setBusy(true, "Salvando mundo e encerrando"); const result = await action("stop_server"); setBusy(false); if (result) applyServer(result); });
  bindClick("choose-server-folder", async () => {
    const folder = await action("choose_server_folder");
    if (folder) $("server-dir").value = folder;
  });
  $("server-config-form").addEventListener("submit", async event => {
    event.preventDefault();
    const result = await action("save_server_config", { config: serverConfigFromForm() }, "Configuração salva.");
    if (result) applyServer(result);
  });
  $("server-command-form").addEventListener("submit", async event => {
    event.preventDefault();
    const command = $("server-command-input").value.trim();
    if (!command) return;
    const result = await action("server_command", { command });
    if (result) {
      $("server-command-input").value = "";
      applyServer(result);
    }
  });
  bindClick("refresh-players", async () => { const result = await action("refresh_players"); if (result) applyServer(result); });
  bindClick("clear-console", () => { state.consoleKey = ""; renderConsole([]); });
  bindClick("bot-start", () => action("start_bot"));
  bindClick("bot-restart", () => action("restart_bot"));
  bindClick("bot-stop", () => action("stop_bot"));
  bindClick("bot-open-folder", () => action("open_bot_folder"));
  bindClick("bot-choose-folder", () => action("choose_bot_folder"));
  bindClick("refresh-activity", refreshActivity);
  bindClick("settings-choose-folder", () => action("choose_bot_folder"));
  bindClick("settings-open-folder", () => action("open_bot_folder"));
  bindClick("open-env", () => action("open_env"));
  bindClick("settings-data-folder", () => action("open_data_folder"));
  bindClick("settings-plugins-folder", () => action("open_plugins_folder"));
  $("autostart-toggle").addEventListener("change", async event => {
    const result = await action("set_autostart", { enabled: event.target.checked });
    if (result === null) event.target.checked = !event.target.checked;
    else toast(result ? "Inicialização com o Windows ativada." : "Inicialização com o Windows desativada.");
  });
  bindClick("check-updates", () => action("check_updates", {}, "Verificação iniciada."));
  bindClick("install-bot-update", () => action("install_bot_update"));
  bindClick("install-central-update", () => action("install_central_update"));

  async function init() {
    if (listen) await listen("central-event", event => handleEvent(event.payload));
    await Promise.all([refreshDashboard(), refreshSettings(), refreshActivity(), refreshServer()]);
    $("app-version").textContent = "v2.25.47";
    $("central-current").textContent = "v2.25.47";
    await action("check_updates");
    window.setInterval(refreshDashboard, 3500);
    window.setInterval(refreshServer, 2200);
  }
  init().catch(error => toast(error?.message || String(error)));
})();
