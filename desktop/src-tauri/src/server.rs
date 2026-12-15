use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct ServerConfig {
    pub dir: String,
    pub jar: String,
    pub java: String,
    pub xms: String,
    pub xmx: String,
}

impl Default for ServerConfig {
    fn default() -> Self {
        let documents = std::env::var_os("USERPROFILE")
            .map(PathBuf::from)
            .map(|home| home.join("Documents").join("MinecraftServer"))
            .unwrap_or_else(|| PathBuf::from("MinecraftServer"));
        Self {
            dir: documents.to_string_lossy().to_string(),
            jar: "paper.jar".into(),
            java: "java".into(),
            xms: "2G".into(),
            xmx: "4G".into(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct ServerSnapshot {
    pub config: ServerConfig,
    pub running: bool,
    pub state: String,
    pub uptime: String,
    pub players: String,
    pub player_names: String,
    pub logs: Vec<String>,
}

struct ServerState {
    config: ServerConfig,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    started_at: Option<Instant>,
    logs: VecDeque<String>,
    online_players: String,
    player_names: String,
}

#[derive(Clone)]
pub struct ServerManager {
    config_path: PathBuf,
    state: Arc<Mutex<ServerState>>,
}

impl ServerManager {
    pub fn new() -> Self {
        let root = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
            .unwrap_or_else(std::env::temp_dir)
            .join("br.com.asthen.central");
        let config_path = root.join("server-config.json");
        let config = fs::read_to_string(&config_path)
            .ok()
            .and_then(|text| serde_json::from_str::<ServerConfig>(&text).ok())
            .unwrap_or_default();
        Self {
            config_path,
            state: Arc::new(Mutex::new(ServerState {
                config,
                child: None,
                stdin: None,
                started_at: None,
                logs: VecDeque::with_capacity(300),
                online_players: "—".into(),
                player_names: "Nenhum jogador online".into(),
            })),
        }
    }

    pub fn config(&self) -> ServerConfig {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).config.clone()
    }

    pub fn save_config(&self, config: ServerConfig) -> Result<ServerConfig, String> {
        validate_config(&config)?;
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if is_child_running(&mut state) {
            return Err("Pare o servidor antes de alterar a configuração.".into());
        }
        if let Some(parent) = self.config_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("Não foi possível criar a pasta de configuração: {e}"))?;
        }
        let json = serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?;
        let temp = self.config_path.with_extension("json.tmp");
        fs::write(&temp, json).map_err(|e| format!("Não foi possível salvar a configuração: {e}"))?;
        fs::rename(&temp, &self.config_path).or_else(|_| {
            fs::copy(&temp, &self.config_path)?;
            fs::remove_file(&temp)
        }).map_err(|e| format!("Não foi possível concluir a gravação da configuração: {e}"))?;
        state.config = config.clone();
        Ok(config)
    }

    pub fn snapshot(&self) -> ServerSnapshot {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let running = is_child_running(&mut state);
        let uptime = if running {
            state.started_at.map(|start| format_duration(start.elapsed())).unwrap_or_else(|| "—".into())
        } else {
            "Offline".into()
        };
        ServerSnapshot {
            config: state.config.clone(),
            running,
            state: if running { "Online".into() } else { "Offline".into() },
            uptime,
            players: state.online_players.clone(),
            player_names: state.player_names.clone(),
            logs: state.logs.iter().rev().take(250).cloned().collect(),
        }
    }

    pub fn start(&self) -> Result<ServerSnapshot, String> {
        let config = self.config();
        validate_config(&config)?;
        let folder = PathBuf::from(&config.dir);
        if !folder.is_dir() {
            return Err(format!("Pasta do servidor não encontrada: {}", folder.display()));
        }
        let jar = Path::new(&config.jar);
        if jar.components().count() != 1 || jar.file_name().is_none() {
            return Err("Informe apenas o nome do arquivo JAR, sem caminhos externos.".into());
        }
        let jar_path = folder.join(jar);
        if !jar_path.is_file() {
            return Err(format!("Arquivo JAR não encontrado: {}", jar_path.display()));
        }

        let mut command = Command::new(&config.java);
        command
            .arg(format!("-Xms{}", config.xms))
            .arg(format!("-Xmx{}", config.xmx))
            .arg("-jar")
            .arg(&config.jar)
            .arg("nogui")
            .current_dir(&folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }

        let mut child = command.spawn().map_err(|e| {
            format!("Não foi possível iniciar o servidor. Confira o Java configurado: {e}")
        })?;
        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        {
            let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if is_child_running(&mut state) {
                let _ = child.kill();
                return Err("O servidor já está em execução.".into());
            }
            state.child = Some(child);
            state.stdin = stdin;
            state.started_at = Some(Instant::now());
            state.online_players = "—".into();
            state.player_names = "Aguardando resposta do servidor".into();
            push_log(&mut state, "Processo do servidor iniciado.");
        }

        if let Some(stdout) = stdout {
            spawn_reader(stdout, self.state.clone(), false);
        }
        if let Some(stderr) = stderr {
            spawn_reader(stderr, self.state.clone(), true);
        }

        Ok(self.snapshot())
    }

    pub fn stop(&self) -> Result<ServerSnapshot, String> {
        {
            let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if !is_child_running(&mut state) {
                return Err("O servidor já está offline.".into());
            }
            let stdin = state.stdin.as_mut().ok_or("A entrada do console não está disponível.")?;
            stdin.write_all(b"stop\n").and_then(|_| stdin.flush())
                .map_err(|e| format!("Não foi possível enviar o comando de encerramento: {e}"))?;
            push_log(&mut state, "Comando stop enviado; aguardando salvamento do mundo.");
        }

        let deadline = Instant::now() + Duration::from_secs(90);
        loop {
            {
                let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
                if !is_child_running(&mut state) {
                    state.stdin = None;
                    state.started_at = None;
                    push_log(&mut state, "Servidor encerrado.");
                    return Ok(snapshot_locked(&mut state, false));
                }
            }
            if Instant::now() >= deadline {
                return Err("O servidor ainda não encerrou após 90 segundos. Ele continua aberto; verifique o console antes de tentar novamente.".into());
            }
            thread::sleep(Duration::from_millis(250));
        }
    }

    pub fn send_command(&self, command: String) -> Result<ServerSnapshot, String> {
        let command = command.trim();
        if command.is_empty() || command.contains('\n') || command.contains('\r') {
            return Err("Digite um único comando válido.".into());
        }
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        if !is_child_running(&mut state) {
            return Err("Servidor offline.".into());
        }
        let stdin = state.stdin.as_mut().ok_or("A entrada do console não está disponível.")?;
        stdin.write_all(command.as_bytes()).and_then(|_| stdin.write_all(b"\n")).and_then(|_| stdin.flush())
            .map_err(|e| format!("Não foi possível enviar o comando: {e}"))?;
        push_log(&mut state, &format!("> {command}"));
        Ok(snapshot_locked(&mut state, true))
    }

    pub fn refresh_players(&self) -> Result<ServerSnapshot, String> {
        self.send_command("list".into())
    }
}

impl Default for ServerManager {
    fn default() -> Self { Self::new() }
}

fn validate_memory(value: &str, name: &str) -> Result<(), String> {
    let value = value.trim();
    let digits = value.strip_suffix('G').or_else(|| value.strip_suffix('g'))
        .or_else(|| value.strip_suffix('M')).or_else(|| value.strip_suffix('m'));
    match digits {
        Some(number) if !number.is_empty() && number.len() <= 3 && number.chars().all(|c| c.is_ascii_digit()) && number.parse::<u16>().unwrap_or(0) > 0 => Ok(()),
        _ => Err(format!("Valor de {name} inválido. Use, por exemplo, 2G ou 1024M.")),
    }
}

fn validate_config(config: &ServerConfig) -> Result<(), String> {
    if config.dir.trim().is_empty() || config.jar.trim().is_empty() || config.java.trim().is_empty() {
        return Err("Preencha a pasta, o arquivo JAR e o executável Java.".into());
    }
    validate_memory(&config.xms, "Xms")?;
    validate_memory(&config.xmx, "Xmx")?;
    Ok(())
}

fn is_child_running(state: &mut ServerState) -> bool {
    let status = match state.child.as_mut() {
        Some(child) => child.try_wait(),
        None => return false,
    };
    match status {
        Ok(None) => true,
        Ok(Some(_)) => {
            state.child = None;
            state.stdin = None;
            state.started_at = None;
            push_log(state, "O processo do servidor foi encerrado.");
            false
        }
        Err(error) => {
            push_log(state, &format!("Não foi possível consultar o processo: {error}"));
            true
        }
    }
}

fn push_log(state: &mut ServerState, line: &str) {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let clock = seconds % 86_400;
    let entry = format!("{:02}:{:02}:{:02}  {}", clock / 3_600, (clock % 3_600) / 60, clock % 60, line);
    state.logs.push_back(entry);
    while state.logs.len() > 1000 { state.logs.pop_front(); }
}

fn spawn_reader<R: std::io::Read + Send + 'static>(reader: R, state: Arc<Mutex<ServerState>>, is_error: bool) {
    thread::spawn(move || {
        for line in BufReader::new(reader).lines() {
            let Ok(line) = line else { break; };
            let mut state = state.lock().unwrap_or_else(|e| e.into_inner());
            if let Some((players, names)) = parse_players(&line) {
                state.online_players = players;
                state.player_names = names;
            }
            let message = if is_error { format!("[erro] {line}") } else { line };
            push_log(&mut state, &message);
        }
    });
}

