#![cfg_attr(windows, windows_subsystem = "windows")]

slint::include_modules!();

use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use slint::{ComponentHandle, SharedString, Timer, TimerMode};
use std::{
    collections::VecDeque,
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, Sender},
        Arc, Mutex, OnceLock,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use zip::ZipArchive;

#[cfg(windows)]
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
#[cfg(windows)]
use std::{cell::{Cell, RefCell}, io::Cursor, rc::Rc};
#[cfg(windows)]
use wry::{
    dpi::{LogicalPosition, LogicalSize},
    Rect, WebView, WebViewBuilder,
};

const REPOSITORY: &str = "contatorzlkz-prog/BOT-ASTHEN";
const BOT_MANIFEST_URL: &str = "https://raw.githubusercontent.com/contatorzlkz-prog/BOT-ASTHEN/main/desktop/update-bot.json";
const APP_MANIFEST_URL: &str = "https://raw.githubusercontent.com/contatorzlkz-prog/BOT-ASTHEN/main/desktop/update-central.json";
const AUTOSTART_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const AUTOSTART_APPROVED_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const AUTOSTART_NAME: &str = "ASTHEN Central";

#[derive(Clone)]
struct Paths {
    home: PathBuf,
    bot: PathBuf,
    bot_link_file: PathBuf,
    logs: PathBuf,
}

struct Runtime {
    paths: Mutex<Paths>,
    child: Mutex<Option<Child>>,
    child_stdin: Mutex<Option<ChildStdin>>,
    logs: Mutex<VecDeque<String>>,
    last_log: Mutex<String>,
    refreshing: AtomicBool,
    shutting_down: AtomicBool,
    preserve_bot_on_exit: AtomicBool,
}

#[derive(Clone)]
struct DashboardData {
    bot_running: bool,
    local_control: bool,
    bot_version: String,
    bot_state: String,
    bot_description: String,
    folder_path: String,
    discord_state: String,
    discord_detail: String,
    discord_online: bool,
    minecraft_state: String,
    minecraft_detail: String,
    minecraft_online: bool,
    supabase_state: String,
    supabase_detail: String,
    supabase_online: bool,
    memory_value: String,
    cpu_value: String,
    pending_value: String,
    server_value: String,
    runtime_line: String,
    recent_activity: String,
}

#[derive(Clone)]
struct SettingsData {
    env_file_state: String,
    env_path: String,
    env_file_ready: bool,
    env_discord_state: String,
    env_discord_ready: bool,
    env_supabase_state: String,
    env_supabase_ready: bool,
    env_bridge_state: String,
    env_bridge_ready: bool,
    autostart_enabled: bool,
    folder_path: String,
}

#[derive(Clone, Deserialize)]
struct UpdateManifest {
    version: String,
    asset_url: String,
    sha256: String,
    #[serde(default)]
    release_url: String,
    #[serde(default)]
    notes: String,
}

#[derive(Clone)]
struct UpdateData {
    current: String,
    latest: String,
    available: bool,
    notes: String,
    asset_url: String,
    sha256: String,
    release_url: String,
}

enum UiMessage {
    Dashboard(DashboardData),
    Settings(SettingsData),
    Log(String),
    Toast(String),
    Busy(bool),
    Progress { message: String, percent: i32, visible: bool },
    BotUpdate(Result<UpdateData, String>),
    AppUpdate(Result<UpdateData, String>),
    UpdateCheckFinished(String),
    Quit { preserve_bot: bool },
    #[cfg(windows)]
    GlassReady,
    #[cfg(windows)]
    GlassDisabled,
    #[cfg(windows)]
    GlassFrame(Vec<u8>),
}

fn send(tx: &Sender<UiMessage>, message: UiMessage) {
    let _ = tx.send(message);
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn now_label() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let day = seconds % 86_400;
    format!("{:02}:{:02}:{:02}", day / 3_600, (day % 3_600) / 60, day % 60)
}

fn parse_env(contents: &str) -> std::collections::BTreeMap<String, String> {
    let mut values = std::collections::BTreeMap::new();
    for line in contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if key.is_empty() {
            continue;
        }
        let value = value.trim();
        let parsed = if value.len() >= 2 && value.starts_with('"') && value.ends_with('"') {
            value[1..value.len() - 1]
                .replace("\\\"", "\"")
                .replace("\\\\", "\\")
                .replace("\\n", "\n")
        } else if value.len() >= 2 && value.starts_with('\'') && value.ends_with('\'') {
            value[1..value.len() - 1].to_string()
        } else {
            value.to_string()
        };
        values.insert(key.to_string(), parsed);
    }
    values
}

fn read_env(path: &Path) -> std::collections::BTreeMap<String, String> {
    fs::read_to_string(path).map(|text| parse_env(&text)).unwrap_or_default()
}

fn env_value<'a>(values: &'a std::collections::BTreeMap<String, String>, keys: &[&str]) -> &'a str {
    keys.iter()
        .find_map(|key| values.get(*key).map(String::as_str))
        .unwrap_or("")
}

fn is_bot_folder(path: &Path) -> bool {
    path.join("src/index.js").is_file()
        && path.join("INICIAR.bat").is_file()
        && path.join("package.json").is_file()
}

fn local_app_data() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(std::env::temp_dir)
}

fn runtime_paths() -> Paths {
    let local = local_app_data();
    let home = local.join("br.com.asthen.central");
    let link_dir = local.join("ASTHEN Central");
    let bot_link_file = link_dir.join("bot-path.txt");
    let linked = fs::read_to_string(&bot_link_file)
        .ok()
        .map(|value| PathBuf::from(value.trim()))
        .filter(|path| is_bot_folder(path));
    let bot = linked.unwrap_or_else(|| home.join("bot"));
    Paths {
        home: home.clone(),
        bot,
        bot_link_file,
        logs: home.join("logs"),
    }
}

fn save_bot_link(paths: &Paths) -> Result<(), String> {
    if let Some(parent) = paths.bot_link_file.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    fs::write(&paths.bot_link_file, paths.bot.to_string_lossy().as_bytes())
        .map_err(|error| error.to_string())
}

fn bundled_resources() -> Option<PathBuf> {
    let executable = std::env::current_exe().ok()?;
    let resources = executable.parent()?.parent()?;
    if resources.join("bot/VERSION.txt").is_file() {
        return Some(resources.to_path_buf());
    }
    None
}

fn copy_directory<F>(
    source: &Path,
    destination: &Path,
    root_level: bool,
    on_file: &mut F,
) -> Result<(), String>
where
    F: FnMut(),
{
    fs::create_dir_all(destination).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let name = entry.file_name();
        let name_text = name.to_string_lossy();
        if root_level
            && [
                ".env",
                "data",
                "backups",
                "plugins",
                "logs",
                "cloudflared.exe",
                "npm",
            ]
            .contains(&name_text.as_ref())
        {
            continue;
        }
        let from = entry.path();
        let to = destination.join(&name);
        if entry.file_type().map_err(|error| error.to_string())?.is_dir() {
            copy_directory(&from, &to, false, on_file)?;
        } else {
            if let Some(parent) = to.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::copy(&from, &to).map_err(|error| {
                format!("Não foi possível copiar {}: {error}", from.display())
            })?;
            on_file();
        }
    }
    Ok(())
}

fn remove_managed_bot_files(bot: &Path) -> Result<(), String> {
    for name in [
        "src",
        "bot-integration",
        "windows",
        "linux",
        "docs",
        "assets",
        "supabase",
        "test",
        "package.json",
        "package-lock.json",
        "VERSION.txt",
        "README.md",
        "CHANGELOG.md",
        "node_modules",
        "node.exe",
        "npm",
        "INSTALAR.bat",
        "INICIAR.bat",
        "INICIAR-TUNEL.bat",
        "RESTAURAR.bat",
        "INSTALAR-AUTOSTART.bat",
        "REMOVER-AUTOSTART.bat",
    ] {
        let target = bot.join(name);
        if target.is_dir() {
            fs::remove_dir_all(&target)
                .map_err(|error| format!("Não foi possível substituir {name}: {error}"))?;
        } else if target.exists() {
            fs::remove_file(&target)
                .map_err(|error| format!("Não foi possível substituir {name}: {error}"))?;
        }
    }
    Ok(())
}

fn has_required_node_modules(target: &Path) -> bool {
    target.join("node_modules/discord.js/package.json").is_file()
        && target.join("node_modules/dotenv/package.json").is_file()
        && target.join("node_modules/.package-lock.json").is_file()
}

fn prepare_runtime_dependencies<F>(
    bundled: &Path,
    target: &Path,
    mut progress: F,
) -> Result<(), String>
where
    F: FnMut(u8),
{
    fs::create_dir_all(target).map_err(|error| error.to_string())?;
    let bundled_node = bundled.join("node.exe");
    if !bundled_node.is_file() {
        return Err("O instalador não contém o runtime Node.js.".into());
    }
    fs::copy(&bundled_node, target.join("node.exe"))
        .map_err(|error| format!("Não foi possível preparar o Node.js local: {error}"))?;
    progress(12);

    if has_required_node_modules(target) {
        progress(100);
        return Ok(());
    }

    let npm_cli = bundled.join("npm/bin/npm-cli.js");
    if !npm_cli.is_file() {
        return Err("O instalador não contém o npm necessário para preparar as dependências.".into());
    }
    progress(24);

    let node = target.join("node.exe");
    let mut command = Command::new(node);
    command
        .arg(npm_cli)
        .args([
            "ci",
            "--omit=dev",
            "--no-audit",
            "--no-fund",
            "--no-progress",
        ])
        .current_dir(target)
        .env("npm_config_update_notifier", "false")
        .env("npm_config_fund", "false")
        .env("npm_config_audit", "false")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console(&mut command);
    progress(35);
    let output = command
        .output()
        .map_err(|error| format!("Não foi possível executar a preparação do npm: {error}"))?;
    progress(88);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if !stderr.trim().is_empty() {
            stderr.trim()
        } else {
            stdout.trim()
        };
        let detail: String = detail.chars().rev().take(1200).collect::<String>().chars().rev().collect();
        return Err(format!(
            "O npm não conseguiu instalar as dependências (código {}). {}",
            output.status.code().unwrap_or(-1),
            detail
        ));
    }

    if !has_required_node_modules(target) {
        return Err("O npm terminou, mas discord.js/dotenv não foram encontrados.".into());
    }
    progress(100);
    Ok(())
}

