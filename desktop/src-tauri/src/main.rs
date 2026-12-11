#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, VecDeque},
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Cursor, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    time::Instant,
    sync::{atomic::{AtomicU64, Ordering}, Arc, Mutex},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_notification::NotificationExt;
use zip::ZipArchive;

const REPOSITORY: &str = "contatorzlkz-prog/BOT-ASTHEN";
const LOG_LIMIT: usize = 900;

#[derive(Clone)]
struct RuntimePaths {
    home: PathBuf,
    bot: PathBuf,
    data: PathBuf,
    backups: PathBuf,
    logs: PathBuf,
    log_file: PathBuf,
    bot_path_file: PathBuf,
    bot_link_dir: PathBuf,
}

struct CentralInner {
    paths: Mutex<Option<RuntimePaths>>,
    child: Mutex<Option<Child>>,
    control: Mutex<Option<ChildStdin>>,
    tunnel: Mutex<Option<Child>>,
    tunnel_url: Mutex<Option<String>>,
    logs: Mutex<VecDeque<LogEntry>>,
    sequence: AtomicU64,
}

struct CentralState {
    inner: Arc<CentralInner>,
}

impl Default for CentralState {
    fn default() -> Self {
        Self {
            inner: Arc::new(CentralInner {
                paths: Mutex::new(None),
                child: Mutex::new(None),
                control: Mutex::new(None),
                tunnel: Mutex::new(None),
                tunnel_url: Mutex::new(None),
                logs: Mutex::new(VecDeque::new()),
                sequence: AtomicU64::new(1),
            }),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct LogEntry {
    id: u64,
    timestamp: u64,
    level: String,
    source: String,
    message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Dashboard {
    bot_running: bool,
    local_bot_running: bool,
    shared_presence: bool,
    discord_connected: bool,
    discord_user: Option<String>,
    guild_count: u64,
    bridge_running: bool,
    plugin_online: bool,
    pending_jobs: u64,
    kit_count: u64,
    last_plugin_contact: Option<String>,
    last_status_update: Option<String>,
    bot_version: String,
    manager_version: String,
    bot_folder: String,
    bot_folder_ready: bool,
    cloudflare_running: bool,
    cloudflare_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    env_file_exists: bool,
    env_path: String,
    discord_ready: bool,
    supabase_ready: bool,
    bridge_ready: bool,
    token_configured: bool,
    client_id: String,
    guild_id: String,
    supabase_url: String,
    supabase_key_configured: bool,
    bridge_secret_configured: bool,
    dkb_host: String,
    dkb_port: String,
    bot_folder: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SettingsInput {
    discord_token: String,
    client_id: String,
    guild_id: String,
    supabase_url: String,
    supabase_key: String,
    bridge_secret: String,
    dkb_host: String,
    dkb_port: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PluginInfo {
    id: String,
    name: String,
    version: String,
    description: String,
    enabled: bool,
    installed: bool,
    invalid: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    available: bool,
    current_version: String,
    latest_version: Option<String>,
    title: Option<String>,
    notes: Option<String>,
    asset_url: Option<String>,
    checksum_url: Option<String>,
    release_url: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BotUpdateInfo {
    available: bool,
    current_version: String,
    latest_version: Option<String>,
    title: Option<String>,
    notes: Option<String>,
    asset_url: Option<String>,
    expected_sha256: Option<String>,
    release_url: Option<String>,
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
}

#[derive(Deserialize)]
struct PluginManifest {
    id: Option<String>,
    name: Option<String>,
    version: Option<String>,
    description: Option<String>,
    main: Option<String>,
    enabled: Option<bool>,
}

fn now_epoch() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
}

fn get_paths(inner: &CentralInner) -> Result<RuntimePaths, String> {
    inner.paths.lock().map_err(|e| e.to_string())?.clone()
        .ok_or_else(|| "A central ainda está inicializando.".to_string())
}

fn is_bot_folder(path: &Path) -> bool {
    path.is_dir() && path.join("src").join("index.js").is_file() && path.join("package.json").is_file()
}

fn save_bot_folder_link(link_file: &Path, folder: &Path) -> Result<(), String> {
    let parent = link_file.parent().ok_or_else(|| "Pasta de configuração local inválida.".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = link_file.with_extension("tmp");
    fs::write(&temporary, folder.to_string_lossy().as_bytes()).map_err(|error| error.to_string())?;
    if link_file.exists() { fs::remove_file(link_file).map_err(|error| error.to_string())?; }
    fs::rename(temporary, link_file).map_err(|error| error.to_string())
}

fn is_process_running(child: &mut Child) -> Result<bool, String> {
    match child.try_wait() {
        Ok(None) => Ok(true),
        Ok(Some(_)) => Ok(false),
        Err(error) => Err(error.to_string()),
    }
}

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
}

fn push_log(app: &AppHandle, inner: &Arc<CentralInner>, source: &str, line: &str) {
    let message = line.trim();
    if message.is_empty() { return; }

    let lower = message.to_lowercase();
    let level = if source == "stderr" || lower.contains(" erro") || lower.contains("falha")
        || lower.contains("error") || lower.contains("crítico") {
        "error"
    } else if lower.contains("warn") || lower.contains("atenção") || lower.contains("pendente") {
        "warning"
    } else if lower.contains("online") || lower.contains("iniciado") || lower.contains("encerrado") {
        "success"
    } else {
        "info"
    };

    // Por padrão, a central guarda eventos importantes. O fluxo completo é opt-in.
    if level == "info" && source != "central"
        && std::env::var("ASTHEN_VERBOSE_LOGS").ok().as_deref() != Some("1") {
        return;
    }

    let entry = LogEntry {
        id: inner.sequence.fetch_add(1, Ordering::Relaxed),
        timestamp: now_epoch(),
        level: level.to_string(),
        source: source.to_string(),
        message: message.chars().take(1400).collect(),
    };

    if let Ok(mut buffer) = inner.logs.lock() {
        buffer.push_back(entry.clone());
        while buffer.len() > LOG_LIMIT { buffer.pop_front(); }
    }

    if let Ok(paths) = get_paths(inner) {
        const MAX_LOG_BYTES: u64 = 4 * 1024 * 1024;
        let rotate_to = paths.logs.join("central.previous.log");
        if fs::metadata(&paths.log_file).map(|metadata| metadata.len() >= MAX_LOG_BYTES).unwrap_or(false) {
            let _ = fs::remove_file(&rotate_to);
            let _ = fs::rename(&paths.log_file, &rotate_to);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&paths.log_file) {
            let _ = writeln!(file, "[{}] [{}] {}", entry.level.to_uppercase(), entry.source, entry.message);
        }
    }
    let _ = app.emit("central-log", entry.clone());

    if level == "error" && (lower.contains("login") || lower.contains("token")
        || lower.contains("fatal") || lower.contains("inicializa")) {
        notify(app, "ASTHEN precisa de atenção", &entry.message);
    }
}

fn read_pipe<R: std::io::Read + Send + 'static>(
    reader: R,
    app: AppHandle,
    inner: Arc<CentralInner>,
    source: &'static str,
) {
    thread::spawn(move || {
        let reader = BufReader::new(reader);
        for line in reader.lines() {
            match line {
                Ok(value) => push_log(&app, &inner, source, &value),
                Err(_) => break,
            }
        }
    });
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    let _ = app.notification().builder().title(title).body(body).show();
}

fn env_escape(value: &str) -> String {
    let clean = value.replace('\r', "").replace('\n', "");
    format!("\"{}\"", clean.replace('\\', "\\\\").replace('"', "\\\""))
}

fn parse_env(contents: &str) -> BTreeMap<String, String> {
    let mut values = BTreeMap::new();
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') { continue; }
        let Some((key, value)) = trimmed.split_once('=') else { continue; };
        let key = key.trim();
        if key.is_empty() { continue; }
        let mut value = value.trim().to_string();
        if value.len() >= 2 && value.starts_with('"') && value.ends_with('"') {
            value = value[1..value.len() - 1]
                .replace("\\\"", "\"")
                .replace("\\\\", "\\")
                .replace("\\n", "\n");
        } else if value.len() >= 2 && value.starts_with('\'') && value.ends_with('\'') {
            value = value[1..value.len() - 1].to_string();
        }
        values.insert(key.to_string(), value);
    }
    values
}

fn read_env_file(path: &Path) -> BTreeMap<String, String> {
    fs::read_to_string(path).map(|text| parse_env(&text)).unwrap_or_default()
}

fn write_env_file(path: &Path, values: &BTreeMap<String, String>) -> Result<(), String> {
    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
    let mut content = String::from("# Configuração local do ASTHEN Central. Não compartilhe este arquivo.\n");
    // Mantém também variáveis personalizadas e variáveis de plugins que a central não conhece.
    for (key, value) in values {
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') || value.is_empty() {
            continue;
        }
        content.push_str(key);
        content.push('=');
        content.push_str(&env_escape(value));
        content.push('\n');
    }
    let temporary = path.with_extension("env.tmp");
    fs::write(&temporary, content).map_err(|e| e.to_string())?;
    fs::rename(temporary, path).map_err(|e| e.to_string())
}

fn settings_view(paths: &RuntimePaths) -> SettingsView {
    let env_path = paths.bot.join(".env");
    let env_file_exists = env_path.is_file();
    let values = read_env_file(&env_path);
    let get = |key: &str| values.get(key).cloned().unwrap_or_default();
    let token_configured = !get("DISCORD_TOKEN").trim().is_empty();
    let client_id = get("CLIENT_ID");
    let supabase_url = get("SUPABASE_URL");
    let supabase_key_configured = !get("SUPABASE_SECRET_KEY").is_empty()
        || !get("SUPABASE_SERVICE_ROLE_KEY").is_empty()
        || !get("SUPABASE_KEY").is_empty();
    let bridge_secret = get("DKB_SECRET");
    let bridge_secret_configured = !bridge_secret.trim().is_empty();
    let dkb_host = if get("DKB_HOST").trim().is_empty() {
        "127.0.0.1".to_string()
    } else {
        get("DKB_HOST")
    };
    let dkb_port = if get("DKB_PORT").trim().is_empty() {
        "8787".to_string()
    } else {
        get("DKB_PORT")
    };
    let bridge_port_valid = dkb_port.parse::<u16>().map(|port| port > 0).unwrap_or(false);

    SettingsView {
        env_file_exists,
        env_path: env_path.to_string_lossy().to_string(),
        discord_ready: token_configured && !client_id.trim().is_empty(),
        supabase_ready: !supabase_url.trim().is_empty() && supabase_key_configured,
        bridge_ready: bridge_secret.trim().len() >= 32
            && (dkb_host == "127.0.0.1" || dkb_host == "localhost")
            && bridge_port_valid,
        token_configured,
        client_id,
        guild_id: get("GUILD_ID"),
        supabase_url,
        supabase_key_configured,
        bridge_secret_configured,
        dkb_host,
        dkb_port,
        bot_folder: paths.bot.to_string_lossy().to_string(),
    }
}

fn copy_directory(source: &Path, destination: &Path, root_level: bool) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(source).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if root_level && [".env", "data", "backups", "plugins", "logs", "cloudflared.exe"].contains(&name_str.as_ref()) {
            continue;
        }
        let from = entry.path();
        let to = destination.join(&name);
        if entry.file_type().map_err(|e| e.to_string())?.is_dir() {
            copy_directory(&from, &to, false)?;
        } else {
            if let Some(parent) = to.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            fs::copy(from, to).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn sync_bot_bundle(resource_dir: &Path, paths: &RuntimePaths) -> Result<(), String> {
    let source = resource_dir.join("bot");
    let source_version = fs::read_to_string(source.join("VERSION.txt"))
        .map_err(|_| "Os arquivos do bot não foram incluídos neste instalador.".to_string())?
        .trim().to_string();
    if !source.join("node.exe").exists() {
        return Err("O Node.js local não foi encontrado no pacote da central.".to_string());
    }
    let installed_version = fs::read_to_string(paths.bot.join("VERSION.txt")).unwrap_or_default();
    if installed_version.trim() != source_version
        || !paths.bot.join("src/index.js").exists()
        || !paths.bot.join("node.exe").exists()
        || !paths.bot.join("node_modules/discord.js/package.json").exists()
        || !paths.bot.join("INICIAR.bat").exists() {
        // Remove somente pastas gerenciadas pelo pacote. .env, data, plugins,
        // backups e logs ficam fora desse conjunto e continuam preservados.
        for managed in ["src", "bot-integration", "node_modules"] {
            let target = paths.bot.join(managed);
            if target.exists() {
                fs::remove_dir_all(&target).map_err(|error| {
                    format!("Não foi possível atualizar a pasta gerenciada {managed}: {error}")
                })?;
            }
        }
        copy_directory(&source, &paths.bot, true)?;
    }
    fs::create_dir_all(&paths.data).map_err(|e| e.to_string())?;
    fs::create_dir_all(&paths.backups).map_err(|e| e.to_string())?;
    fs::create_dir_all(&paths.logs).map_err(|e| e.to_string())?;
    Ok(())
}

fn runtime_paths(app: &AppHandle) -> Result<RuntimePaths, String> {
    let home = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let local_app_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| home.clone());
    let bot_link_dir = local_app_data.join("ASTHEN Central");
    let bot_path_file = bot_link_dir.join("bot-path.txt");
    let linked_bot = fs::read_to_string(&bot_path_file).ok()
        .map(|value| PathBuf::from(value.trim()))
        .filter(|path| is_bot_folder(path));
    let bot = linked_bot.unwrap_or_else(|| home.join("bot"));
    // CMD e Central usam os mesmos diretórios da pasta extraída do bot.
    // Isso mantém state.json, fila, plugins e backups idênticos nos dois modos.
    let data = bot.join("data");
    let backups = bot.join("backups");
    let logs = home.join("logs");
    Ok(RuntimePaths {
        home, bot, data, backups,
        log_file: logs.join("central.log"),
        logs, bot_path_file, bot_link_dir,
    })
}

fn bundled_resource_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().resource_dir().map_err(|e| e.to_string())
}

fn ensure_default_env_file(bot: &Path) -> Result<(), String> {
    let env_path = bot.join(".env");
    if env_path.exists() { return Ok(()); }
    let template = concat!(
        "# Configuração local do ASTHEN BOT. Não compartilhe este arquivo.\n",
        "DISCORD_TOKEN=\n",
        "CLIENT_ID=\n",
        "GUILD_ID=\n",
        "DKB_HOST=127.0.0.1\n",
        "DKB_PORT=8787\n",
        "DKB_SECRET=\n",
        "SUPABASE_URL=\n",
        "SUPABASE_SECRET_KEY=\n",
        "SUPABASE_TABLE=asthen_bot_state\n",
        "SUPABASE_WEEKLY_STOCK_TABLE=asthen_bot_weekly_stock\n",
        "ASTHEN_VERBOSE_LOGS=0\n"
    );
    fs::write(env_path, template).map_err(|error| format!("Não foi possível preparar o .env: {error}"))
}

const AUTOSTART_KEY: &str = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const AUTOSTART_VALUE: &str = "ASTHEN Central";

#[tauri::command]
fn get_autostart_enabled() -> Result<bool, String> {
    let mut command = Command::new("reg.exe");
    command.args(["query", AUTOSTART_KEY, "/v", AUTOSTART_VALUE]);
    hide_console(&mut command);
    let output = command.output().map_err(|error| format!("Não foi possível consultar a inicialização do Windows: {error}"))?;
    Ok(output.status.success())
}

#[tauri::command]
fn set_autostart_enabled(enabled: bool, state: State<CentralState>) -> Result<bool, String> {
    if enabled {
        let paths = get_paths(&state.inner)?;
        let values = read_env_file(&paths.bot.join(".env"));
        if values.get("DISCORD_TOKEN").map(|value| value.trim().is_empty()).unwrap_or(true)
            || values.get("CLIENT_ID").map(|value| value.trim().is_empty()).unwrap_or(true) {
            return Err("Configure DISCORD_TOKEN e CLIENT_ID no .env antes de ativar a inicialização automática.".to_string());
        }
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        let command_value = format!("\"{}\" --autostart", executable.display());
        let mut command = Command::new("reg.exe");
        command.args([
            "add", AUTOSTART_KEY, "/v", AUTOSTART_VALUE,
            "/t", "REG_SZ", "/d", &command_value, "/f"
        ]);
        hide_console(&mut command);
        let output = command.output().map_err(|error| format!("Não foi possível ativar a inicialização automática: {error}"))?;
        if !output.status.success() {
            return Err(format!("O Windows recusou a configuração de inicialização automática: {}",
                String::from_utf8_lossy(&output.stderr).trim()));
        }
        return Ok(true);
    }

    let mut query = Command::new("reg.exe");
    query.args(["query", AUTOSTART_KEY, "/v", AUTOSTART_VALUE]);
    hide_console(&mut query);
    if !query.output().map_err(|error| error.to_string())?.status.success() {
        return Ok(false);
    }
    let mut command = Command::new("reg.exe");
    command.args(["delete", AUTOSTART_KEY, "/v", AUTOSTART_VALUE, "/f"]);
    hide_console(&mut command);
    let output = command.output().map_err(|error| format!("Não foi possível desativar a inicialização automática: {error}"))?;
    if !output.status.success() {
        return Err(format!("O Windows recusou a remoção da inicialização automática: {}",
            String::from_utf8_lossy(&output.stderr).trim()));
    }
    Ok(false)
}

fn emit_bot_update_progress(app: &AppHandle, stage: &str, message: &str, percent: u8) {
    let _ = app.emit("bot-update-progress", serde_json::json!({
        "stage": stage,
        "message": message,
        "percent": percent
    }));
}

fn start_bot_inner(app: &AppHandle, inner: &Arc<CentralInner>) -> Result<u32, String> {
    let paths = get_paths(inner)?;
    if !is_bot_folder(&paths.bot) {
        return Err("Vincule a pasta extraída do ASTHEN BOT e execute INSTALAR.bat antes de iniciar.".to_string());
    }

    let env_path = paths.bot.join(".env");
    let vars = read_env_file(&env_path);
    if vars.get("DISCORD_TOKEN").map(|v| v.trim().is_empty()).unwrap_or(true) {
        return Err("Informe o token do bot na aba Configurações antes de iniciar.".to_string());
    }
    if vars.get("CLIENT_ID").map(|v| v.trim().is_empty()).unwrap_or(true) {
        return Err("Informe o ID da aplicação Discord antes de iniciar.".to_string());
    }

    let mut guard = inner.child.lock().map_err(|e| e.to_string())?;
    if let Some(child) = guard.as_mut() {
        match child.try_wait() {
            Ok(None) => return Err("O bot já está em execução.".to_string()),
            Ok(Some(_)) => { *guard = None; }
            Err(error) => return Err(error.to_string()),
        }
    }

    let start_script = paths.bot.join("INICIAR.bat");
    let mut command = if start_script.is_file() {
        let mut shell = Command::new("cmd.exe");
        shell.args(["/D", "/S", "/C", "call INICIAR.bat"]);
        shell
    } else {
        let node = paths.bot.join("node.exe");
        let executable = if node.is_file() { node } else { PathBuf::from("node.exe") };
        let mut direct = Command::new(executable);
        direct.arg("src/index.js");
        direct
    };
    command.current_dir(&paths.bot)
        .env("ASTHEN_DATA_DIR", &paths.data)
        .env("ASTHEN_BACKUP_DIR", &paths.backups)
        .env("ASTHEN_MANAGER_MODE", "1")
        .env("ASTHEN_VERBOSE_PERFORMANCE", "0")
        .env("ASTHEN_VERBOSE_LOGS", vars.get("ASTHEN_VERBOSE_LOGS").map(String::as_str).unwrap_or("0"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console(&mut command);

    let mut child = command.spawn().map_err(|e| format!("Não foi possível iniciar o processo do bot: {e}"))?;
    let pid = child.id();
    let child_stdin = child.stdin.take();
    if let Ok(mut control) = inner.control.lock() { *control = child_stdin; }
    if let Some(stdout) = child.stdout.take() {
        read_pipe(stdout, app.clone(), inner.clone(), "bot");
    }
    if let Some(stderr) = child.stderr.take() {
        read_pipe(stderr, app.clone(), inner.clone(), "stderr");
    }
    *guard = Some(child);
    drop(guard);

    push_log(app, inner, "central", "INICIAR.bat executado em segundo plano.");
    notify(app, "ASTHEN Central", "O bot Discord foi iniciado.");
    Ok(pid)
}

fn stop_bot_inner(app: &AppHandle, inner: &Arc<CentralInner>) -> Result<(), String> {
    let _ = stop_tunnel_inner(app, inner);
    let mut guard = inner.child.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        if let Ok(mut control) = inner.control.lock() {
            if let Some(mut input) = control.take() {
                let _ = writeln!(input, "shutdown");
                let _ = input.flush();
            }
        }

        // Dá tempo para fechar a Bridge e persistir o Supabase antes de forçar a parada.
        let deadline = Instant::now() + Duration::from_secs(25);
        let mut exit_status = None;
        let mut forced_shutdown = false;
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(status)) => { exit_status = Some(status); break; }
                Ok(None) => thread::sleep(Duration::from_millis(150)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("Falha ao aguardar o encerramento seguro: {error}"));
                }
            }
        }
        if exit_status.is_none() {
            forced_shutdown = true;
            // O iniciador é cmd.exe e o bot é um processo Node filho. Finalizar
            // apenas o CMD pode deixar o Node órfão; encerra a árvore inteira.
            #[cfg(windows)]
            {
                let pid = child.id().to_string();
                let mut killer = Command::new("taskkill");
                killer.args(["/PID", &pid, "/T", "/F"]);
                hide_console(&mut killer);
                let _ = killer.status();
            }
            let _ = child.kill();
            let _ = child.wait();
            push_log(app, inner, "central", "O bot excedeu o limite de encerramento; a central finalizou a árvore de processos.");
        }
        if let Ok(mut control) = inner.control.lock() { *control = None; }
        drop(guard);
        if forced_shutdown {
            push_log(app, inner, "central", "Bot finalizado à força após exceder o prazo.");
            notify(app, "ASTHEN Central", "O bot precisou ser finalizado após não responder ao encerramento.");
            return Err("O bot não encerrou no prazo e precisou ser finalizado à força.".to_string());
        }
        push_log(app, inner, "central", "Bot encerrado com segurança.");
        notify(app, "ASTHEN Central", "O bot foi encerrado.");
        Ok(())
    } else {
        if let Ok(mut control) = inner.control.lock() { *control = None; }
        Err("O bot já está parado.".to_string())
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn create_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Abrir ASTHEN Central", true, None::<&str>)?;
    let start = MenuItem::with_id(app, "start", "Iniciar bot", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Parar bot", true, None::<&str>)?;
    let folder = MenuItem::with_id(app, "folder", "Abrir pasta do bot", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &start, &stop, &folder, &quit])?;

    let icon = app.default_window_icon().expect("ícone da central ausente").clone();
    TrayIconBuilder::new()
        .tooltip("ASTHEN Central · gerenciamento do bot")
        .icon(icon)
        .menu(&menu)
        // Clique esquerdo abre; o menu nativo fica no clique direito.
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            match event.id.as_ref() {
                "show" => show_main_window(app),
                "start" => {
                    if let Some(state) = app.try_state::<CentralState>() {
                        if let Err(error) = start_bot_inner(app, &state.inner) {
                            notify(app, "ASTHEN Central", &error);
                        }
                    }
                }
                "stop" => {
                    if let Some(state) = app.try_state::<CentralState>() {
                        if let Err(error) = stop_bot_inner(app, &state.inner) {
                            notify(app, "ASTHEN Central", &error);
                        }
                    }
                }
                "folder" => {
                    if let Some(state) = app.try_state::<CentralState>() {
                        if let Ok(paths) = get_paths(&state.inner) {
                            let _ = Command::new("explorer.exe").arg(paths.bot).spawn();
                        }
                    }
                }
                "quit" => {
                    if let Some(state) = app.try_state::<CentralState>() {
                        let _ = stop_tunnel_inner(app, &state.inner);
                        let _ = stop_bot_inner(app, &state.inner);
                    }
                    app.exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn read_shared_presence(paths: &RuntimePaths) -> Option<Value> {
    let env = read_env_file(&paths.bot.join(".env"));
    let url = env.get("SUPABASE_URL")
        .or_else(|| env.get("SUPABASE_PROJECT_URL"))?
        .trim()
        .trim_end_matches('/')
        .trim_end_matches("/rest/v1");
    let key = env.get("SUPABASE_SECRET_KEY")
        .or_else(|| env.get("SUPABASE_SERVICE_ROLE_KEY"))
        .or_else(|| env.get("SUPABASE_KEY"))?
        .trim();
    if !url.starts_with("https://") || key.is_empty() {
        return None;
    }

    let client = reqwest::blocking::Client::builder()
        .user_agent("ASTHEN-Central-Presence")
        .timeout(Duration::from_secs(2))
        .build()
        .ok()?;
    let mut request = client
        .get(format!("{url}/rest/v1/asthen_runtime_presence?id=eq.main&select=payload&limit=1"))
        .header("apikey", key)
        .header("Accept", "application/json");
    if !key.starts_with("sb_secret_") {
        request = request.header("Authorization", format!("Bearer {key}"));
    }
    let rows: Vec<Value> = request.send().ok()?.error_for_status().ok()?.json().ok()?;
    let payload = rows.first()?.get("payload")?.clone();
    let expires_at = payload.get("expiresAt").and_then(Value::as_u64).unwrap_or(0);
    if payload.get("online").and_then(Value::as_bool) != Some(true)
        || expires_at <= now_epoch().saturating_mul(1000) {
        return None;
    }
    Some(payload)
}

fn get_dashboard_blocking(app: AppHandle, inner: Arc<CentralInner>) -> Result<Dashboard, String> {
    let paths = get_paths(&inner)?;
    let mut local_running = false;
    {
        let mut guard = inner.child.lock().map_err(|e| e.to_string())?;
        if let Some(child) = guard.as_mut() {
            match child.try_wait() {
                Ok(None) => local_running = true,
                Ok(Some(status)) => {
                    *guard = None;
                    if let Ok(mut control) = inner.control.lock() { *control = None; }
                    push_log(&app, &inner, "central", &format!("O processo do bot foi encerrado ({}).", status));
                    notify(&app, "ASTHEN Central", "O bot foi encerrado.");
                }
                Err(error) => push_log(&app, &inner, "stderr", &format!("Não foi possível consultar o processo: {error}")),
            }
        }
    }

    let local_runtime: Option<Value> = fs::read_to_string(paths.data.join("runtime-status.json")).ok()
        .and_then(|text| serde_json::from_str(&text).ok());
    let local_file_presence = local_runtime.as_ref().map(|payload| {
        payload.get("online").and_then(Value::as_bool) == Some(true)
            && payload.get("expiresAt").and_then(Value::as_u64).unwrap_or(0)
                > now_epoch().saturating_mul(1000)
    }).unwrap_or(false);
    let shared_runtime = if local_running || local_file_presence { None } else { read_shared_presence(&paths) };
    let runtime = if local_running || local_file_presence {
        local_runtime.as_ref()
    } else {
        shared_runtime.as_ref()
    };
    let running = local_running || local_file_presence || shared_runtime.is_some();
    let discord = runtime.and_then(|v| v.get("discord"));
    let minecraft = runtime.and_then(|v| v.get("minecraft"));

    let local_version = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_else(|_| "—".to_string()).trim().to_string();
    let bot_version = if shared_runtime.is_some() {
        runtime.and_then(|v| v.get("botVersion")).and_then(Value::as_str)
            .unwrap_or(&local_version).to_string()
    } else {
        local_version
    };

    Ok(Dashboard {
        bot_running: running,
        local_bot_running: local_running,
        shared_presence: local_file_presence || shared_runtime.is_some(),
        discord_connected: discord.and_then(|v| v.get("connected")).and_then(Value::as_bool).unwrap_or(false),
        discord_user: discord.and_then(|v| v.get("username")).and_then(Value::as_str).map(str::to_string),
        guild_count: discord.and_then(|v| v.get("guildCount")).and_then(Value::as_u64).unwrap_or(0),
        bridge_running: minecraft.and_then(|v| v.get("apiRunning")).and_then(Value::as_bool).unwrap_or(false),
        plugin_online: minecraft.and_then(|v| v.get("pluginOnline")).and_then(Value::as_bool).unwrap_or(false),
        pending_jobs: minecraft.and_then(|v| v.get("pending")).and_then(Value::as_u64).unwrap_or(0),
        kit_count: minecraft.and_then(|v| v.get("kitCount")).and_then(Value::as_u64).unwrap_or(0),
        last_plugin_contact: minecraft.and_then(|v| v.get("lastContactAt")).and_then(Value::as_str).map(str::to_string),
        last_status_update: runtime.and_then(|v| v.get("updatedAt")).and_then(Value::as_str).map(str::to_string),
        bot_version,
        manager_version: env!("CARGO_PKG_VERSION").to_string(),
        bot_folder: paths.bot.to_string_lossy().to_string(),
        bot_folder_ready: is_bot_folder(&paths.bot) && paths.bot.join("INICIAR.bat").is_file(),
        cloudflare_running: inner.tunnel.lock().map_err(|error| error.to_string())?.is_some(),
        cloudflare_url: inner.tunnel_url.lock().map_err(|error| error.to_string())?.clone(),
    })
}

#[tauri::command]
async fn get_dashboard(app: AppHandle, state: State<'_, CentralState>) -> Result<Dashboard, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || get_dashboard_blocking(app, inner))
        .await
        .map_err(|error| error.to_string())?
}


fn get_cloudflared_path(paths: &RuntimePaths) -> Option<PathBuf> {
    let local = paths.home.join("cloudflared.exe");
    if local.is_file() { return Some(local); }
    let bot_copy = paths.bot.join("cloudflared.exe");
    if bot_copy.is_file() { return Some(bot_copy); }
    let mut where_command = Command::new("where.exe");
    where_command.arg("cloudflared.exe");
    hide_console(&mut where_command);
    let output = where_command.output().ok()?;
    if !output.status.success() { return None; }
    String::from_utf8_lossy(&output.stdout).lines()
        .map(str::trim).filter(|line| !line.is_empty())
        .map(PathBuf::from).find(|path| path.is_file())
}

fn download_cloudflared(paths: &RuntimePaths) -> Result<PathBuf, String> {
    let client = reqwest::blocking::Client::builder()
        .user_agent("ASTHEN-Central-Cloudflare")
        .timeout(Duration::from_secs(180)).build().map_err(|error| error.to_string())?;
    let release: GitHubRelease = client
        .get("https://api.github.com/repos/cloudflare/cloudflared/releases/latest")
        .header("Accept", "application/vnd.github+json")
        .send().map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .json().map_err(|error| error.to_string())?;
    let asset = release.assets.iter().find(|asset| asset.name == "cloudflared-windows-amd64.exe")
        .ok_or_else(|| "A release oficial do Cloudflare não contém o executável Windows x64.".to_string())?;
    let expected = asset.digest.as_deref().unwrap_or("").strip_prefix("sha256:")
        .ok_or_else(|| "A release oficial do Cloudflare não informou SHA-256 para o executável.".to_string())?
        .to_lowercase();
    if expected.len() != 64 || !expected.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err("O SHA-256 publicado pelo Cloudflare é inválido.".to_string());
    }
    let prefix = format!("https://github.com/cloudflare/cloudflared/releases/download/{}/", release.tag_name);
    if !asset.browser_download_url.starts_with(&prefix) {
        return Err("O executável não pertence à release oficial do Cloudflare.".to_string());
    }
    let bytes = client.get(&asset.browser_download_url).send().map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .bytes().map_err(|error| error.to_string())?;
    if hex::encode(Sha256::digest(&bytes)) != expected {
        return Err("A verificação SHA-256 do cloudflared falhou; o arquivo foi descartado.".to_string());
    }
    fs::create_dir_all(&paths.home).map_err(|error| error.to_string())?;
    let executable = paths.home.join("cloudflared.exe");
    let temporary = paths.home.join("cloudflared.exe.tmp");
    fs::write(&temporary, &bytes).map_err(|error| error.to_string())?;
    fs::rename(temporary, &executable).map_err(|error| error.to_string())?;
    Ok(executable)
}

fn extract_quick_tunnel_url(line: &str) -> Option<String> {
    let start = line.find("https://")?;
    let tail = &line[start..];
    let end = tail.find(|ch: char| ch.is_whitespace() || ch == '"' || ch == '\'' || ch == '\u{1b}')
        .unwrap_or(tail.len());
    let value = tail[..end].trim_end_matches(&[')', ']', ',', ';', '.'][..]);
    if value.starts_with("https://") && value.ends_with(".trycloudflare.com") { Some(value.to_string()) } else { None }
}

fn read_tunnel_pipe<R: Read + Send + 'static>(reader: R, app: AppHandle, inner: Arc<CentralInner>) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines() {
            let Ok(value) = line else { break; };
            if let Some(url) = extract_quick_tunnel_url(&value) {
                if let Ok(mut current) = inner.tunnel_url.lock() { *current = Some(url.clone()); }
                let _ = app.emit("cloudflare-url", url.clone());
                push_log(&app, &inner, "central", &format!("Quick Tunnel ativo: {url}"));
            } else { push_log(&app, &inner, "cloudflare", &value); }
        }
    });
}