fn parse_players(line: &str) -> Option<(String, String)> {
    let lower = line.to_ascii_lowercase();
    let start = lower.find("there are ")? + "there are ".len();
    let rest = &line[start..];
    let online_end = rest.find(char::is_whitespace)?;
    let online = rest[..online_end].trim();
    let marker = "of a max of ";
    let marker_start = lower.find(marker)? + marker.len();
    let max_rest = &line[marker_start..];
    let max_end = max_rest.find(char::is_whitespace).unwrap_or(max_rest.len());
    let max = max_rest[..max_end].trim();
    let players_marker = lower.find("players online")? + "players online".len();
    let after_marker = line[players_marker..].trim_start();
    let names = after_marker.strip_prefix(':').map(str::trim).filter(|value| !value.is_empty()).unwrap_or("Nenhum jogador online");
    Some((format!("{online} / {max}"), names.to_string()))
}

fn snapshot_locked(state: &mut ServerState, running: bool) -> ServerSnapshot {
    let uptime = if running {
        state.started_at.map(|start| format_duration(start.elapsed())).unwrap_or_else(|| "—".into())
    } else {
        "Offline".into()
    };
    ServerSnapshot {
        config: state.config.clone(),
        running,
        state: if running { "Online".into() } else { "Offline".into() },
        uptime,
        players: state.online_players.clone(),
        player_names: state.player_names.clone(),
        logs: state.logs.iter().rev().take(250).cloned().collect(),
    }
}

fn format_duration(elapsed: Duration) -> String {
    let total = elapsed.as_secs();
    format!("{:02}:{:02}:{:02}", total / 3_600, (total % 3_600) / 60, total % 60)
}