fn count_files(root: &Path) -> usize {
    let Ok(entries) = fs::read_dir(root) else { return 0; };
    entries
        .filter_map(Result::ok)
        .map(|entry| {
            if entry.file_type().map(|kind| kind.is_dir()).unwrap_or(false) {
                if entry.file_name().to_string_lossy() == "npm" {
                    0
                } else {
                    count_files(&entry.path())
                }
            } else {
                1
            }
        })
        .sum()
}

fn sync_bot_bundle<F>(resources: &Path, paths: &Paths, mut progress: F) -> Result<(), String>
where
    F: FnMut(u8),
{
    let source = resources.join("bot");
    let source_version = fs::read_to_string(source.join("VERSION.txt"))
        .map_err(|_| "O pacote local do bot não foi incluído nesta instalação.".to_string())?
        .trim()
        .to_string();
    if !source.join("node.exe").is_file() || !has_required_node_modules(&source) {
        return Err("O runtime Node.js ou as dependências locais não foram incluídos no instalador.".into());
    }

    let installed_version = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let complete = paths.bot.join("src/index.js").is_file()
        && paths.bot.join("node.exe").is_file()
        && has_required_node_modules(&paths.bot)
        && paths.bot.join("INICIAR.bat").is_file();
    let installed_is_newer = semver::Version::parse(&installed_version)
        .ok()
        .zip(semver::Version::parse(&source_version).ok())
        .map(|(installed, bundled)| installed > bundled)
        .unwrap_or(false);

    // Never replace a newer ZIP-installed bot with the older copy embedded
    // in a previously released Central. Only repair its Node runtime if needed.
    if installed_is_newer {
        if !complete {
            prepare_runtime_dependencies(&source, &paths.bot, |percent| {
                progress(percent.min(95));
            })?;
        }
    } else if installed_version != source_version || !complete {
        fs::create_dir_all(&paths.bot).map_err(|error| error.to_string())?;
        if !installed_version.is_empty() && installed_version != source_version && is_bot_folder(&paths.bot) {
            let backup = paths.bot
                .join("backups")
                .join("updates")
                .join(format!("initial-{installed_version}-{}", now_ms()));
            copy_directory(&paths.bot, &backup, true, &mut || {})?;
        }
        remove_managed_bot_files(&paths.bot)?;
        progress(10);
        let total_files = count_files(&source).max(1);
        let mut copied = 0usize;
        copy_directory(&source, &paths.bot, true, &mut || {
            copied += 1;
            let percent = 10 + (copied.saturating_mul(75) / total_files).min(75);
            progress(percent as u8);
        })?;
        progress(88);
    }

    fs::create_dir_all(paths.bot.join("data")).map_err(|error| error.to_string())?;
    fs::create_dir_all(paths.bot.join("backups")).map_err(|error| error.to_string())?;
    fs::create_dir_all(&paths.logs).map_err(|error| error.to_string())?;
    progress(100);
    Ok(())
}

fn ensure_default_env(bot: &Path) -> Result<(), String> {
    let path = bot.join(".env");
    if path.exists() {
        return Ok(());
    }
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
    fs::write(path, template).map_err(|error| format!("Não foi possível criar .env: {error}"))
}

fn settings_snapshot(runtime: &Runtime) -> SettingsData {
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let env_path = paths.bot.join(".env");
    let values = read_env(&env_path);
    let discord_ready = !env_value(&values, &["DISCORD_TOKEN"]).trim().is_empty()
        && !env_value(&values, &["CLIENT_ID"]).trim().is_empty();
    let supabase_ready = !env_value(&values, &["SUPABASE_URL", "SUPABASE_PROJECT_URL"]).trim().is_empty()
        && !env_value(
            &values,
            &["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_KEY"],
        )
        .trim()
        .is_empty();
    let secret = env_value(&values, &["DKB_SECRET"]).trim();
    let host = env_value(&values, &["DKB_HOST"]);
    let port = env_value(&values, &["DKB_PORT"]).parse::<u16>().unwrap_or(8787);
    let bridge_ready = secret.len() >= 32
        && (host.is_empty() || host == "127.0.0.1" || host == "localhost")
        && port > 0;
    let autostart_enabled = get_autostart_enabled().unwrap_or(false);

    SettingsData {
        env_file_state: if env_path.is_file() {
            "Arquivo .env encontrado".into()
        } else {
            "Arquivo .env não encontrado".into()
        },
        env_path: env_path.to_string_lossy().to_string(),
        env_file_ready: env_path.is_file(),
        env_discord_state: if discord_ready {
            "Token e Application ID encontrados".into()
        } else {
            "Token ou Application ID ausente".into()
        },
        env_discord_ready: discord_ready,
        env_supabase_state: if supabase_ready {
            "URL e chave detectadas".into()
        } else {
            "URL ou chave ausente".into()
        },
        env_supabase_ready: supabase_ready,
        env_bridge_state: if bridge_ready {
            "Chave e porta detectadas".into()
        } else {
            "Chave ou porta ausente".into()
        },
        env_bridge_ready: bridge_ready,
        autostart_enabled,
        folder_path: paths.bot.to_string_lossy().to_string(),
    }
}

fn initialize_default_autostart(paths: &Paths) -> Result<(), String> {
    let marker = paths.home.join("autostart-initialized");
    if marker.exists() {
        return Ok(());
    }
    if !get_autostart_enabled()? {
        set_autostart(true)?;
    }
    fs::write(marker, b"1").map_err(|error| error.to_string())
}

fn get_autostart_enabled() -> Result<bool, String> {
    if !reg_query(AUTOSTART_KEY, AUTOSTART_NAME)? {
        return Ok(false);
    }
    let approval = reg_query_value(AUTOSTART_APPROVED_KEY, AUTOSTART_NAME)?;
    if let Some(value) = approval {
        let first_status_byte = value
            .split_once("REG_BINARY")
            .map(|(_, bytes)| bytes.split_whitespace().next().unwrap_or(""))
            .unwrap_or("");
        if first_status_byte.eq_ignore_ascii_case("03") {
            return Ok(false);
        }
    }
    Ok(true)
}

fn reg_query(key: &str, value: &str) -> Result<bool, String> {
    Ok(reg_query_value(key, value)?.is_some())
}

fn reg_query_value(key: &str, value: &str) -> Result<Option<String>, String> {
    let mut command = Command::new("reg.exe");
    command.args(["query", key, "/v", value]);
    hide_console(&mut command);
    let output = command.output().map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&output.stdout).to_string()))
}

fn set_autostart(enabled: bool) -> Result<bool, String> {
    if enabled {
        let executable = std::env::current_exe().map_err(|error| error.to_string())?;
        let command_value = format!("\"{}\" --autostart", executable.display());
        let mut command = Command::new("reg.exe");
        command.args([
            "add",
            AUTOSTART_KEY,
            "/v",
            AUTOSTART_NAME,
            "/t",
            "REG_SZ",
            "/d",
            &command_value,
            "/f",
        ]);
        hide_console(&mut command);
        let output = command.output().map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let mut approval = Command::new("reg.exe");
        approval.args([
            "add",
            AUTOSTART_APPROVED_KEY,
            "/v",
            AUTOSTART_NAME,
            "/t",
            "REG_BINARY",
            "/d",
            "0200000000000000",
            "/f",
        ]);
        hide_console(&mut approval);
        let _ = approval.status();
        Ok(true)
    } else {
        let mut command = Command::new("reg.exe");
        command.args(["delete", AUTOSTART_KEY, "/v", AUTOSTART_NAME, "/f"]);
        hide_console(&mut command);
        let output = command.output().map_err(|error| error.to_string())?;
        if !output.status.success() && reg_query(AUTOSTART_KEY, AUTOSTART_NAME)? {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let mut approval = Command::new("reg.exe");
        approval.args(["delete", AUTOSTART_APPROVED_KEY, "/v", AUTOSTART_NAME, "/f"]);
        hide_console(&mut approval);
        let _ = approval.status();
        Ok(false)
    }
}

#[cfg(windows)]
fn hide_console(command: &mut Command) {
    use std::os::windows::process::CommandExt;
    command.creation_flags(0x08000000);
}

#[cfg(not(windows))]
fn hide_console(_command: &mut Command) {}

fn is_process_running(runtime: &Runtime) -> bool {
    let mut child = runtime.child.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(process) = child.as_mut() {
        match process.try_wait() {
            Ok(None) => return true,
            Ok(Some(_)) => {
                *child = None;
                *runtime.child_stdin.lock().unwrap_or_else(|error| error.into_inner()) = None;
            }
            Err(_) => return true,
        }
    }
    false
}

fn push_log(runtime: &Runtime, tx: &Sender<UiMessage>, source: &str, message: &str) {
    let clean: String = message.chars().take(1000).collect();
    let line = format!("{}  {}  {}", now_label(), source, clean);
    {
        let mut logs = runtime.logs.lock().unwrap_or_else(|error| error.into_inner());
        logs.push_back(line.clone());
        while logs.len() > 160 {
            logs.pop_front();
        }
    }
    *runtime.last_log.lock().unwrap_or_else(|error| error.into_inner()) = clean.clone();
    if let Ok(paths) = runtime.paths.lock() {
        let _ = fs::create_dir_all(&paths.logs);
        let path = paths.logs.join("central.log");
        const MAX_LOG_SIZE: u64 = 4 * 1024 * 1024;
        if fs::metadata(&path)
            .map(|metadata| metadata.len() >= MAX_LOG_SIZE)
            .unwrap_or(false)
        {
            let previous = paths.logs.join("central.previous.log");
            let _ = fs::remove_file(&previous);
            let _ = fs::rename(&path, &previous);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "[{}] [{}] {}", now_label(), source, clean);
        }
    }
    send(tx, UiMessage::Log(line));
}