fn start_tunnel_inner(app: &AppHandle, inner: &Arc<CentralInner>) -> Result<String, String> {
    let paths = get_paths(inner)?;
    {
        let mut bot = inner.child.lock().map_err(|error| error.to_string())?;
        let running = match bot.as_mut() { Some(process) => is_process_running(process)?, None => false };
        if !running { return Err("Inicie o ASTHEN BOT antes de criar o túnel.".to_string()); }
    }
    {
        let mut tunnel = inner.tunnel.lock().map_err(|error| error.to_string())?;
        if let Some(process) = tunnel.as_mut() {
            if is_process_running(process)? {
                return Ok(inner.tunnel_url.lock().map_err(|error| error.to_string())?.clone().unwrap_or_default());
            }
            *tunnel = None;
        }
    }
    let env_values = read_env_file(&paths.bot.join(".env"));
    if env_values.get("DKB_SECRET").map(String::as_str).unwrap_or("").trim().len() < 32 {
        return Err("A chave DKB_SECRET ainda não está pronta. Inicie o bot e aguarde a Bridge iniciar.".to_string());
    }
    let host = env_values.get("DKB_HOST").map(String::as_str).unwrap_or("127.0.0.1").trim();
    if host != "127.0.0.1" && host != "localhost" {
        return Err("Por segurança, o túnel só pode publicar a Bridge vinculada ao computador local.".to_string());
    }
    let port = env_values.get("DKB_PORT").map(String::as_str).unwrap_or("8787")
        .parse::<u16>().map_err(|_| "DKB_PORT inválida no .env.".to_string())?;
    if port == 0 { return Err("DKB_PORT precisa estar entre 1 e 65535.".to_string()); }
    let client = reqwest::blocking::Client::builder().timeout(Duration::from_secs(3))
        .build().map_err(|error| error.to_string())?;
    let response = client.get(format!("http://127.0.0.1:{port}/healthz")).send()
        .map_err(|_| "A API local ainda não respondeu. Aguarde a Bridge iniciar e tente novamente.".to_string())?;
    if !response.status().is_success() {
        return Err("A API local não passou na verificação /healthz. O túnel não foi criado.".to_string());
    }
    let executable = match get_cloudflared_path(&paths) { Some(value) => value, None => download_cloudflared(&paths)? };
    let origin = format!("http://127.0.0.1:{port}");
    let mut command = Command::new(executable);
    command.args(["tunnel", "--url", &origin, "--no-autoupdate"])
        .current_dir(&paths.home).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hide_console(&mut command);
    let mut process = command.spawn().map_err(|error| format!("Não foi possível iniciar cloudflared: {error}"))?;
    if let Some(stdout) = process.stdout.take() { read_tunnel_pipe(stdout, app.clone(), inner.clone()); }
    if let Some(stderr) = process.stderr.take() { read_tunnel_pipe(stderr, app.clone(), inner.clone()); }
    *inner.tunnel.lock().map_err(|error| error.to_string())? = Some(process);
    if let Ok(mut url) = inner.tunnel_url.lock() { *url = None; }
    push_log(app, inner, "central", "Solicitando endereço temporário do Cloudflare.");
    let deadline = Instant::now() + Duration::from_secs(35);
    while Instant::now() < deadline {
        if let Some(url) = inner.tunnel_url.lock().map_err(|error| error.to_string())?.clone() {
            notify(app, "Cloudflare ativo", &url);
            return Ok(url);
        }
        let mut guard = inner.tunnel.lock().map_err(|error| error.to_string())?;
        if let Some(process) = guard.as_mut() {
            if let Some(status) = process.try_wait().map_err(|error| error.to_string())? {
                *guard = None;
                return Err(format!("cloudflared encerrou antes de publicar a URL ({status})."));
            }
        }
        drop(guard);
        thread::sleep(Duration::from_millis(250));
    }
    let mut guard = inner.tunnel.lock().map_err(|error| error.to_string())?;
    if let Some(mut process) = guard.take() { let _ = process.kill(); let _ = process.wait(); }
    if let Ok(mut url) = inner.tunnel_url.lock() { *url = None; }
    Err("O Cloudflare não publicou uma URL em 35 segundos. Verifique a conexão e tente novamente.".to_string())
}