fn load_recent_logs(runtime: &Runtime) {
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let path = paths.logs.join("central.log");
    let Ok(file) = fs::File::open(path) else {
        return;
    };
    let mut lines: Vec<String> = BufReader::new(file)
        .lines()
        .filter_map(Result::ok)
        .collect();
    if lines.len() > 160 {
        let excess = lines.len() - 160;
        lines.drain(..excess);
    }
    let mut logs = runtime.logs.lock().unwrap_or_else(|error| error.into_inner());
    for line in lines.into_iter().rev() {
        logs.push_back(line);
    }
    if let Some(last) = logs.back() {
        *runtime.last_log.lock().unwrap_or_else(|error| error.into_inner()) = last.clone();
    }
}

static SUPABASE_CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();

fn shared_presence_client() -> Result<&'static Client, String> {
    SUPABASE_CLIENT
        .get_or_init(|| {
            Client::builder()
                .timeout(Duration::from_secs(2))
                .user_agent("ASTHEN-Central-Native")
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(|error| error.clone())
}

fn read_shared_presence(
    env: &std::collections::BTreeMap<String, String>,
) -> Result<(bool, Option<Value>), String> {
    let raw_url = env_value(env, &["SUPABASE_URL", "SUPABASE_PROJECT_URL"])
        .trim()
        .trim_end_matches('/');
    let key = env_value(
        env,
        &["SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_KEY"],
    )
    .trim();
    if raw_url.is_empty() || key.is_empty() {
        return Ok((false, None));
    }
    let base = raw_url
        .trim_end_matches("/rest/v1")
        .trim_end_matches("/v1");
    if !base.starts_with("https://") {
        return Err("SUPABASE_URL precisa usar HTTPS.".into());
    }
    let client = shared_presence_client()?;
    let mut request = client
        .get(format!(
            "{base}/rest/v1/asthen_runtime_presence?id=eq.main&select=payload&limit=1"
        ))
        .header("apikey", key)
        .header("Accept", "application/json");
    if !key.starts_with("sb_secret_") {
        request = request.header("Authorization", format!("Bearer {key}"));
    }
    let response = request.send().map_err(|error| error.to_string())?;
    let response = response.error_for_status().map_err(|error| error.to_string())?;
    let rows: Vec<Value> = response.json().map_err(|error| error.to_string())?;
    let payload = rows.first().and_then(|row| row.get("payload")).cloned();
    Ok((true, payload))
}

fn fresh_presence(value: Option<&Value>) -> bool {
    let Some(payload) = value else {
        return false;
    };
    payload.get("online").and_then(Value::as_bool) == Some(true)
        && payload
            .get("expiresAt")
            .and_then(Value::as_u64)
            .unwrap_or_default()
            > now_ms()
}

fn get_dashboard(runtime: &Runtime) -> DashboardData {
    let local_control = is_process_running(runtime);
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let env = read_env(&paths.bot.join(".env"));
    let local_runtime = fs::read_to_string(paths.bot.join("data/runtime-status.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok());
    let local_online = fresh_presence(local_runtime.as_ref());
    let (supabase_online, shared_runtime) = match read_shared_presence(&env) {
        Ok(result) => result,
        Err(_) => (false, None)
    };
    let shared_online = fresh_presence(shared_runtime.as_ref());
    let runtime_status = if local_online {
        local_runtime.as_ref()
    } else if shared_online {
        shared_runtime.as_ref()
    } else {
        None
    };
    let bot_running = local_control || local_online || shared_online;

    let discord = runtime_status.and_then(|status| status.get("discord"));
    let minecraft = runtime_status.and_then(|status| status.get("minecraft"));
    let process_info = runtime_status.and_then(|status| status.get("process"));
    let discord_online = discord
        .and_then(|value| value.get("connected"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let minecraft_online = minecraft
        .and_then(|value| value.get("pluginOnline"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let bridge_online = minecraft
        .and_then(|value| value.get("apiRunning"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let guild_count = discord
        .and_then(|value| value.get("guildCount"))
        .and_then(Value::as_u64)
        .unwrap_or_default();

    let received_kits = minecraft
        .and_then(|value| value.get("receivedKitCount"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    let listed_kits = minecraft
        .and_then(|value| value.get("listedKitCount"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    let saleable_kits = minecraft
        .and_then(|value| value.get("forSaleKitCount"))
        .and_then(Value::as_u64)
        .unwrap_or_default();

    let local_version = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let version = runtime_status
        .and_then(|status| status.get("botVersion"))
        .and_then(Value::as_str)
        .unwrap_or(if local_version.is_empty() { "—" } else { &local_version })
        .to_string();

    let bot_description = if !bot_running {
        if is_bot_folder(&paths.bot) {
            "Pronto para iniciar.".to_string()
        } else {
            "Selecione a pasta do bot.".to_string()
        }
    } else if discord_online {
        "Bot conectado ao Discord e operacional.".to_string()
    } else {
        "Processo ativo · conectando ao Discord...".to_string()
    };
    let bot_state = if !bot_running {
        "OFFLINE".to_string()
    } else if discord_online {
        "ONLINE".to_string()
    } else {
        "CONECTANDO".to_string()
    };
    let discord_state = if discord_online {
        "Conectado".to_string()
    } else if bot_running {
        "Conectando".to_string()
    } else {
        "Offline".to_string()
    };
    let discord_detail = discord
        .and_then(|value| value.get("username"))
        .and_then(Value::as_str)
        .unwrap_or(if bot_running { "Aguardando gateway" } else { "Bot parado" })
        .to_string();
    let minecraft_state = if minecraft_online {
        "Conectado".to_string()
    } else if bridge_online {
        "Aguardando plugin".to_string()
    } else {
        "Bridge offline".to_string()
    };
    let minecraft_detail = if received_kits > 0 || listed_kits > 0 {
        format!(
            "{} recebidos · {} no catálogo · {} à venda",
            received_kits, listed_kits, saleable_kits
        )
    } else if bridge_online {
        "Bridge ativa · aguardando kits".to_string()
    } else {
        "Sem contato recente do plugin".to_string()
    };
    let supabase_state = if supabase_online {
        "Conectado".to_string()
    } else {
        "Sem resposta".to_string()
    };
    let supabase_detail = if supabase_online {
        "Estado compartilhado atualizado".to_string()
    } else {
        "Confira URL, chave e rede no .env".to_string()
    };
    let pending = minecraft
        .and_then(|value| value.get("pending"))
        .and_then(Value::as_u64)
        .unwrap_or_default();
    let last_log = runtime.last_log.lock().unwrap_or_else(|error| error.into_inner()).clone();

    DashboardData {
        bot_running,
        local_control,
        bot_version: version,
        bot_state,
        bot_description,
        folder_path: paths.bot.to_string_lossy().to_string(),
        discord_state,
        discord_detail,
        discord_online,
        minecraft_state,
        minecraft_detail,
        minecraft_online,
        supabase_state,
        supabase_detail,
        supabase_online,
        memory_value: process_info
            .and_then(|value| value.get("rssMb"))
            .and_then(Value::as_u64)
            .map(|value| value.to_string())
            .unwrap_or_else(|| "—".into()),
        cpu_value: process_info
            .and_then(|value| value.get("cpuPercent"))
            .and_then(Value::as_f64)
            .map(|value| format!("{value:.1}"))
            .unwrap_or_else(|| "—".into()),
        pending_value: if runtime_status.is_some() { pending.to_string() } else { "—".into() },
        server_value: if runtime_status.is_some() { guild_count.to_string() } else { "—".into() },
        runtime_line: format!("Atualizado às {}", now_label()),
        recent_activity: if last_log.is_empty() {
            "Nenhum evento registrado.".into()
        } else {
            last_log
        },
    }
}

fn send_dashboard(runtime: &Runtime, tx: &Sender<UiMessage>) {
    let data = get_dashboard(runtime);
    send(tx, UiMessage::Dashboard(data));
}

fn send_settings(runtime: &Runtime, tx: &Sender<UiMessage>) {
    send(tx, UiMessage::Settings(settings_snapshot(runtime)));
}

fn spawn_pipe<R: Read + Send + 'static>(
    reader: R,
    runtime: Arc<Runtime>,
    tx: Sender<UiMessage>,
    source: &'static str,
) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines() {
            match line {
                Ok(message) => push_log(&runtime, &tx, source, &message),
                Err(_) => break,
            }
        }
    });
}

fn ensure_bot_runtime(runtime: &Runtime, tx: &Sender<UiMessage>) -> Result<(), String> {
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    if !is_bot_folder(&paths.bot) {
        return Err("Selecione a pasta do ASTHEN BOT antes de iniciar.".into());
    }

    let resources = bundled_resources()
        .ok_or_else(|| "O runtime local não foi incluído nesta instalação da Central.".to_string())?;
    let source_version = fs::read_to_string(resources.join("bot/VERSION.txt"))
        .unwrap_or_default()
        .trim()
        .to_string();
    let installed_version = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_default()
        .trim()
        .to_string();

    let complete = paths.bot.join("node.exe").is_file()
        && paths.bot.join("node_modules/discord.js/package.json").is_file()
        && paths.bot.join("node_modules/dotenv/package.json").is_file();

    if installed_version != source_version || !complete {
        send(
            tx,
            UiMessage::Progress {
                message: "Preparando Node.js e dependências do bot...".into(),
                percent: 5,
                visible: true,
            },
        );
        sync_bot_bundle(&resources, &paths, |percent| {
            send(
                tx,
                UiMessage::Progress {
                    message: "Instalando runtime local · preparando arquivos...".into(),
                    percent: percent as i32,
                    visible: true,
                },
            );
        })?;
    }

    ensure_default_env(&paths.bot)?;
    save_bot_link(&paths)?;
    send(
        tx,
        UiMessage::Progress {
            message: "Runtime verificado · pronto para iniciar.".into(),
            percent: 100,
            visible: false,
        },
    );
    Ok(())
}

fn start_bot(runtime: &Arc<Runtime>, tx: &Sender<UiMessage>) -> Result<u32, String> {
    ensure_bot_runtime(runtime, tx)?;
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let env = read_env(&paths.bot.join(".env"));
    if env_value(&env, &["DISCORD_TOKEN"]).trim().is_empty()
        || env_value(&env, &["CLIENT_ID"]).trim().is_empty()
        || env_value(&env, &["DISCORD_TOKEN"]).trim() == "COLOQUE_SEU_TOKEN_AQUI"
        || env_value(&env, &["CLIENT_ID"]).trim() == "COLOQUE_O_APPLICATION_ID_AQUI"
    {
        return Err("Configure DISCORD_TOKEN e CLIENT_ID em Configurações antes de iniciar.".into());
    }

    let mut child_guard = runtime.child.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(child) = child_guard.as_mut() {
        match child.try_wait() {
            Ok(None) => return Err("O processo do bot já está aberto.".into()),
            Ok(Some(_)) => *child_guard = None,
            Err(error) => return Err(error.to_string()),
        }
    }

    let mut command = Command::new("cmd.exe");
    command
        .args(["/D", "/S", "/C", "call INICIAR.bat"])
        .current_dir(&paths.bot)
        .env("ASTHEN_DATA_DIR", paths.bot.join("data"))
        .env("ASTHEN_BACKUP_DIR", paths.bot.join("backups"))
        .env("ASTHEN_MANAGER_MODE", "1")
        .env("ASTHEN_VERBOSE_LOGS", env_value(&env, &["ASTHEN_VERBOSE_LOGS"]).to_string())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Não foi possível iniciar o bot: {error}"))?;
    let pid = child.id();
    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    *runtime.child_stdin.lock().unwrap_or_else(|error| error.into_inner()) = stdin;
    if let Some(stdout) = stdout {
        spawn_pipe(stdout, runtime.clone(), tx.clone(), "ASTHEN BOT");
    }
    if let Some(stderr) = stderr {
        spawn_pipe(stderr, runtime.clone(), tx.clone(), "Erro do bot");
    }
    *child_guard = Some(child);
    drop(child_guard);
    push_log(runtime, tx, "Central", "Processo do ASTHEN BOT iniciado; aguardando conexão com o Discord.");
    Ok(pid)
}

fn watch_bot_connection(runtime: Arc<Runtime>, tx: Sender<UiMessage>, pid: u32) {
    thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
            let status = fs::read_to_string(paths.bot.join("data/runtime-status.json"))
                .ok()
                .and_then(|text| serde_json::from_str::<Value>(&text).ok());
            let connected = status
                .as_ref()
                .and_then(|value| value.get("discord"))
                .and_then(|value| value.get("connected"))
                .and_then(Value::as_bool)
                .unwrap_or(false);

            if connected {
                send(&tx, UiMessage::Toast("Bot conectado ao Discord.".into()));
                send_dashboard(&runtime, &tx);
                return;
            }

            if !is_process_running(&runtime) {
                let latest = runtime.last_log.lock().unwrap_or_else(|error| error.into_inner()).clone();
                let message = if latest.is_empty() {
                    "O processo do bot encerrou antes de conectar. Consulte Atividade.".to_string()
                } else {
                    format!("O bot encerrou antes de conectar. Último registro: {}", latest)
                };
                send(&tx, UiMessage::Toast(message));
                send_dashboard(&runtime, &tx);
                return;
            }

            if Instant::now() >= deadline {
                send(
                    &tx,
                    UiMessage::Toast(format!(
                        "O processo {pid} continua aberto, mas o Discord ainda não confirmou a conexão."
                    )),
                );
                send_dashboard(&runtime, &tx);
                return;
            }
            thread::sleep(Duration::from_millis(700));
        }
    });
}

fn stop_bot(runtime: &Runtime, tx: &Sender<UiMessage>) -> Result<(), String> {
    let mut child_guard = runtime.child.lock().unwrap_or_else(|error| error.into_inner());
    let Some(mut child) = child_guard.take() else {
        *runtime.child_stdin.lock().unwrap_or_else(|error| error.into_inner()) = None;
        return Err("O bot não foi iniciado por esta Central.".into());
    };
    if let Some(mut stdin) = runtime.child_stdin.lock().unwrap_or_else(|error| error.into_inner()).take() {
        let _ = writeln!(stdin, "shutdown");
        let _ = stdin.flush();
    }
    let deadline = Instant::now() + Duration::from_secs(22);
    while Instant::now() < deadline {
        match child.try_wait() {
            Ok(Some(_)) => {
                drop(child_guard);
                push_log(runtime, tx, "Central", "ASTHEN BOT encerrado com segurança.");
                return Ok(());
            }
            Ok(None) => thread::sleep(Duration::from_millis(200)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                drop(child_guard);
                return Err(format!("Falha ao aguardar o bot encerrar: {error}"));
            }
        }
    }
    let pid = child.id().to_string();
    let mut killer = Command::new("taskkill");
    killer.args(["/PID", &pid, "/T", "/F"]);
    hide_console(&mut killer);
    let _ = killer.status();
    let _ = child.kill();
    let _ = child.wait();
    drop(child_guard);
    push_log(runtime, tx, "Central", "Bot finalizado após exceder o limite de encerramento.");
    Err("O bot não respondeu ao encerramento e precisou ser finalizado.".into())
}

fn manifest_client() -> Result<Client, String> {
    Client::builder()
        .user_agent("ASTHEN-Central-Native/2")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| error.to_string())
}

fn fetch_manifest(url: &str) -> Result<UpdateManifest, String> {
    let client = manifest_client()?;
    let cache_bust = now_ms();
    client
        .get(format!("{url}?v={cache_bust}"))
        .header("Cache-Control", "no-cache")
        .header("Accept", "application/json")
        .send()
        .map_err(|error| {
            format!("Falha ao consultar o manifesto público: {error}")
        })?
        .error_for_status()
        .map_err(|error| format!("GitHub respondeu com erro: {error}"))?
        .json::<UpdateManifest>()
        .map_err(|error| format!("Manifesto de atualização inválido: {error}"))
}

fn validate_manifest(manifest: &UpdateManifest, app_update: bool) -> Result<(), String> {
    let version = semver::Version::parse(&manifest.version)
        .map_err(|_| "A versão publicada no manifesto é inválida.".to_string())?;
    let _ = version;
    let tag = if app_update {
        format!("central-v{}", manifest.version)
    } else {
        format!("v{}", manifest.version)
    };
    let expected_prefix = format!(
        "https://github.com/{REPOSITORY}/releases/download/{tag}/"
    );
    if !manifest.asset_url.starts_with(&expected_prefix) {
        return Err("O arquivo indicado não pertence à release oficial esperada.".into());
    }
    if manifest.sha256.len() != 64
        || !manifest.sha256.chars().all(|character| character.is_ascii_hexdigit())
    {
        return Err("O manifesto não contém um SHA-256 válido.".into());
    }
    Ok(())
}

fn check_update(current: &str, url: &str, app_update: bool) -> Result<UpdateData, String> {
    let manifest = fetch_manifest(url)?;
    validate_manifest(&manifest, app_update)?;
    let current_version = semver::Version::parse(current)
        .unwrap_or_else(|_| semver::Version::new(0, 0, 0));
    let latest_version = semver::Version::parse(&manifest.version)
        .map_err(|error| error.to_string())?;
    Ok(UpdateData {
        current: current.to_string(),
        latest: manifest.version.clone(),
        available: latest_version > current_version,
        notes: manifest.notes.clone(),
        asset_url: manifest.asset_url.clone(),
        sha256: manifest.sha256.to_lowercase(),
        release_url: manifest.release_url.clone(),
    })
}

fn check_updates(runtime: &Runtime, tx: &Sender<UiMessage>) {
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let bot_folder_ready = is_bot_folder(&paths.bot);
    let bot_version = if bot_folder_ready {
        fs::read_to_string(paths.bot.join("VERSION.txt"))
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    } else {
        None
    };
    let tx_bot = tx.clone();
    thread::spawn(move || {
        let result = match bot_version {
            Some(version) => check_update(&version, BOT_MANIFEST_URL, false),
            None => Ok(UpdateData {
                current: "—".into(),
                latest: "—".into(),
                available: false,
                notes: "Selecione a pasta do bot para verificar atualizações.".into(),
                asset_url: String::new(),
                sha256: String::new(),
                release_url: String::new(),
            }),
        };
        send(&tx_bot, UiMessage::BotUpdate(result));
    });

    let app_version = env!("CARGO_PKG_VERSION").to_string();
    let tx_app = tx.clone();
    thread::spawn(move || {
        send(
            &tx_app,
            UiMessage::AppUpdate(check_update(&app_version, APP_MANIFEST_URL, true)),
        );
    });
}

fn download_asset<F>(
    url: &str,
    expected_sha256: &str,
    label: &str,
    mut progress: F,
) -> Result<Vec<u8>, String>
where
    F: FnMut(u8),
{
    let client = Client::builder()
        .user_agent("ASTHEN-Central-Native-Updater")
        .timeout(Duration::from_secs(240))
        .build()
        .map_err(|error| error.to_string())?;
    let mut response = client
        .get(url)
        .send()
        .map_err(|error| format!("Falha ao baixar {label}: {error}"))?
        .error_for_status()
        .map_err(|error| format!("Download de {label} falhou: {error}"))?;
    let total = response.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(total.min(64 * 1024 * 1024) as usize);
    let mut buffer = [0u8; 64 * 1024];
    let mut last_update = Instant::now();
    loop {
        let amount = response.read(&mut buffer).map_err(|error| error.to_string())?;
        if amount == 0 {
            break;
        }
        bytes.extend_from_slice(&buffer[..amount]);
        if last_update.elapsed() >= Duration::from_millis(180) {
            let percent = if total > 0 {
                ((bytes.len() as u64 * 35) / total).min(35) as u8
            } else {
                18
            };
            progress(percent);
            last_update = Instant::now();
        }
    }
    progress(38);
    let actual = hex::encode(Sha256::digest(&bytes));
    if actual != expected_sha256.to_lowercase() {
        return Err(format!("A verificação SHA-256 de {label} falhou. Nenhum arquivo foi substituído."));
    }
    progress(45);
    Ok(bytes)
}

fn extract_bot_zip(bytes: &[u8], version: &str, staging: &Path) -> Result<(), String> {
    fs::create_dir_all(staging).map_err(|error| error.to_string())?;
    let mut archive = ZipArchive::new(std::io::Cursor::new(bytes))
        .map_err(|error| format!("O ZIP está inválido: {error}"))?;
    let root_expected = format!("ASTHEN-BOT-v{version}");
    let mut found_version = false;
    let mut files = 0usize;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(|error| error.to_string())?;
        let name = entry
            .enclosed_name()
            .ok_or_else(|| "O ZIP contém um caminho inseguro.".to_string())?
            .to_path_buf();
        let mut components = name.components();
        let Some(std::path::Component::Normal(root)) = components.next() else {
            return Err("O ZIP não possui uma pasta raiz válida.".into());
        };
        if root.to_string_lossy() != root_expected {
            continue;
        }
        let relative: PathBuf = components.collect();
        if relative.as_os_str().is_empty() {
            continue;
        }
        if relative.components().any(|component| {
            let name = component.as_os_str().to_string_lossy();
            [
                ".env",
                "data",
                "backups",
                "plugins",
                "logs",
                "credentials",
                "secrets",
                "node_modules",
            ]
            .iter()
            .any(|blocked| name.eq_ignore_ascii_case(blocked))
        }) || relative
            .file_name()
            .map(|name| name.to_string_lossy().eq_ignore_ascii_case("cloudflared.exe"))
            .unwrap_or(false)
        {
            continue;
        }
        if entry
            .unix_mode()
            .map(|mode| mode & 0o170000 == 0o120000)
            .unwrap_or(false)
        {
            return Err("O ZIP contém um link simbólico e foi bloqueado.".into());
        }
        let target = staging.join(&relative);
        if entry.is_dir() {
            fs::create_dir_all(&target).map_err(|error| error.to_string())?;
        } else {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let mut output = fs::File::create(&target).map_err(|error| error.to_string())?;
            std::io::copy(&mut entry, &mut output).map_err(|error| error.to_string())?;
            files += 1;
        }
    }
    let archive_version = fs::read_to_string(staging.join("VERSION.txt"))
        .unwrap_or_default()
        .trim()
        .to_string();
    if files == 0 || archive_version != version || !staging.join("src/index.js").is_file() {
        return Err("O conteúdo do ZIP não corresponde à versão publicada.".into());
    }
    Ok(())
}

fn install_bot_update(runtime: &Arc<Runtime>, tx: &Sender<UiMessage>) -> Result<String, String> {
    if is_process_running(runtime) {
        return Err("Pare o bot antes de instalar a atualização.".into());
    }
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    if !is_bot_folder(&paths.bot) {
        return Err("Selecione a pasta do bot antes de atualizar.".into());
    }

    let current = fs::read_to_string(paths.bot.join("VERSION.txt"))
        .unwrap_or_else(|_| "0.0.0".into())
        .trim()
        .to_string();
    let update = check_update(&current, BOT_MANIFEST_URL, false)?;
    if !update.available {
        return Err("O ASTHEN BOT já está na versão mais recente.".into());
    }

    send(
        tx,
        UiMessage::Progress {
            message: "Baixando pacote do bot...".into(),
            percent: 0,
            visible: true,
        },
    );
    let bytes = download_asset(&update.asset_url, &update.sha256, "ASTHEN BOT", |percent| {
        send(
            tx,
            UiMessage::Progress {
                message: "Baixando e verificando o pacote...".into(),
                percent: percent.min(40) as i32,
                visible: true,
            },
        );
    })?;
    let version = update.latest.clone();
    let staging = paths
        .home
        .join("updates")
        .join(format!("bot-{version}-stage"));
    let _ = fs::remove_dir_all(&staging);
    send(
        tx,
        UiMessage::Progress {
            message: "Validando arquivos do ZIP...".into(),
            percent: 48,
            visible: true,
        },
    );
    extract_bot_zip(&bytes, &version, &staging)?;

    let resources = bundled_resources()
        .ok_or_else(|| "Os recursos da Central não foram encontrados.".to_string())?;
    let bundled = resources.join("bot");
    if !bundled.join("node.exe").is_file() || !bundled.join("npm/bin/npm-cli.js").is_file() {
        return Err("Esta Central não contém o runtime local necessário para atualizar o bot.".into());
    }

    send(
        tx,
        UiMessage::Progress {
            message: "Conferindo dependências da versão baixada...".into(),
            percent: 56,
            visible: true,
        },
    );
    let previous_lock = fs::read(paths.bot.join("package-lock.json")).ok();
    let next_lock = fs::read(staging.join("package-lock.json")).ok();
    if previous_lock.is_some()
        && previous_lock == next_lock
        && has_required_node_modules(&paths.bot)
    {
        let previous_modules = paths.bot.join("node_modules");
        copy_directory(&previous_modules, &staging.join("node_modules"), false, &mut || {})?;
    }

    send(
        tx,
        UiMessage::Progress {
            message: "Preparando Node.js e dependências...".into(),
            percent: 62,
            visible: true,
        },
    );
    prepare_runtime_dependencies(&bundled, &staging, |percent| {
        let progress = 62 + ((percent as i32 * 24) / 100);
        send(
            tx,
            UiMessage::Progress {
                message: "Preparando dependências da versão baixada...".into(),
                percent: progress,
                visible: true,
            },
        );
    })?;

    send(
        tx,
        UiMessage::Progress {
            message: "Fazendo backup da instalação atual...".into(),
            percent: 89,
            visible: true,
        },
    );
    let backup = paths
        .bot
        .join("backups")
        .join("updates")
        .join(format!("bot-{current}-{}", now_ms()));
    copy_directory(&paths.bot, &backup, true, &mut || {})?;

    remove_managed_bot_files(&paths.bot)?;
    if let Err(error) = copy_directory(&staging, &paths.bot, true, &mut || {}) {
        let _ = remove_managed_bot_files(&paths.bot);
        let _ = copy_directory(&backup, &paths.bot, true, &mut || {});
        return Err(format!(
            "A cópia falhou e os arquivos anteriores foram restaurados: {error}"
        ));
    }

    ensure_default_env(&paths.bot)?;
    fs::create_dir_all(paths.bot.join("data")).map_err(|error| error.to_string())?;
    fs::create_dir_all(paths.bot.join("backups")).map_err(|error| error.to_string())?;
    save_bot_link(&paths)?;
    let _ = fs::remove_dir_all(staging);

    send(
        tx,
        UiMessage::Progress {
            message: "Bot atualizado e pronto para iniciar.".into(),
            percent: 100,
            visible: true,
        },
    );
    push_log(
        runtime,
        tx,
        "Central",
        &format!("ASTHEN BOT {version} instalado; dependências verificadas e backup preservado."),
    );
    Ok(version)
}

fn install_app_update(runtime: &Arc<Runtime>, tx: &Sender<UiMessage>) -> Result<(), String> {
    let current = env!("CARGO_PKG_VERSION");
    let update = check_update(current, APP_MANIFEST_URL, true)?;
    if !update.available {
        return Err("A ASTHEN Central já está na versão mais recente.".into());
    }
    send(
        tx,
        UiMessage::Progress {
            message: "Baixando o instalador da Central...".into(),
            percent: 0,
            visible: true,
        },
    );
    let bytes = download_asset(&update.asset_url, &update.sha256, "ASTHEN Central", |percent| {
        send(
            tx,
            UiMessage::Progress {
                message: "Baixando instalador...".into(),
                percent: percent.min(45) as i32,
                visible: true,
            },
        );
    })?;
    let installer = std::env::temp_dir().join(format!(
        "ASTHEN-CENTRAL-{}-setup.exe",
        update.latest
    ));
    fs::write(&installer, bytes).map_err(|error| error.to_string())?;

    // The helper waits for this native process to exit before NSIS replaces its files.
    let script = std::env::temp_dir().join("asthen-central-updater.ps1");
    let pid = std::process::id();
    let escaped_installer = installer.to_string_lossy().replace('\'', "''");
    let escaped_script = script.to_string_lossy().replace('\'', "''");
    let script_body = format!(
        "$targetPid = {pid}\nwhile (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) {{ Start-Sleep -Milliseconds 250 }}\nStart-Process -FilePath '{escaped_installer}' -ArgumentList '/S' -Wait\nRemove-Item -LiteralPath '{escaped_installer}' -Force -ErrorAction SilentlyContinue\nRemove-Item -LiteralPath '{escaped_script}' -Force -ErrorAction SilentlyContinue\n"
    );
    fs::write(&script, script_body).map_err(|error| error.to_string())?;
    let mut command = Command::new("powershell.exe");
    command.args([
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        script.to_string_lossy().as_ref(),
    ]);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    hide_console(&mut command);
    command.spawn().map_err(|error| {
        format!("Não foi possível iniciar o instalador: {error}")
    })?;
    runtime.preserve_bot_on_exit.store(true, Ordering::SeqCst);
    send(
        tx,
        UiMessage::Progress {
            message: "Fechando a Central para concluir a instalação...".into(),
            percent: 100,
            visible: true,
        },
    );
    send(tx, UiMessage::Quit { preserve_bot: true });
    Ok(())
}

fn open_folder(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|error| error.to_string())?;
    let mut command = Command::new("explorer.exe");
    command.arg(path);
    hide_console(&mut command);
    command.spawn().map(|_| ()).map_err(|error| error.to_string())
}

fn open_env(runtime: &Runtime) -> Result<(), String> {
    let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    let file = paths.bot.join(".env");
    if !file.is_file() {
        return Err("O arquivo .env não foi encontrado na pasta do bot.".into());
    }
    let mut command = Command::new("notepad.exe");
    command.arg(file);
    hide_console(&mut command);
    command.spawn().map(|_| ()).map_err(|error| error.to_string())
}

fn choose_folder_path() -> Option<PathBuf> {
    rfd::FileDialog::new()
        .set_title("Selecione a pasta do ASTHEN BOT")
        .pick_folder()
}

fn attach_bot_folder(runtime: &Runtime, tx: &Sender<UiMessage>, folder: PathBuf) -> Result<(), String> {
    if !is_bot_folder(&folder) {
        return Err("Selecione a pasta raiz que contém INICIAR.bat e src/index.js.".into());
    }
    if is_process_running(runtime) {
        return Err("Pare o bot antes de trocar a pasta vinculada.".into());
    }

    let paths = {
        let mut paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner());
        paths.bot = folder;
        save_bot_link(&paths)?;
        paths.clone()
    };

    let resources = bundled_resources()
        .ok_or_else(|| "O runtime local não foi incluído nesta instalação da Central.".to_string())?;
    sync_bot_bundle(&resources, &paths, |percent| {
        send(
            tx,
            UiMessage::Progress {
                message: "Preparando a pasta escolhida · copiando runtime...".into(),
                percent: percent as i32,
                visible: true,
            },
        );
    })?;
    ensure_default_env(&paths.bot)?;
    save_bot_link(&paths)?;
    push_log(runtime, tx, "Central", "Pasta do ASTHEN BOT preparada e vinculada.");
    send_settings(runtime, tx);
    send_dashboard(runtime, tx);
    Ok(())
}

fn perform_initial_setup(runtime: Arc<Runtime>, tx: Sender<UiMessage>) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        send(
            &tx,
            UiMessage::Progress {
                message: "Preparando o runtime local...".into(),
                percent: 3,
                visible: true,
            },
        );
        let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
        if let Err(error) = fs::create_dir_all(&paths.home) {
            send(&tx, UiMessage::Toast(format!("Não foi possível preparar a pasta local: {error}")));
            send(&tx, UiMessage::Busy(false));
            return;
        }
        if let Some(resources) = bundled_resources() {
            let result = sync_bot_bundle(&resources, &paths, |percent| {
                send(
                    &tx,
                    UiMessage::Progress {
                        message: "Copiando bot, Node.js e dependências locais...".into(),
                        percent: percent as i32,
                        visible: true,
                    },
                );
            });
            if let Err(error) = result {
                push_log(&runtime, &tx, "Central", &format!("Runtime não preparado: {error}"));
            }
        } else {
            push_log(&runtime, &tx, "Central", "Runtime empacotado não encontrado; usando a pasta já vinculada.");
        }
        if is_bot_folder(&paths.bot) {
            if let Err(error) = ensure_default_env(&paths.bot) {
                send(&tx, UiMessage::Toast(error));
            }
            let _ = save_bot_link(&paths);
        }
        load_recent_logs(&runtime);
        send(&tx, UiMessage::Progress {
            message: "Central pronta.".into(),
            percent: 100,
            visible: false,
        });
        send(&tx, UiMessage::Busy(false));
        send_settings(&runtime, &tx);
        send_dashboard(&runtime, &tx);
    })
}

fn start_status_worker(runtime: Arc<Runtime>, tx: Sender<UiMessage>) {
    thread::spawn(move || {
        let mut last_settings = Instant::now() - Duration::from_secs(30);
        while !runtime.shutting_down.load(Ordering::SeqCst) {
            if !runtime.refreshing.swap(true, Ordering::SeqCst) {
                let snapshot = get_dashboard(&runtime);
                send(&tx, UiMessage::Dashboard(snapshot));
                if last_settings.elapsed() >= Duration::from_secs(20) {
                    send_settings(&runtime, &tx);
                    last_settings = Instant::now();
                }
                runtime.refreshing.store(false, Ordering::SeqCst);
            }
            thread::sleep(Duration::from_secs(5));
        }
    });
}

fn start_update_worker(runtime: Arc<Runtime>, tx: Sender<UiMessage>) {
    thread::spawn(move || {
        while !runtime.shutting_down.load(Ordering::SeqCst) {
            check_updates(&runtime, &tx);
            for _ in 0..300 {
                if runtime.shutting_down.load(Ordering::SeqCst) {
                    return;
                }
                thread::sleep(Duration::from_secs(1));
            }
        }
    });
}

fn shared(value: impl AsRef<str>) -> SharedString {
    SharedString::from(value.as_ref())
}