fn stop_tunnel_inner(app: &AppHandle, inner: &Arc<CentralInner>) -> Result<(), String> {
    let mut guard = inner.tunnel.lock().map_err(|error| error.to_string())?;
    if let Some(mut process) = guard.take() {
        let _ = process.kill(); let _ = process.wait();
        if let Ok(mut url) = inner.tunnel_url.lock() { *url = None; }
        push_log(app, inner, "central", "Túnel Cloudflare encerrado.");
    } else if let Ok(mut url) = inner.tunnel_url.lock() { *url = None; }
    Ok(())
}

#[tauri::command]
async fn start_tunnel(app: AppHandle, state: State<'_, CentralState>) -> Result<String, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || start_tunnel_inner(&app, &inner))
        .await
        .map_err(|error| error.to_string())?
}
#[tauri::command]
fn stop_tunnel(app: AppHandle, state: State<CentralState>) -> Result<(), String> {
    stop_tunnel_inner(&app, &state.inner)
}

fn check_bot_updates_blocking(paths: &RuntimePaths) -> Result<BotUpdateInfo, String> {
    if !is_bot_folder(&paths.bot) {
        return Ok(BotUpdateInfo {
            available: false,
            current_version: "—".to_string(),
            latest_version: None,
            title: None,
            notes: None,
            asset_url: None,
            expected_sha256: None,
            release_url: None,
        });
    }
    let current_version = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_else(|_| "0.0.0".to_string()).trim().to_string();
    let current = semver::Version::parse(&current_version).unwrap_or_else(|_| semver::Version::new(0,0,0));
    let client = reqwest::blocking::Client::builder().user_agent("ASTHEN-Central-Bot-Updater")
        .timeout(Duration::from_secs(25)).build().map_err(|error| error.to_string())?;
    let releases: Vec<GitHubRelease> = client
        .get(format!("https://api.github.com/repos/{REPOSITORY}/releases?per_page=50"))
        .header("Accept", "application/vnd.github+json").send().map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?
        .json().map_err(|error| error.to_string())?;
    let latest = releases.into_iter().filter_map(|release| {
        let version = release.tag_name.strip_prefix("v")?;
        Some((semver::Version::parse(version).ok()?, release))
    }).max_by(|a,b| a.0.cmp(&b.0));
    if let Some((version, release)) = latest {
        let archive_name = format!("ASTHEN-BOT-v{}.zip", version);
        if let Some(asset) = release.assets.iter().find(|asset| asset.name == archive_name) {
            let digest = asset.digest.as_deref().unwrap_or("").strip_prefix("sha256:").unwrap_or("").to_lowercase();
            if digest.len() != 64 || !digest.chars().all(|ch| ch.is_ascii_hexdigit()) {
                return Err("A release do bot não contém um SHA-256 válido. A atualização foi bloqueada.".to_string());
            }
            return Ok(BotUpdateInfo {
                available: version > current, current_version,
                latest_version: Some(version.to_string()), title: release.name, notes: release.body,
                asset_url: Some(asset.browser_download_url.clone()), expected_sha256: Some(digest),
                release_url: release.html_url,
            });
        }
    }
    Ok(BotUpdateInfo {
        available: false, current_version, latest_version: None, title: None, notes: None,
        asset_url: None, expected_sha256: None, release_url: None,
    })
}