fn apply_dashboard(ui: &MainWindow, data: DashboardData) {
    ui.set_bot_running(data.bot_running);
    ui.set_local_control(data.local_control);
    ui.set_bot_version(shared(data.bot_version));
    ui.set_bot_state(shared(data.bot_state));
    ui.set_bot_description(shared(data.bot_description));
    ui.set_folder_path(shared(data.folder_path));
    ui.set_discord_state(shared(data.discord_state));
    ui.set_discord_detail(shared(data.discord_detail));
    ui.set_discord_online(data.discord_online);
    ui.set_minecraft_state(shared(data.minecraft_state));
    ui.set_minecraft_detail(shared(data.minecraft_detail));
    ui.set_minecraft_online(data.minecraft_online);
    ui.set_supabase_state(shared(data.supabase_state));
    ui.set_supabase_detail(shared(data.supabase_detail));
    ui.set_supabase_online(data.supabase_online);
    ui.set_memory_value(shared(data.memory_value));
    ui.set_cpu_value(shared(data.cpu_value));
    ui.set_pending_value(shared(data.pending_value));
    ui.set_server_value(shared(data.server_value));
    ui.set_runtime_line(shared(data.runtime_line));
    ui.set_recent_activity(shared(data.recent_activity));
}

fn apply_settings(ui: &MainWindow, data: SettingsData) {
    ui.set_env_file_state(shared(data.env_file_state));
    ui.set_env_path(shared(data.env_path));
    ui.set_env_file_ready(data.env_file_ready);
    ui.set_env_discord_state(shared(data.env_discord_state));
    ui.set_env_discord_ready(data.env_discord_ready);
    ui.set_env_supabase_state(shared(data.env_supabase_state));
    ui.set_env_supabase_ready(data.env_supabase_ready);
    ui.set_env_bridge_state(shared(data.env_bridge_state));
    ui.set_env_bridge_ready(data.env_bridge_ready);
    ui.set_autostart_enabled(data.autostart_enabled);
    ui.set_folder_path(shared(data.folder_path));
}

fn apply_bot_update(ui: &MainWindow, result: Result<UpdateData, String>) {
    match result {
        Ok(update) => {
            ui.set_update_bot_current(shared(update.current));
            ui.set_update_bot_latest(shared(update.latest));
            ui.set_update_bot_available(update.available);
            ui.set_update_bot_notes(shared(if update.notes.is_empty() {
                if update.available {
                    "Nova versão pronta para instalar.".into()
                } else {
                    "Bot já está atualizado.".into()
                }
            } else {
                update.notes
            }));
            ui.set_update_status(shared("Verificação concluída"));
        }
        Err(error) => {
            ui.set_update_bot_notes(shared(format!("Não foi possível consultar agora: {error}")));
            ui.set_update_status(shared("GitHub indisponível"));
        }
    }
}

fn apply_app_update(ui: &MainWindow, result: Result<UpdateData, String>) {
    match result {
        Ok(update) => {
            ui.set_update_app_current(shared(update.current));
            ui.set_update_app_latest(shared(update.latest));
            ui.set_update_app_available(update.available);
            ui.set_update_app_notes(shared(if update.notes.is_empty() {
                if update.available {
                    "Nova versão da Central pronta para instalar.".into()
                } else {
                    "Central já está atualizada.".into()
                }
            } else {
                update.notes
            }));
        }
        Err(error) => {
            ui.set_update_app_notes(shared(format!("Não foi possível consultar agora: {error}")));
        }
    }
}

fn render_activity(logs: &VecDeque<String>) -> String {
    if logs.is_empty() {
        return "Nenhum evento registrado.".into();
    }
    logs.iter().rev().take(80).cloned().collect::<Vec<_>>().join("\n")
}