fn remove_managed_bot_files(bot: &Path) -> Result<(), String> {
    for name in ["src","bot-integration","windows","linux","docs","assets","supabase","test",
        "package.json","package-lock.json","VERSION.txt","README.md","CHANGELOG.md",
        "node_modules","node.exe","INSTALAR.bat","INICIAR.bat","INICIAR-TUNEL.bat","RESTAURAR.bat","INSTALAR-AUTOSTART.bat","REMOVER-AUTOSTART.bat"] {
        let target = bot.join(name);
        if target.is_dir() { fs::remove_dir_all(&target).map_err(|error| format!("Não foi possível substituir {name}: {error}"))?; }
        else if target.exists() { fs::remove_file(&target).map_err(|error| format!("Não foi possível substituir {name}: {error}"))?; }
    }
    Ok(())
}

fn extract_bot_release(bytes: &[u8], version: &str, staging: &Path) -> Result<(), String> {
    fs::create_dir_all(staging).map_err(|error| error.to_string())?;
    let mut archive = ZipArchive::new(Cursor::new(bytes)).map_err(|error| format!("O ZIP da atualização está inválido: {error}"))?;
    let expected_root = format!("ASTHEN-BOT-v{version}");
    let mut extracted = 0usize;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|error| error.to_string())?;
        let enclosed = entry.enclosed_name().ok_or_else(|| "O ZIP contém um caminho inseguro.".to_string())?.to_path_buf();
        let mut components = enclosed.components();
        let Some(std::path::Component::Normal(root)) = components.next() else { return Err("O ZIP não possui a pasta raiz esperada.".to_string()); };
        if root.to_string_lossy() != expected_root { continue; }
        let relative: PathBuf = components.collect();
        if relative.as_os_str().is_empty() { continue; }
        if relative.components().any(|component| {
            let name = component.as_os_str().to_string_lossy();
            name.eq_ignore_ascii_case(".env") || ["data","backups","backup","credentials","secrets","prompts","node_modules"]
                .iter().any(|blocked| name.eq_ignore_ascii_case(blocked))
        }) || relative.file_name().map(|name| name.to_string_lossy().eq_ignore_ascii_case("cloudflared.exe")).unwrap_or(false) {
            continue;
        }
        if entry.unix_mode().map(|mode| mode & 0o170000 == 0o120000).unwrap_or(false) {
            return Err("O ZIP contém um link simbólico; a atualização foi bloqueada.".to_string());
        }
        let target = staging.join(&relative);
        if entry.is_dir() { fs::create_dir_all(&target).map_err(|error| error.to_string())?; }
        else {
            if let Some(parent) = target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
            let mut output = fs::File::create(&target).map_err(|error| error.to_string())?;
            std::io::copy(&mut entry, &mut output).map_err(|error| error.to_string())?;
            extracted += 1;
        }
    }
    if extracted == 0 || !staging.join("src/index.js").is_file() || !staging.join("INICIAR.bat").is_file()
        || fs::read_to_string(staging.join("VERSION.txt")).unwrap_or_default().trim() != version {
        return Err("O conteúdo da atualização não passou na validação de estrutura e versão.".to_string());
    }
    Ok(())
}

fn install_bot_update_blocking(app: &AppHandle, inner: &Arc<CentralInner>) -> Result<String, String> {
    {
        let mut child = inner.child.lock().map_err(|error| error.to_string())?;
        if let Some(process) = child.as_mut() {
            if is_process_running(process)? { return Err("Pare o bot antes de instalar uma atualização.".to_string()); }
            *child = None;
        }
    }
    let paths = get_paths(inner)?;
    if !is_bot_folder(&paths.bot) { return Err("Vincule a pasta do bot antes de atualizar.".to_string()); }
    let update = check_bot_updates_blocking(&paths)?;
    if !update.available { return Err("O ASTHEN BOT já está na versão mais recente.".to_string()); }
    let version = update.latest_version.clone().ok_or_else(|| "Versão ausente.".to_string())?;
    let url = update.asset_url.clone().ok_or_else(|| "Pacote ausente.".to_string())?;
    let expected = update.expected_sha256.clone().ok_or_else(|| "SHA-256 ausente.".to_string())?;
    let prefix = format!("https://github.com/{REPOSITORY}/releases/download/v{version}/");
    if !url.starts_with(&prefix) { return Err("O pacote não pertence à release oficial do ASTHEN BOT.".to_string()); }

    let resources = bundled_resource_dir(app)?;
    let bundled_bot = resources.join("bot");
    let bundled_version = fs::read_to_string(bundled_bot.join("VERSION.txt"))
        .unwrap_or_default().trim().to_string();
    if bundled_version != version
        || !bundled_bot.join("node.exe").is_file()
        || !bundled_bot.join("node_modules/discord.js/package.json").is_file() {
        return Err("Esta versão do bot ainda não está preparada nesta Central. Atualize a ASTHEN Central primeiro.".to_string());
    }

    emit_bot_update_progress(app, "download", "Baixando pacote do bot...", 0);
    push_log(app, inner, "central", &format!("Baixando atualização do bot {version}."));
    let client = reqwest::blocking::Client::builder().user_agent("ASTHEN-Central-Bot-Updater")
        .timeout(Duration::from_secs(180)).build().map_err(|error| error.to_string())?;
    let mut response = client.get(&url).send().map_err(|error| error.to_string())?
        .error_for_status().map_err(|error| error.to_string())?;
    let total_bytes = response.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(total_bytes.min(32 * 1024 * 1024) as usize);
    let mut chunk = [0u8; 64 * 1024];
    let mut last_progress = Instant::now();
    loop {
        let read = response.read(&mut chunk).map_err(|error| error.to_string())?;
        if read == 0 { break; }
        bytes.extend_from_slice(&chunk[..read]);
        if last_progress.elapsed() >= Duration::from_millis(250) {
            let percent = if total_bytes > 0 {
                ((bytes.len() as u64 * 40) / total_bytes).min(40) as u8
            } else { 20 };
            emit_bot_update_progress(app, "download", "Baixando pacote do bot...", percent);
            last_progress = Instant::now();
        }
    }

    emit_bot_update_progress(app, "verify", "Verificando integridade do pacote...", 45);
    if hex::encode(Sha256::digest(&bytes)) != expected {
        return Err("O SHA-256 do pacote não confere. Nenhum arquivo foi alterado.".to_string());
    }

    emit_bot_update_progress(app, "extract", "Validando e extraindo os arquivos...", 58);
    let staging = paths.home.join("updates").join(format!("bot-{version}-{}", now_epoch()));
    extract_bot_release(&bytes, &version, &staging)?;

    emit_bot_update_progress(app, "backup", "Salvando uma cópia dos arquivos atuais...", 68);
    let current = fs::read_to_string(paths.bot.join("VERSION.txt")).unwrap_or_default().trim().to_string();
    let backup = paths.backups.join("updates").join(format!("bot-{current}-{}", now_epoch()));
    copy_directory(&paths.bot, &backup, true)?;
    remove_managed_bot_files(&paths.bot)?;
    copy_directory(&staging, &paths.bot, true)?;

    emit_bot_update_progress(app, "prepare", "Preparando Node.js e dependências locais...", 82);
    if let Err(error) = sync_bot_bundle(&resources, &paths) {
        remove_managed_bot_files(&paths.bot)?;
        copy_directory(&backup, &paths.bot, true)?;
        return Err(format!("Não foi possível preparar o bot atualizado; os arquivos anteriores foram restaurados. {error}"));
    }
    ensure_default_env_file(&paths.bot)?;
    save_bot_folder_link(&paths.bot_path_file, &paths.bot)?;

    emit_bot_update_progress(app, "complete", "Bot atualizado e pronto para iniciar.", 100);
    push_log(app, inner, "central", &format!("ASTHEN BOT atualizado para {version}. Runtime pronto para iniciar. Backup salvo em {}.", backup.display()));
    Ok(version)
}