#[cfg(windows)]
fn encode_glass_backdrop(snapshot: &slint::SharedPixelBuffer<slint::Rgba8Pixel>) -> Result<String, String> {
    let source_width = snapshot.width();
    let source_height = snapshot.height();
    if source_width == 0 || source_height == 0 {
        return Err("Captura vazia.".into());
    }

    // Meia resolução reduz o tráfego IPC e o trabalho da GPU em máquinas antigas.
    let width = (source_width / 2).max(1);
    let height = (source_height / 2).max(1);
    let pixels = snapshot.as_slice();
    let mut rgba = vec![0u8; (width * height * 4) as usize];

    for y in 0..height {
        for x in 0..width {
            let sx = x * 2;
            let sy = y * 2;
            let x1 = (sx + 1).min(source_width - 1);
            let y1 = (sy + 1).min(source_height - 1);
            let p0 = &pixels[(sy * source_width + sx) as usize];
            let p1 = &pixels[(sy * source_width + x1) as usize];
            let p2 = &pixels[(y1 * source_width + sx) as usize];
            let p3 = &pixels[(y1 * source_width + x1) as usize];
            let dst = ((y * width + x) * 4) as usize;
            rgba[dst] = ((p0.r as u16 + p1.r as u16 + p2.r as u16 + p3.r as u16) / 4) as u8;
            rgba[dst + 1] = ((p0.g as u16 + p1.g as u16 + p2.g as u16 + p3.g as u16) / 4) as u8;
            rgba[dst + 2] = ((p0.b as u16 + p1.b as u16 + p2.b as u16 + p3.b as u16) / 4) as u8;
            rgba[dst + 3] = ((p0.a as u16 + p1.a as u16 + p2.a as u16 + p3.a as u16) / 4) as u8;
        }
    }

    let mut png_bytes = Vec::with_capacity(rgba.len() / 3);
    {
        let mut encoder = png::Encoder::new(&mut png_bytes, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
        writer.write_image_data(&rgba).map_err(|error| error.to_string())?;
    }
    Ok(BASE64.encode(png_bytes))
}

#[cfg(windows)]
fn decode_glass_overlay(bytes: &[u8]) -> Result<slint::Image, String> {
    let decoder = png::Decoder::new(Cursor::new(bytes));
    let mut reader = decoder.read_info().map_err(|error| error.to_string())?;
    let mut rgba = vec![0; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut rgba).map_err(|error| error.to_string())?;
    if frame.color_type != png::ColorType::Rgba || frame.bit_depth != png::BitDepth::Eight {
        return Err("A camada WebGL retornou um PNG incompatível.".into());
    }
    let pixels = slint::SharedPixelBuffer::<slint::Rgba8Pixel>::clone_from_slice(
        &rgba[..frame.buffer_size()],
        frame.width,
        frame.height,
    );
    Ok(slint::Image::from_rgba8(pixels))
}

#[cfg(windows)]
fn create_glass_webview(
    window: &slint::Window,
    tx: &Sender<UiMessage>,
    ready: Arc<AtomicBool>,
) -> Result<WebView, String> {
    let tx_ipc = tx.clone();
    let ready_ipc = ready.clone();
    let handle = window.window_handle();
    WebViewBuilder::new()
        .with_html(include_str!("../../glass-engine.html"))
        .with_bounds(Rect {
            position: LogicalPosition::new(0, 0).into(),
            size: LogicalSize::new(2, 2).into(),
        })
        .with_transparent(true)
        .with_visible(true)
        .with_focused(false)
        .with_ipc_handler(move |request| {
            let body = request.body();
            match body.as_str() {
                "GLASS_READY" => {
                    ready_ipc.store(true, Ordering::SeqCst);
                    send(&tx_ipc, UiMessage::GlassReady);
                }
                "GLASS_UNSUPPORTED" => {
                    ready_ipc.store(false, Ordering::SeqCst);
                    send(&tx_ipc, UiMessage::GlassDisabled);
                }
                _ => {
                    if let Some(encoded) = body.strip_prefix("FRAME:") {
                        if encoded.len() <= 1_500_000 {
                            if let Ok(bytes) = BASE64.decode(encoded) {
                                send(&tx_ipc, UiMessage::GlassFrame(bytes));
                            }
                        }
                    }
                }
            }
        })
        .build_as_child(&handle)
        .map_err(|error| format!("WebGL2 indisponível: {error}"))
}

fn run_ui() -> Result<(), String> {
    let paths = runtime_paths();
    fs::create_dir_all(&paths.home).map_err(|error| error.to_string())?;
    fs::create_dir_all(&paths.logs).map_err(|error| error.to_string())?;
    let runtime = Arc::new(Runtime {
        paths: Mutex::new(paths),
        child: Mutex::new(None),
        child_stdin: Mutex::new(None),
        logs: Mutex::new(VecDeque::new()),
        last_log: Mutex::new(String::new()),
        refreshing: AtomicBool::new(false),
        shutting_down: AtomicBool::new(false),
        preserve_bot_on_exit: AtomicBool::new(false),
    });
    let (tx, rx): (Sender<UiMessage>, Receiver<UiMessage>) = mpsc::channel();

    let initial_paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
    if let Err(error) = initialize_default_autostart(&initial_paths) {
        push_log(&runtime, &tx, "Central", &format!("Inicialização automática não configurada: {error}"));
    }

    let ui = MainWindow::new().map_err(|error| error.to_string())?;
    ui.set_app_version(shared(env!("CARGO_PKG_VERSION")));
    ui.set_bot_state(shared("PREPARANDO"));
    ui.set_bot_description(shared("Preparando os arquivos locais..."));
    ui.set_bot_running(false);
    ui.set_busy(true);

    let tray = TrayIcon::new().map_err(|error| format!("Não foi possível criar a bandeja nativa: {error}"))?;
    let ui_weak = ui.as_weak();
    tray.on_show_window(move || {
        if let Some(ui) = ui_weak.upgrade() {
            let _ = ui.show();
        }
    });

    let runtime_start = runtime.clone();
    let tx_start = tx.clone();
    ui.on_start_bot(move || {
        let runtime = runtime_start.clone();
        let tx = tx_start.clone();
        send(&tx, UiMessage::Busy(true));
        thread::spawn(move || {
            match start_bot(&runtime, &tx) {
                Ok(pid) => {
                    send(&tx, UiMessage::Toast("Conectando ao Discord...".into()));
                    watch_bot_connection(runtime.clone(), tx.clone(), pid);
                }
                Err(error) => send(&tx, UiMessage::Toast(error)),
            }
            send(&tx, UiMessage::Busy(false));
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_stop = runtime.clone();
    let tx_stop = tx.clone();
    ui.on_stop_bot(move || {
        let runtime = runtime_stop.clone();
        let tx = tx_stop.clone();
        send(&tx, UiMessage::Busy(true));
        thread::spawn(move || {
            if let Err(error) = stop_bot(&runtime, &tx) {
                send(&tx, UiMessage::Toast(error));
            }
            send(&tx, UiMessage::Busy(false));
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_restart = runtime.clone();
    let tx_restart = tx.clone();
    ui.on_restart_bot(move || {
        let runtime = runtime_restart.clone();
        let tx = tx_restart.clone();
        send(&tx, UiMessage::Busy(true));
        thread::spawn(move || {
            if is_process_running(&runtime) {
                if let Err(error) = stop_bot(&runtime, &tx) {
                    send(&tx, UiMessage::Toast(error));
                    send(&tx, UiMessage::Busy(false));
                    return;
                }
                thread::sleep(Duration::from_millis(500));
            }
            match start_bot(&runtime, &tx) {
                Ok(pid) => {
                    send(&tx, UiMessage::Toast("Reconectando ao Discord...".into()));
                    watch_bot_connection(runtime.clone(), tx.clone(), pid);
                }
                Err(error) => send(&tx, UiMessage::Toast(error)),
            }
            send(&tx, UiMessage::Busy(false));
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_folder = runtime.clone();
    let tx_folder = tx.clone();
    ui.on_choose_folder(move || {
        let Some(folder) = choose_folder_path() else { return; };
        let runtime = runtime_folder.clone();
        let tx = tx_folder.clone();
        send(&tx, UiMessage::Busy(true));
        send(&tx, UiMessage::Progress {
            message: "Preparando a pasta escolhida...".into(),
            percent: 2,
            visible: true,
        });
        thread::spawn(move || {
            if let Err(error) = attach_bot_folder(&runtime, &tx, folder) {
                send(&tx, UiMessage::Toast(error));
                send(&tx, UiMessage::Progress {
                    message: "Não foi possível preparar essa pasta.".into(),
                    percent: 0,
                    visible: false,
                });
            }
            send(&tx, UiMessage::Busy(false));
            send_settings(&runtime, &tx);
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_open_bot = runtime.clone();
    let tx_open_bot = tx.clone();
    ui.on_open_bot_folder(move || {
        let paths = runtime_open_bot.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
        if let Err(error) = open_folder(&paths.bot) {
            send(&tx_open_bot, UiMessage::Toast(error));
        }
    });

    let runtime_open_data = runtime.clone();
    let tx_open_data = tx.clone();
    ui.on_open_data_folder(move || {
        let paths = runtime_open_data.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
        if let Err(error) = open_folder(&paths.bot.join("data")) {
            send(&tx_open_data, UiMessage::Toast(error));
        }
    });

    let runtime_open_env = runtime.clone();
    let tx_open_env = tx.clone();
    ui.on_open_env(move || {
        if let Err(error) = open_env(&runtime_open_env) {
            send(&tx_open_env, UiMessage::Toast(error));
        }
    });

    let tx_refresh = tx.clone();
    let runtime_refresh = runtime.clone();
    ui.on_refresh_updates(move || {
        check_updates(&runtime_refresh, &tx_refresh);
        send(&tx_refresh, UiMessage::UpdateCheckFinished(now_label()));
    });

    let runtime_install_bot = runtime.clone();
    let tx_install_bot = tx.clone();
    ui.on_install_bot_update(move || {
        let runtime = runtime_install_bot.clone();
        let tx = tx_install_bot.clone();
        send(&tx, UiMessage::Busy(true));
        thread::spawn(move || {
            match install_bot_update(&runtime, &tx) {
                Ok(version) => {
                    send(&tx, UiMessage::Toast(format!("ASTHEN BOT {version} atualizado e pronto para iniciar.")));
                    send_dashboard(&runtime, &tx);
                    send_settings(&runtime, &tx);
                }
                Err(error) => {
                    send(&tx, UiMessage::Toast(error));
                    send(&tx, UiMessage::Progress {
                        message: "A atualização não foi concluída.".into(),
                        percent: 0,
                        visible: false,
                    });
                }
            }
            send(&tx, UiMessage::Busy(false));
            check_updates(&runtime, &tx);
        });
    });

    let runtime_install_app = runtime.clone();
    let tx_install_app = tx.clone();
    ui.on_install_app_update(move || {
        let runtime = runtime_install_app.clone();
        let tx = tx_install_app.clone();
        send(&tx, UiMessage::Busy(true));
        thread::spawn(move || {
            if let Err(error) = install_app_update(&runtime, &tx) {
                send(&tx, UiMessage::Toast(error));
                send(&tx, UiMessage::Busy(false));
            }
        });
    });

    let runtime_autostart = runtime.clone();
    let tx_autostart = tx.clone();
    ui.on_toggle_autostart(move |enabled| {
        match set_autostart(enabled) {
            Ok(value) => {
                send(
                    &tx_autostart,
                    UiMessage::Toast(if value {
                        "Inicialização com o Windows ativada.".into()
                    } else {
                        "Inicialização com o Windows desativada.".into()
                    }),
                );
            }
            Err(error) => {
                send(&tx_autostart, UiMessage::Toast(error));
                send_settings(&runtime_autostart, &tx_autostart);
            }
        }
    });

    let runtime_plugins = runtime.clone();
    let tx_plugins = tx.clone();
    ui.on_open_plugins(move || {
        let paths = runtime_plugins.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
        if let Err(error) = open_folder(&paths.bot.join("data/plugins")) {
            send(&tx_plugins, UiMessage::Toast(error));
        }
    });

    let runtime_quit = runtime.clone();
    let tx_quit = tx.clone();
    ui.on_quit_app(move || {
        runtime_quit.shutting_down.store(true, Ordering::SeqCst);
        let runtime = runtime_quit.clone();
        let tx = tx_quit.clone();
        thread::spawn(move || {
            let _ = stop_bot(&runtime, &tx);
            send(&tx, UiMessage::Quit { preserve_bot: false });
        });
    });

    let runtime_tray_start = runtime.clone();
    let tx_tray_start2 = tx.clone();
    tray.on_start_bot(move || {
        let runtime = runtime_tray_start.clone();
        let tx = tx_tray_start2.clone();
        thread::spawn(move || {
            match start_bot(&runtime, &tx) {
                Ok(pid) => {
                    send(&tx, UiMessage::Toast("Conectando ao Discord...".into()));
                    watch_bot_connection(runtime.clone(), tx.clone(), pid);
                }
                Err(error) => send(&tx, UiMessage::Toast(error)),
            }
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_tray_stop = runtime.clone();
    let tx_tray_stop = tx.clone();
    tray.on_stop_bot(move || {
        let runtime = runtime_tray_stop.clone();
        let tx = tx_tray_stop.clone();
        thread::spawn(move || {
            if let Err(error) = stop_bot(&runtime, &tx) {
                send(&tx, UiMessage::Toast(error));
            }
            send_dashboard(&runtime, &tx);
        });
    });

    let runtime_tray_quit = runtime.clone();
    let tx_tray_quit = tx.clone();
    tray.on_quit_app(move || {
        let runtime = runtime_tray_quit.clone();
        let tx = tx_tray_quit.clone();
        thread::spawn(move || {
            let _ = stop_bot(&runtime, &tx);
            send(&tx, UiMessage::Quit { preserve_bot: false });
        });
    });

    let runtime_navigate = runtime.clone();
    let ui_weak_navigate = ui.as_weak();
    ui.on_navigate(move |page| {
        if page == 2 {
            if let Some(ui) = ui_weak_navigate.upgrade() {
                let logs = runtime_navigate.logs.lock().unwrap_or_else(|error| error.into_inner());
                ui.set_activity_log(shared(render_activity(&logs)));
            }
        }
    });

    let ui_weak = ui.as_weak();
    let runtime_timer = runtime.clone();
    let timer = Timer::default();
    #[cfg(windows)]
    let glass_timer = Timer::default();

    #[cfg(windows)]
    {
        let glass_host: Rc<RefCell<Option<WebView>>> = Rc::new(RefCell::new(None));
        let glass_ready = Arc::new(AtomicBool::new(false));
        let init_attempted = Rc::new(Cell::new(false));
        let last_page = Rc::new(Cell::new(-1));
        let ui_weak_glass = ui.as_weak();
        let tx_glass = tx.clone();
        let host_glass = glass_host.clone();
        let ready_glass = glass_ready.clone();
        let attempted_glass = init_attempted.clone();
        let page_glass = last_page.clone();
        let mut last_capture = Instant::now() - Duration::from_secs(10);

        glass_timer.start(TimerMode::Repeated, Duration::from_millis(500), move || {
            let Some(ui) = ui_weak_glass.upgrade() else { return; };
            let window = ui.window();
            if !window.is_visible() {
                return;
            }

            if host_glass.borrow().is_none() && !attempted_glass.get() {
                attempted_glass.set(true);
                match create_glass_webview(&window, &tx_glass, ready_glass.clone()) {
                    Ok(webview) => {
                        *host_glass.borrow_mut() = Some(webview);
                    }
                    Err(_) => {
                        ready_glass.store(false, Ordering::SeqCst);
                        send(&tx_glass, UiMessage::GlassDisabled);
                    }
                }
            }

            let page = ui.get_page();
            if page != 0 {
                if page_glass.get() == 0 {
                    ui.set_glass_overlay(slint::Image::default());
                }
                page_glass.set(page);
                return;
            }
            page_glass.set(0);

            if !ready_glass.load(Ordering::SeqCst)
                || last_capture.elapsed() < Duration::from_millis(3500)
            {
                return;
            }

            last_capture = Instant::now();
            let previous_overlay = ui.get_glass_overlay();
            ui.set_glass_overlay(slint::Image::default());
            let snapshot = window.take_snapshot();
            ui.set_glass_overlay(previous_overlay);

            let Ok(snapshot) = snapshot else { return; };
            let Ok(backdrop) = encode_glass_backdrop(&snapshot) else { return; };
            let source = format!("data:image/png;base64,{backdrop}");
            let script = format!(
                "window.renderGlass({},{page});",
                serde_json::to_string(&source).unwrap_or_else(|_| "\"\"".into())
            );

            if let Some(webview) = host_glass.borrow().as_ref() {
                if webview.evaluate_script(&script).is_err() {
                    ready_glass.store(false, Ordering::SeqCst);
                    ui.set_glass_overlay(slint::Image::default());
                }
            }
        });
    }

    timer.start(TimerMode::Repeated, Duration::from_millis(200), move || {
        let Some(ui) = ui_weak.upgrade() else {
            return;
        };
        while let Ok(message) = rx.try_recv() {
            match message {
                UiMessage::Dashboard(data) => apply_dashboard(&ui, data),
                UiMessage::Settings(data) => apply_settings(&ui, data),
                UiMessage::Log(_line) => {
                    let logs = runtime_timer.logs.lock().unwrap_or_else(|error| error.into_inner());
                    ui.set_activity_log(shared(render_activity(&logs)));
                    ui.set_recent_activity(shared(logs.back().cloned().unwrap_or_default()));
                }
                UiMessage::Toast(message) => {
                    ui.set_toast_message(shared(message.clone()));
                    ui.set_toast_visible(true);
                    let weak = ui.as_weak();
                    slint::Timer::single_shot(Duration::from_secs(4), move || {
                        if let Some(ui) = weak.upgrade() {
                            if ui.get_toast_message().to_string() == message {
                                ui.set_toast_visible(false);
                            }
                        }
                    });
                }
                UiMessage::Busy(busy) => ui.set_busy(busy),
                UiMessage::Progress {
                    message,
                    percent,
                    visible,
                } => {
                    ui.set_operation_message(shared(message));
                    ui.set_operation_progress(percent.clamp(0, 100));
                    ui.set_operation_visible(visible);
                }
                UiMessage::BotUpdate(result) => apply_bot_update(&ui, result),
                UiMessage::AppUpdate(result) => apply_app_update(&ui, result),
                UiMessage::UpdateCheckFinished(label) => {
                    ui.set_update_status(shared(format!("Verificado às {label}")));
                }
                #[cfg(windows)]
                UiMessage::GlassReady => {}
                #[cfg(windows)]
                UiMessage::GlassDisabled => {
                    ui.set_glass_overlay(slint::Image::default());
                }
                #[cfg(windows)]
                UiMessage::GlassFrame(bytes) => {
                    if let Ok(image) = decode_glass_overlay(&bytes) {
                        ui.set_glass_overlay(image);
                    }
                }
                UiMessage::Quit { preserve_bot } => {
                    runtime_timer.preserve_bot_on_exit.store(preserve_bot, Ordering::SeqCst);
                    runtime_timer.shutting_down.store(true, Ordering::SeqCst);
                    slint::quit_event_loop().ok();
                }
            }
        }
    });

    let logs = runtime.logs.lock().unwrap_or_else(|error| error.into_inner()).clone();
    ui.set_activity_log(shared(render_activity(&logs)));
    ui.set_folder_path(shared({
        let paths = runtime.paths.lock().unwrap_or_else(|error| error.into_inner()).clone();
        paths.bot.to_string_lossy().to_string()
    }));

    let start_hidden = std::env::args().any(|argument| argument == "--autostart");
    if start_hidden {
        let ui_weak = ui.as_weak();
        slint::Timer::single_shot(Duration::from_millis(300), move || {
            if let Some(ui) = ui_weak.upgrade() {
                let _ = ui.hide();
            }
        });
    } else {
        ui.show().map_err(|error| error.to_string())?;
    }
    // SystemTrayIcon is registered automatically when Slint's event loop starts.

    let setup_worker = perform_initial_setup(runtime.clone(), tx.clone());
    start_status_worker(runtime.clone(), tx.clone());
    start_update_worker(runtime.clone(), tx.clone());

    if start_hidden {
        let runtime = runtime.clone();
        let tx = tx.clone();
        thread::spawn(move || {
            let _ = setup_worker.join();
            match start_bot(&runtime, &tx) {
                Ok(pid) => watch_bot_connection(runtime.clone(), tx.clone(), pid),
                Err(error) => send(&tx, UiMessage::Toast(error)),
            }
            send_dashboard(&runtime, &tx);
        });
    } else {
        drop(setup_worker);
    }

    ui.window().on_close_requested(|| slint::CloseRequestResponse::HideWindow);
    let result = ui.run().map_err(|error| error.to_string());

    runtime.shutting_down.store(true, Ordering::SeqCst);
    if !runtime.preserve_bot_on_exit.load(Ordering::SeqCst) {
        let _ = stop_bot(&runtime, &tx);
    }
    result
}

fn main() {
    if let Err(error) = run_ui() {
        eprintln!("[ASTHEN Central] {error}");
    }
}