#[tauri::command]
async fn check_bot_updates(state: State<'_, CentralState>) -> Result<BotUpdateInfo, String> {
    let paths = get_paths(&state.inner)?;
    tauri::async_runtime::spawn_blocking(move || check_bot_updates_blocking(&paths))
        .await.map_err(|error| error.to_string())?
}
#[tauri::command]
async fn install_bot_update(app: AppHandle, state: State<'_, CentralState>) -> Result<String, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || install_bot_update_blocking(&app, &inner))
        .await.map_err(|error| error.to_string())?
}

#[tauri::command]
fn start_bot(app: AppHandle, state: State<CentralState>) -> Result<u32, String> {
    start_bot_inner(&app, &state.inner)
}

#[tauri::command]
async fn stop_bot(app: AppHandle, state: State<'_, CentralState>) -> Result<(), String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || stop_bot_inner(&app, &inner))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn restart_bot(app: AppHandle, state: State<'_, CentralState>) -> Result<u32, String> {
    let inner = state.inner.clone();
    tauri::async_runtime::spawn_blocking(move || {
        match stop_bot_inner(&app, &inner) {
            Ok(()) => {}
            Err(error) if error == "O bot já está parado." => {}
            Err(error) => return Err(error),
        }
        thread::sleep(Duration::from_millis(350));
        start_bot_inner(&app, &inner)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn get_logs(state: State<CentralState>) -> Result<Vec<LogEntry>, String> {
    let logs = state.inner.logs.lock().map_err(|e| e.to_string())?;
    Ok(logs.iter().cloned().collect())
}

#[tauri::command]
fn clear_logs(state: State<CentralState>) -> Result<(), String> {
    state.inner.logs.lock().map_err(|e| e.to_string())?.clear();
    let paths = get_paths(&state.inner)?;
    fs::write(&paths.log_file, "").map_err(|e| e.to_string())?;
    let previous = paths.logs.join("central.previous.log");
    if previous.exists() {
        fs::remove_file(previous).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn get_bot_settings(state: State<CentralState>) -> Result<SettingsView, String> {
    Ok(settings_view(&get_paths(&state.inner)?))
}

#[tauri::command]
fn open_env_file(state: State<CentralState>) -> Result<(), String> {
    let paths = get_paths(&state.inner)?;
    if !is_bot_folder(&paths.bot) {
        return Err("Vincule primeiro a pasta extraída do ASTHEN BOT.".to_string());
    }
    let env_path = paths.bot.join(".env");
    if !env_path.is_file() {
        return Err("O arquivo .env não existe. Execute INSTALAR.bat na pasta do bot primeiro.".to_string());
    }
    Command::new("notepad.exe")
        .arg(env_path)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Não foi possível abrir o .env no Bloco de Notas: {error}"))
}

#[tauri::command]
fn save_bot_settings(input: SettingsInput, state: State<CentralState>) -> Result<SettingsView, String> {
    let paths = get_paths(&state.inner)?;
    let env_path = paths.bot.join(".env");
    let mut values = read_env_file(&env_path);

    let token = input.discord_token.trim();
    if !token.is_empty() { values.insert("DISCORD_TOKEN".into(), token.to_string()); }
    let client_id = input.client_id.trim();
    if !client_id.is_empty() { values.insert("CLIENT_ID".into(), client_id.to_string()); }
    values.insert("GUILD_ID".into(), input.guild_id.trim().to_string());
    values.insert("SUPABASE_URL".into(), input.supabase_url.trim().to_string());

    let supabase_key = input.supabase_key.trim();
    if !supabase_key.is_empty() {
        values.insert("SUPABASE_SECRET_KEY".into(), supabase_key.to_string());
        values.insert("SUPABASE_SERVICE_ROLE_KEY".into(), supabase_key.to_string());
    }
    let bridge_secret = input.bridge_secret.trim();
    if !bridge_secret.is_empty() { values.insert("DKB_SECRET".into(), bridge_secret.to_string()); }

    let host = input.dkb_host.trim();
    if !host.is_empty() && host != "127.0.0.1" && host != "localhost" {
        return Err("A Bridge deve permanecer vinculada ao computador local (127.0.0.1).".to_string());
    }
    values.insert("DKB_HOST".into(), "127.0.0.1".to_string());
    let port = input.dkb_port.trim().parse::<u16>()
        .map_err(|_| "A porta da Bridge precisa ser um número entre 1 e 65535.".to_string())?;
    if port == 0 { return Err("A porta da Bridge precisa ser um número entre 1 e 65535.".to_string()); }
    values.insert("DKB_PORT".into(), port.to_string());

    values.insert("ASTHEN_VERBOSE_PERFORMANCE".into(), "0".to_string());
    write_env_file(&env_path, &values)?;
    Ok(settings_view(&paths))
}

#[tauri::command]
fn select_bot_folder(app: AppHandle, state: State<CentralState>) -> Result<Option<String>, String> {
    {
        let mut child = state.inner.child.lock().map_err(|error| error.to_string())?;
        if let Some(process) = child.as_mut() {
            if is_process_running(process)? { return Err("Pare o bot antes de trocar a pasta vinculada.".to_string()); }
            *child = None;
        }
    }
    let Some(folder) = rfd::FileDialog::new().set_title("Selecione a pasta extraída do ASTHEN BOT").pick_folder() else {
        return Ok(None);
    };
    if !is_bot_folder(&folder) || !folder.join("INICIAR.bat").is_file() || !folder.join("INSTALAR.bat").is_file() {
        return Err("Selecione a pasta raiz que contém INSTALAR.bat, INICIAR.bat e src/index.js.".to_string());
    }
    let mut paths = get_paths(&state.inner)?;
    save_bot_folder_link(&paths.bot_path_file, &folder)?;
    paths.bot = folder.clone();
    *state.inner.paths.lock().map_err(|error| error.to_string())? = Some(paths);
    push_log(&app, &state.inner, "central", "Pasta do ASTHEN BOT vinculada.");
    Ok(Some(folder.to_string_lossy().to_string()))
}

#[tauri::command]
fn list_plugins(state: State<CentralState>) -> Result<Vec<PluginInfo>, String> {
    let paths = get_paths(&state.inner)?;
    let root = paths.data.join("plugins");
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let mut output = Vec::new();
    for item in fs::read_dir(&root).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        if !item.file_type().map_err(|e| e.to_string())?.is_dir() { continue; }
        let folder = item.file_name().to_string_lossy().to_string();
        if folder.is_empty() || !folder.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) { continue; }
        let dir = item.path();
        let manifest_path = dir.join("plugin.json");
        match fs::read_to_string(&manifest_path)
            .ok().and_then(|text| serde_json::from_str::<PluginManifest>(&text).ok()) {
            Some(manifest) if manifest.id.as_deref() == Some(folder.as_str()) => {
                let main = manifest.main.unwrap_or_else(|| "index.js".to_string());
                let entry = dir.join(&main);
                let valid_path = entry.canonicalize().ok()
                    .zip(dir.canonicalize().ok())
                    .map(|(e, d)| e.starts_with(d))
                    .unwrap_or(false);
                output.push(PluginInfo {
                    id: folder,
                    name: manifest.name.unwrap_or_else(|| "Plugin".to_string()),
                    version: manifest.version.unwrap_or_else(|| "0.0.0".to_string()),
                    description: manifest.description.unwrap_or_default(),
                    enabled: manifest.enabled.unwrap_or(false),
                    installed: valid_path && entry.is_file(),
                    invalid: !valid_path,
                });
            }
            _ => output.push(PluginInfo {
                id: folder.clone(), name: folder, version: "—".into(),
                description: "Manifesto plugin.json inválido.".into(),
                enabled: false, installed: false, invalid: true,
            }),
        }
    }
    output.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(output)
}

#[tauri::command]
fn set_plugin_enabled(plugin_id: String, enabled: bool, state: State<CentralState>) -> Result<(), String> {
    if plugin_id.is_empty() || !plugin_id.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) {
        return Err("Identificador de plugin inválido.".to_string());
    }
    let paths = get_paths(&state.inner)?;
    let manifest_path = paths.data.join("plugins").join(&plugin_id).join("plugin.json");
    let mut manifest: Value = serde_json::from_str(&fs::read_to_string(&manifest_path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    if manifest.get("id").and_then(Value::as_str) != Some(plugin_id.as_str()) {
        return Err("O identificador do manifesto não corresponde à pasta.".to_string());
    }
    manifest["enabled"] = Value::Bool(enabled);
    fs::write(&manifest_path, serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_plugins_folder(state: State<CentralState>) -> Result<(), String> {
    let paths = get_paths(&state.inner)?;
    let folder = paths.data.join("plugins");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    Command::new("explorer.exe").arg(folder).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_bot_folder(state: State<CentralState>) -> Result<(), String> {
    let paths = get_paths(&state.inner)?;
    Command::new("explorer.exe").arg(paths.bot).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_data_folder(state: State<CentralState>) -> Result<(), String> {
    let paths = get_paths(&state.inner)?;
    Command::new("explorer.exe").arg(paths.data).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn notify_user(app: AppHandle, title: String, body: String) {
    notify(&app, &title, &body);
}

fn check_updates_blocking() -> Result<UpdateInfo, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::blocking::Client::builder()
        .user_agent("ASTHEN-Central-Updater")
        .timeout(Duration::from_secs(20))
        .build().map_err(|e| e.to_string())?;
    let releases: Vec<GitHubRelease> = client
        .get(format!("https://api.github.com/repos/{REPOSITORY}/releases?per_page=50"))
        .header("Accept", "application/vnd.github+json")
        .send().map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().map_err(|e| e.to_string())?;

    let current = semver::Version::parse(&current_version).map_err(|e| e.to_string())?;
    let latest = releases.into_iter()
        .filter_map(|release| {
            let version = release.tag_name.strip_prefix("central-v")?;
            let parsed = semver::Version::parse(version).ok()?;
            Some((parsed, release))
        })
        .max_by(|a, b| a.0.cmp(&b.0));

    if let Some((version, release)) = latest {
        let exe = release.assets.iter().find(|asset| {
            asset.name.ends_with("-setup.exe") && asset.name.starts_with("ASTHEN-CENTRAL-v")
        });
        if let Some(asset) = exe {
            let checksum_name = format!("{}.sha256", asset.name);
            let checksum = release.assets.iter().find(|item| item.name == checksum_name);
            if let Some(checksum) = checksum {
                return Ok(UpdateInfo {
                    available: version > current,
                    current_version,
                    latest_version: Some(version.to_string()),
                    title: release.name,
                    notes: release.body,
                    asset_url: Some(asset.browser_download_url.clone()),
                    checksum_url: Some(checksum.browser_download_url.clone()),
                    release_url: release.html_url,
                });
            }
        }
    }

    Ok(UpdateInfo {
        available: false,
        current_version,
        latest_version: None,
        title: None,
        notes: None,
        asset_url: None,
        checksum_url: None,
        release_url: None,
    })
}

#[tauri::command]
async fn check_updates() -> Result<UpdateInfo, String> {
    tauri::async_runtime::spawn_blocking(check_updates_blocking)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn install_update(app: AppHandle, asset_url: String, checksum_url: String) -> Result<(), String> {
    let installer = tauri::async_runtime::spawn_blocking(move || -> Result<PathBuf, String> {
        let prefix = format!("https://github.com/{REPOSITORY}/releases/download/");
        if !asset_url.starts_with(&prefix) || !checksum_url.starts_with(&prefix) {
            return Err("O instalador não pertence a uma release do repositório oficial.".to_string());
        }

        let client = reqwest::blocking::Client::builder()
            .user_agent("ASTHEN-Central-Updater")
            .timeout(Duration::from_secs(180))
            .build().map_err(|e| e.to_string())?;
        let bytes = client.get(&asset_url).send().map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .bytes().map_err(|e| e.to_string())?;
        let checksum = client.get(&checksum_url).send().map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .text().map_err(|e| e.to_string())?;
        let expected = checksum.split_whitespace().next().unwrap_or("").to_lowercase();
        let actual = hex::encode(Sha256::digest(&bytes));
        if expected.len() != 64 || expected != actual {
            return Err("A verificação SHA-256 do instalador falhou. A atualização foi cancelada.".to_string());
        }

        let installer = std::env::temp_dir().join("ASTHEN-CENTRAL-update.exe");
        fs::write(&installer, &bytes).map_err(|e| e.to_string())?;
        Ok(installer)
    }).await.map_err(|error| error.to_string())??;

    let mut command = Command::new(&installer);
    command.arg("/S").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.spawn().map_err(|e| e.to_string())?;
    let app_handle = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(800));
        app_handle.exit(0);
    });
    Ok(())
}

#[tauri::command]
fn minimize_window(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
fn toggle_maximize(window: WebviewWindow) -> Result<(), String> {
    if window.is_maximized().map_err(|e| e.to_string())? {
        window.unmaximize().map_err(|e| e.to_string())
    } else {
        window.maximize().map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn hide_window(window: WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<CentralState>) {
    let _ = stop_bot_inner(&app, &state.inner);
    app.exit(0);
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .manage(CentralState::default())
        .invoke_handler(tauri::generate_handler![
            get_dashboard,
            check_bot_updates,
            install_bot_update,
            start_tunnel,
            stop_tunnel,
            select_bot_folder,
            start_bot,
            stop_bot,
            restart_bot,
            get_logs,
            clear_logs,
            get_bot_settings,
            open_env_file,
            get_autostart_enabled,
            set_autostart_enabled,
            save_bot_settings,
            list_plugins,
            set_plugin_enabled,
            open_plugins_folder,
            open_bot_folder,
            open_data_folder,
            notify_user,
            check_updates,
            install_update,
            minimize_window,
            toggle_maximize,
            hide_window,
            quit_app
        ])
        .setup(|app| {
            let paths = runtime_paths(app.handle()).map_err(std::io::Error::other)?;
            fs::create_dir_all(&paths.home)?;
            fs::create_dir_all(&paths.logs)?;
            fs::create_dir_all(&paths.data)?;

            let bundle_result = bundled_resource_dir(app.handle())
                .and_then(|resources| sync_bot_bundle(&resources, &paths));
            if let Err(error) = bundle_result {
                eprintln!("[ASTHEN Central] Não foi possível preparar o runtime empacotado: {error}");
            } else {
                ensure_default_env_file(&paths.bot).map_err(std::io::Error::other)?;
                save_bot_folder_link(&paths.bot_path_file, &paths.bot).map_err(std::io::Error::other)?;
            }

            let state = app.state::<CentralState>();
            *state.inner.paths.lock().map_err(|_| "state lock poisoned")? = Some(paths);
            push_log(app.handle(), &state.inner, "central", "Central pronta.");
            create_tray(app)?;

            let launched_at_login = std::env::args().any(|arg| arg == "--autostart");
            if launched_at_login {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
                let app_handle = app.handle().clone();
                let inner = state.inner.clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(2));
                    if let Err(error) = start_bot_inner(&app_handle, &inner) {
                        notify(&app_handle, "ASTHEN Central", &error);
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("Não foi possível inicializar o ASTHEN Central");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<CentralState>() {
                let _ = stop_tunnel_inner(handle, &state.inner);
                let mut guard = state.inner.child.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(mut child) = guard.take() {
                    #[cfg(windows)]
                    {
                        let pid = child.id().to_string();
                        let mut killer = Command::new("taskkill");
                        killer.args(["/PID", &pid, "/T", "/F"]);
                        hide_console(&mut killer);
                        let _ = killer.status();
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
