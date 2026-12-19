#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui::{self, Align, Color32, FontId, Layout, RichText, Stroke, Vec2};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    time::{Duration, Instant},
};
use sysinfo::{Process, ProcessesToUpdate, System};

const BG: Color32 = Color32::from_rgb(10, 11, 12);
const PANEL: Color32 = Color32::from_rgb(19, 20, 22);
const PANEL_ALT: Color32 = Color32::from_rgb(25, 26, 28);
const LINE: Color32 = Color32::from_rgb(48, 49, 50);
const GOLD: Color32 = Color32::from_rgb(255, 196, 0);
const TEXT: Color32 = Color32::from_rgb(242, 242, 238);
const MUTED: Color32 = Color32::from_rgb(151, 153, 154);
const GREEN: Color32 = Color32::from_rgb(91, 190, 128);
const RED: Color32 = Color32::from_rgb(224, 100, 91);

#[derive(Default, Serialize, Deserialize)]
struct Settings {
    bot_dir: Option<PathBuf>,
    server_dir: Option<PathBuf>,
}

struct ProcessInfo {
    running: bool,
    pid: Option<u32>,
    memory_mb: f64,
    cpu: f32,
    label: String,
    external: bool,
}

impl Default for ProcessInfo {
    fn default() -> Self {
        Self { running: false, pid: None, memory_mb: 0.0, cpu: 0.0, label: "Não detectado".into(), external: false }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Page { Overview, Services, Activity, Settings }

struct CoinApp {
    system: System,
    settings: Settings,
    page: Page,
    bot: ProcessInfo,
    server: ProcessInfo,
    bot_child: Option<Child>,
    server_child: Option<Child>,
    last_scan: Instant,
    events: Vec<String>,
    notice: Option<(String, Instant)>,
    total_memory_mb: f64,
    total_cpu: f32,
    bot_version: String,
    server_kind: String,
}

impl CoinApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let mut visuals = egui::Visuals::dark();
        visuals.panel_fill = BG;
        visuals.window_fill = PANEL;
        visuals.extreme_bg_color = BG;
        visuals.faint_bg_color = PANEL_ALT;
        visuals.selection.bg_fill = GOLD;
        visuals.selection.stroke = Stroke::new(1.0, Color32::BLACK);
        visuals.widgets.noninteractive.bg_fill = PANEL;
        visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, TEXT);
        visuals.widgets.inactive.bg_fill = PANEL_ALT;
        visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, TEXT);
        visuals.widgets.hovered.bg_fill = Color32::from_rgb(54, 48, 27);
        visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, GOLD);
        visuals.widgets.active.bg_fill = GOLD;
        visuals.widgets.active.fg_stroke = Stroke::new(1.0, Color32::BLACK);
        cc.egui_ctx.set_visuals(visuals);
        cc.egui_ctx.set_pixels_per_point(1.0);

        let settings = load_settings();
        let mut app = Self {
            system: System::new(),
            settings,
            page: Page::Overview,
            bot: ProcessInfo::default(),
            server: ProcessInfo::default(),
            bot_child: None,
            server_child: None,
            last_scan: Instant::now() - Duration::from_secs(5),
            events: Vec::new(),
            notice: None,
            total_memory_mb: 0.0,
            total_cpu: 0.0,
            bot_version: "—".into(),
            server_kind: "Minecraft".into(),
        };
        app.discover_paths();
        app.scan_processes();
        app.event("Central COIN inicializada.");
        app
    }

    fn data_dir() -> PathBuf {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("COIN MC")
    }

    fn settings_file() -> PathBuf { Self::data_dir().join("central.json") }

    fn discover_paths(&mut self) {
        if self.settings.bot_dir.as_ref().map(|p| p.join("src/index.js").is_file()).unwrap_or(false) { return; }
        let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default();
        let candidates = [
            local.join("ASTHEN Central").join("bot-path.txt"),
            local.join("br.com.asthen.central").join("bot-path.txt"),
        ];
        for marker in candidates {
            if let Ok(value) = fs::read_to_string(marker) {
                let path = PathBuf::from(value.trim());
                if path.join("src/index.js").is_file() {
                    self.settings.bot_dir = Some(path);
                    break;
                }
            }
        }
        if self.settings.bot_dir.is_none() {
            let bundled = local.join("br.com.asthen.central").join("bot");
            if bundled.join("src/index.js").is_file() { self.settings.bot_dir = Some(bundled); }
        }
    }

    fn save_settings(&self) {
        let path = Self::settings_file();
        if let Some(parent) = path.parent() { let _ = fs::create_dir_all(parent); }
        if let Ok(json) = serde_json::to_vec_pretty(&self.settings) { let _ = fs::write(path, json); }
    }

    fn scan_processes(&mut self) {
        self.system.refresh_processes(ProcessesToUpdate::All, true);\n        self.system.refresh_cpu_all();\n        self.system.refresh_memory();
        self.bot = ProcessInfo::default();
        self.server = ProcessInfo::default();
        let bot_dir = self.settings.bot_dir.as_ref().map(|p| p.to_string_lossy().to_lowercase());
        let server_dir = self.settings.server_dir.as_ref().map(|p| p.to_string_lossy().to_lowercase());

        for (pid, process) in self.system.processes() {
            let name = process.name().to_string_lossy().to_lowercase();
            let cmd = process.cmd().iter().map(|s| s.to_string_lossy()).collect::<Vec<_>>().join(" ").to_lowercase();
            let exe = process.exe().map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default();
            let combined = format!("{name} {cmd} {exe}");
            let is_bot = (name.contains("node") && (cmd.contains("src/index.js") || cmd.contains("index.js")))
                || bot_dir.as_ref().map(|dir| combined.contains(dir)).unwrap_or(false) && name.contains("node");
            if is_bot && !self.bot.running {
                self.bot = process_info(process, pid.as_u32(), "COIN BOT");
            }

            let bedrock = name.contains("bedrock_server");
            let java_server = (name == "java.exe" || name == "java") &&
                (cmd.contains("server.jar") || cmd.contains("paper") || cmd.contains("purpur") || cmd.contains("spigot") || cmd.contains("fabric-server"));
            let path_match = server_dir.as_ref().map(|dir| combined.contains(dir)).unwrap_or(false);
            if (bedrock || java_server || path_match && (name.contains("java") || name.contains("bedrock"))) && !self.server.running {
                self.server = process_info(process, pid.as_u32(), "Minecraft");
                self.server_kind = if bedrock { "Bedrock".into() } else { "Java".into() };
            }
        }
        self.total_memory_mb = self.system.used_memory() as f64 / 1024.0 / 1024.0;
        self.total_cpu = self.system.global_cpu_usage();
        if let Some(child) = self.bot_child.as_mut() {
            if child.try_wait().ok().flatten().is_some() { self.bot_child = None; }
        }
        if let Some(child) = self.server_child.as_mut() {
            if child.try_wait().ok().flatten().is_some() { self.server_child = None; }
        }
        self.last_scan = Instant::now();
    }

    fn event(&mut self, value: impl Into<String>) {
        self.events.insert(0, format!("{}  {}", clock(), value.into()));
        self.events.truncate(80);
    }

    fn toast(&mut self, value: impl Into<String>) {
        self.notice = Some((value.into(), Instant::now()));
    }

    fn choose_bot_folder(&mut self) {
        if let Some(path) = rfd::FileDialog::new().set_title("Selecione a pasta do COIN BOT").pick_folder() {
            if !path.join("src/index.js").is_file() || !path.join("package.json").is_file() {
                self.toast("A pasta selecionada não parece conter o COIN BOT.");
                return;
            }
            self.settings.bot_dir = Some(path);
            self.save_settings();
            self.event("Diretório do bot atualizado.");
            self.scan_processes();
        }
    }

    fn choose_server_folder(&mut self) {
        if let Some(path) = rfd::FileDialog::new().set_title("Selecione a pasta do servidor Minecraft").pick_folder() {
            let bedrock = path.join("bedrock_server.exe").is_file();
            let java = path.join("server.jar").is_file();
            if !bedrock && !java {
                self.toast("Não encontrei bedrock_server.exe nem server.jar nessa pasta.");
                return;
            }
            self.settings.server_dir = Some(path);
            self.save_settings();
            self.server_kind = if bedrock { "Bedrock".into() } else { "Java".into() };
            self.event(format!("Servidor {} configurado.", self.server_kind));
            self.scan_processes();
        }
    }

    fn start_bot(&mut self) {
        let Some(dir) = self.settings.bot_dir.clone() else { self.toast("Configure a pasta do COIN BOT primeiro."); return; };
        if self.bot.running { self.toast("O COIN BOT já está em execução."); return; }
        let local_node = dir.join("node.exe");
        let mut cmd = if local_node.is_file() { Command::new(local_node) } else { Command::new("node") };
        cmd.arg("src/index.js").current_dir(&dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
        match cmd.spawn() {
            Ok(child) => { self.bot_child = Some(child); self.event("Inicialização do COIN BOT solicitada."); self.toast("Iniciando COIN BOT…"); }
            Err(e) => self.toast(format!("Falha ao iniciar o bot: {e}")),
        }
        self.scan_processes();
    }

    fn stop_bot(&mut self) {
        if let Some(mut child) = self.bot_child.take() {
            match child.kill() {
                Ok(_) => { let _ = child.wait(); self.event("COIN BOT encerrado pela Central."); self.toast("COIN BOT encerrado."); }
                Err(e) => { self.toast(format!("Não foi possível encerrar o bot: {e}")); self.bot_child = Some(child); }
            }
        } else if self.bot.running {
            self.toast("O bot foi iniciado fora da Central. Encerre-o pelo terminal que o iniciou.");
        } else { self.toast("O COIN BOT já está parado."); }
        self.scan_processes();
    }

    fn start_server(&mut self) {
        let Some(dir) = self.settings.server_dir.clone() else { self.toast("Configure a pasta do servidor primeiro."); return; };
        if self.server.running { self.toast("O servidor já está em execução."); return; }
        let bedrock = dir.join("bedrock_server.exe");
        let java_jar = dir.join("server.jar");
        let mut cmd = if bedrock.is_file() {
            let mut c = Command::new(bedrock); c.current_dir(&dir); c
        } else if java_jar.is_file() {
            let mut c = Command::new("java"); c.args(["-Xms1G", "-Xmx2G", "-jar", "server.jar", "nogui"]).current_dir(&dir); c
        } else { self.toast("Executável do servidor não encontrado."); return; };
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        #[cfg(windows)] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
        match cmd.spawn() {
            Ok(child) => { self.server_child = Some(child); self.event("Inicialização do servidor solicitada."); self.toast("Iniciando servidor…"); }
            Err(e) => self.toast(format!("Falha ao iniciar o servidor: {e}")),
        }
        self.scan_processes();
    }

    fn stop_server(&mut self) {
        if let Some(mut child) = self.server_child.take() {
            match child.kill() {
                Ok(_) => { let _ = child.wait(); self.event("Servidor encerrado pela Central."); self.toast("Servidor encerrado."); }
                Err(e) => { self.toast(format!("Não foi possível encerrar o servidor: {e}")); self.server_child = Some(child); }
            }
        } else if self.server.running {
            self.toast("O servidor foi iniciado externamente. A Central não vai encerrá-lo à força.");
        } else { self.toast("O servidor já está parado."); }
        self.scan_processes();
    }

    fn render_sidebar(&mut self, ctx: &egui::Context) {
        egui::SidePanel::left("navigation").exact_width(205.0).resizable(false).frame(
            egui::Frame::none().fill(Color32::from_rgb(14, 15, 16)).inner_margin(egui::Margin::same(16))
        ).show(ctx, |ui| {
            ui.horizontal(|ui| {
                coin_mark(ui, 42.0);
                ui.add_space(9.0);
                ui.vertical(|ui| {
                    ui.label(RichText::new("COIN MC").size(16.0).strong().color(TEXT));
                    ui.label(RichText::new("CENTRAL").size(9.0).strong().color(GOLD).extra_letter_spacing(2.0));
                });
            });
            ui.add_space(32.0);
            ui.label(RichText::new("GERENCIAMENTO").size(9.0).strong().color(MUTED));
            ui.add_space(9.0);
            nav_button(ui, "Visão geral", self.page == Page::Overview, || self.page = Page::Overview);
            nav_button(ui, "Serviços", self.page == Page::Services, || self.page = Page::Services);
            nav_button(ui, "Atividade", self.page == Page::Activity, || self.page = Page::Activity);
            nav_button(ui, "Configurações", self.page == Page::Settings, || self.page = Page::Settings);
            ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                ui.separator();
                ui.label(RichText::new(format!("Central COIN  ·  v{}", env!("CARGO_PKG_VERSION"))).size(9.0).color(MUTED));
                ui.label(RichText::new("COIN MC / LOCAL HOST").size(8.0).color(MUTED));
            });
        });
    }

    fn render_header(&self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.heading(RichText::new(match self.page {
                Page::Overview => "Visão geral",
                Page::Services => "Serviços",
                Page::Activity => "Atividade",
                Page::Settings => "Configurações",
            }).size(21.0).color(TEXT).strong());
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                status_pill(ui, self.bot.running && self.server.running, "BOT + SERVIDOR");
                ui.add_space(8.0);
                ui.label(RichText::new("MONITORAMENTO LOCAL").size(9.0).color(MUTED));
            });
        });
        ui.add_space(12.0);
        ui.separator();
    }

    fn overview(&mut self, ui: &mut egui::Ui) {
        ui.horizontal(|ui| {
            ui.label(RichText::new("AMBIENTE COIN MC").size(10.0).strong().color(GOLD));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.label(RichText::new(format!("Atualizado {}", clock())).size(10.0).color(MUTED));
            });
        });
        ui.add_space(12.0);
        ui.columns(2, |columns| {
            service_card(&mut columns[0], "COIN BOT", "Integração Discord e automações", &self.bot, "bot");
            service_card(&mut columns[1], "SERVIDOR MINECRAFT", "Instância de jogo e mundo", &self.server, "server");
        });
        ui.add_space(14.0);
        ui.label(RichText::new("RECURSOS DO SISTEMA").size(10.0).strong().color(GOLD));
        ui.add_space(8.0);
        ui.columns(3, |cols| {
            metric(&mut cols[0], "MEMÓRIA DO BOT", format_memory(self.bot.memory_mb), if self.bot.running { format!("{:.1}% CPU", self.bot.cpu) } else { "Processo não detectado".into() });
            metric(&mut cols[1], "MEMÓRIA DO SERVIDOR", format_memory(self.server.memory_mb), if self.server.running { format!("{:.1}% CPU", self.server.cpu) } else { "Processo não detectado".into() });
            metric(&mut cols[2], "USO GERAL DE RAM", format_memory(self.total_memory_mb), format!("{:.1}% CPU total", self.total_cpu));
        });
        ui.add_space(14.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new("ESTADO DA OPERAÇÃO").size(10.0).strong().color(GOLD));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                ui.label(RichText::new("Detecção automática · 2 s").size(9.0).color(MUTED));
            });
        });
        ui.add_space(8.0);
        egui::Frame::none().fill(PANEL).stroke(Stroke::new(1.0, LINE)).rounding(8.0).inner_margin(14.0).show(ui, |ui| {
            ui.horizontal(|ui| {
                state_dot(ui, self.bot.running);
                ui.label(RichText::new(if self.bot.running { "Bot detectado" } else { "Bot não detectado" }).color(TEXT).strong());
                ui.add_space(20.0);
                state_dot(ui, self.server.running);
                ui.label(RichText::new(if self.server.running { format!("Servidor {} detectado", self.server_kind) } else { "Servidor não detectado".into() }).color(TEXT).strong());
                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                    if ui.small_button("Atualizar agora").clicked() { self.scan_processes(); }
                });
            });
            ui.add_space(6.0);
            ui.label(RichText::new("A Central identifica processos locais sem depender do Discord ou da internet.").size(10.0).color(MUTED));
        });
    }

    fn services(&mut self, ui: &mut egui::Ui) {
        service_detail(ui, "COIN BOT", "Discord, automações e integração com o servidor", &self.bot);
        ui.horizontal(|ui| {
            if gold_button(ui, "Iniciar bot").clicked() { self.start_bot(); }
            if ui.button("Encerrar bot").clicked() { self.stop_bot(); }
            if ui.button("Selecionar pasta").clicked() { self.choose_bot_folder(); }
        });
        ui.label(RichText::new(path_display(self.settings.bot_dir.as_deref())).size(10.0).color(MUTED));
        ui.add_space(14.0);
        ui.separator();
        ui.add_space(12.0);
        service_detail(ui, "SERVIDOR MINECRAFT", "Processo Bedrock ou Java detectado localmente", &self.server);
        ui.horizontal(|ui| {
            if gold_button(ui, "Iniciar servidor").clicked() { self.start_server(); }
            if ui.button("Encerrar servidor").clicked() { self.stop_server(); }
            if ui.button("Selecionar pasta").clicked() { self.choose_server_folder(); }
        });
        ui.label(RichText::new(path_display(self.settings.server_dir.as_deref())).size(10.0).color(MUTED));
        ui.add_space(12.0);
        egui::Frame::none().fill(PANEL_ALT).rounding(7.0).inner_margin(12.0).show(ui, |ui| {
            ui.label(RichText::new("Segurança de processos").strong().color(TEXT));
            ui.label(RichText::new("A Central só encerra processos que ela própria iniciou. Serviços iniciados externamente são monitorados, mas não são finalizados à força.").size(10.0).color(MUTED));
        });
    }

    fn activity(&self, ui: &mut egui::Ui) {
        ui.label(RichText::new("EVENTOS RECENTES").size(10.0).strong().color(GOLD));
        ui.add_space(8.0);
        egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
            for event in &self.events {
                egui::Frame::none().fill(PANEL).inner_margin(10.0).rounding(5.0).show(ui, |ui| {
                    ui.label(RichText::new(event).size(11.0).color(TEXT));
                });
                ui.add_space(4.0);
            }
            if self.events.is_empty() { ui.label(RichText::new("Nenhum evento registrado.").color(MUTED)); }
        });
    }

    fn settings_page(&mut self, ui: &mut egui::Ui) {
        ui.label(RichText::new("DIRETÓRIOS LOCAIS").size(10.0).strong().color(GOLD));
        ui.add_space(8.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new("COIN BOT").color(TEXT));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.button("Alterar pasta").clicked() { self.choose_bot_folder(); }
            });
        });
        ui.label(RichText::new(path_display(self.settings.bot_dir.as_deref())).size(10.0).color(MUTED));
        ui.separator();
        ui.horizontal(|ui| {
            ui.label(RichText::new("Servidor Minecraft").color(TEXT));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui.button("Alterar pasta").clicked() { self.choose_server_folder(); }
            });
        });
        ui.label(RichText::new(path_display(self.settings.server_dir.as_deref())).size(10.0).color(MUTED));
        ui.add_space(18.0);
        ui.label(RichText::new("COMPORTAMENTO").size(10.0).strong().color(GOLD));
        ui.label(RichText::new("A descoberta de processos é automática. Quando bot e servidor estão na mesma máquina, ambos aparecem neste painel sem configurar IP ou túnel.").size(11.0).color(MUTED));
        ui.add_space(12.0);
        if ui.button("Abrir pasta de dados da Central").clicked() {
            let _ = fs::create_dir_all(Self::data_dir());
            open_folder(&Self::data_dir());
        }
    }
}

impl eframe::App for CoinApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.last_scan.elapsed() >= Duration::from_secs(2) { self.scan_processes(); }
        self.render_sidebar(ctx);
        egui::CentralPanel::default().frame(egui::Frame::none().fill(BG).inner_margin(egui::Margin { left: 24.0, right: 24.0, top: 19.0, bottom: 20.0 })).show(ctx, |ui| {
            self.render_header(ui);
            ui.add_space(16.0);
            egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| {
                match self.page {
                    Page::Overview => self.overview(ui),
                    Page::Services => self.services(ui),
                    Page::Activity => self.activity(ui),
                    Page::Settings => self.settings_page(ui),
                }
            });
        });
        if let Some((message, at)) = &self.notice {
            if at.elapsed() < Duration::from_secs(4) {
                egui::Area::new("coin_notice".into()).anchor(egui::Align2::RIGHT_BOTTOM, [-18.0, -18.0]).show(ctx, |ui| {
                    egui::Frame::none().fill(Color32::from_rgb(43, 39, 24)).stroke(Stroke::new(1.0, GOLD)).rounding(6.0).inner_margin(12.0).show(ui, |ui| {
                        ui.label(RichText::new(message).color(TEXT).size(11.0));
                    });
                });
            } else { self.notice = None; }
        }
        ctx.request_repaint_after(Duration::from_millis(250));
    }
}

fn process_info(process: &Process, pid: u32, label: &str) -> ProcessInfo {
    ProcessInfo {
        running: true, pid: Some(pid), memory_mb: process.memory() as f64 / 1024.0 / 1024.0,
        cpu: process.cpu_usage(), label: label.into(), external: true,
    }
}

fn load_settings() -> Settings {
    fs::read(CoinApp::settings_file()).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
}

fn clock() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs() % 86400;
    format!("{:02}:{:02}", secs / 3600, (secs % 3600) / 60)
}

fn format_memory(mb: f64) -> String {
    if mb <= 0.0 { "—".into() } else if mb >= 1024.0 { format!("{:.2} GB", mb / 1024.0) } else { format!("{:.0} MB", mb) }
}

fn path_display(path: Option<&Path>) -> String {
    path.map(|p| p.to_string_lossy().to_string()).unwrap_or_else(|| "Pasta ainda não configurada".into())
}

fn open_folder(path: &Path) {
    #[cfg(windows)] { let _ = Command::new("explorer").arg(path).spawn(); }
    #[cfg(not(windows))] { let _ = Command::new("xdg-open").arg(path).spawn(); }
}

fn coin_mark(ui: &mut egui::Ui, size: f32) {
    let (rect, _) = ui.allocate_exact_size(Vec2::splat(size), egui::Sense::hover());
    let p = ui.painter();
    let cell = size / 12.0;
    let rows: [&str; 12] = [
        "....####....", "..########..", ".##########.", "############",
        "############", "############", "############", "############",
        "############", ".##########.", "..########..", "....####....",
    ];
    for (y, row) in rows.iter().enumerate() {
        for (x, ch) in row.chars().enumerate() {
            if ch == '#' {
                let color = if x == 2 || x == 9 || y == 2 || y == 9 { Color32::from_rgb(205, 145, 0) } else { GOLD };
                let r = egui::Rect::from_min_size(rect.min + Vec2::new(x as f32 * cell, y as f32 * cell), Vec2::splat(cell + 0.3));
                p.rect_filled(r, 0.0, color);
            }
        }
    }
    let center = rect.center();
    p.text(center, egui::Align2::CENTER_CENTER, "C", FontId::monospace(size * 0.54), Color32::from_rgb(31, 27, 12));
}

fn nav_button(ui: &mut egui::Ui, label: &str, selected: bool, action: impl FnOnce()) {
    let fill = if selected { Color32::from_rgb(49, 42, 21) } else { Color32::TRANSPARENT };
    let stroke = if selected { Stroke::new(1.0, Color32::from_rgb(103, 82, 24)) } else { Stroke::NONE };
    let response = egui::Frame::none().fill(fill).stroke(stroke).rounding(6.0).inner_margin(egui::Margin::symmetric(11.0, 10.0)).show(ui, |ui| {
        ui.set_min_width(ui.available_width());
        ui.horizontal(|ui| {
            ui.label(RichText::new(if selected { "◆" } else { "◇" }).color(if selected { GOLD } else { MUTED }));
            ui.label(RichText::new(label).size(12.0).color(if selected { TEXT } else { MUTED }).strong());
        });
    }).response.interact(egui::Sense::click());
    if response.clicked() { action(); }
    ui.add_space(4.0);
}

fn status_pill(ui: &mut egui::Ui, online: bool, label: &str) {
    let color = if online { GREEN } else { MUTED };
    egui::Frame::none().fill(PANEL_ALT).rounding(20.0).inner_margin(egui::Margin::symmetric(9.0, 5.0)).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.colored_label(color, "●");
            ui.label(RichText::new(label).size(9.0).color(TEXT).strong());
        });
    });
}

fn state_dot(ui: &mut egui::Ui, online: bool) {
    ui.colored_label(if online { GREEN } else { RED }, "●");
}

fn service_card(ui: &mut egui::Ui, title: &str, description: &str, info: &ProcessInfo, _kind: &str) {
    egui::Frame::none().fill(PANEL).stroke(Stroke::new(1.0, LINE)).rounding(8.0).inner_margin(14.0).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new(title).size(11.0).strong().color(TEXT));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                state_dot(ui, info.running);
                ui.label(RichText::new(if info.running { "ONLINE" } else { "OFFLINE" }).size(9.0).color(if info.running { GREEN } else { MUTED }));
            });
        });
        ui.label(RichText::new(description).size(10.0).color(MUTED));
        ui.add_space(10.0);
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(RichText::new("MEMÓRIA").size(8.0).color(MUTED));
                ui.label(RichText::new(format_memory(info.memory_mb)).size(18.0).strong().color(TEXT));
            });
            ui.add_space(22.0);
            ui.vertical(|ui| {
                ui.label(RichText::new("CPU").size(8.0).color(MUTED));
                ui.label(RichText::new(if info.running { format!("{:.1}%", info.cpu) } else { "—".into() }).size(18.0).strong().color(TEXT));
            });
        });
        ui.add_space(6.0);
        ui.label(RichText::new(if info.running { format!("PID {} · {}", info.pid.unwrap_or_default(), if info.external { "Processo detectado" } else { "Gerenciado" }) } else { "Aguardando processo local" }).size(9.0).color(MUTED));
    });
}

fn service_detail(ui: &mut egui::Ui, title: &str, description: &str, info: &ProcessInfo) {
    egui::Frame::none().fill(PANEL).stroke(Stroke::new(1.0, LINE)).rounding(8.0).inner_margin(14.0).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(RichText::new(title).size(13.0).strong().color(TEXT));
            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                status_pill(ui, info.running, if info.running { "EM EXECUÇÃO" } else { "PARADO" });
            });
        });
        ui.label(RichText::new(description).size(10.0).color(MUTED));
        ui.add_space(7.0);
        ui.horizontal(|ui| {
            ui.label(RichText::new(format!("RAM  {}", format_memory(info.memory_mb))).size(10.0).color(TEXT));
            ui.add_space(14.0);
            ui.label(RichText::new(format!("CPU  {:.1}%", info.cpu)).size(10.0).color(TEXT));
            if let Some(pid) = info.pid { ui.add_space(14.0); ui.label(RichText::new(format!("PID  {pid}")).size(10.0).color(MUTED)); }
        });
    });
}

fn metric(ui: &mut egui::Ui, title: &str, value: String, detail: String) {
    egui::Frame::none().fill(PANEL).stroke(Stroke::new(1.0, LINE)).rounding(7.0).inner_margin(12.0).show(ui, |ui| {
        ui.label(RichText::new(title).size(9.0).strong().color(MUTED));
        ui.add_space(5.0);
        ui.label(RichText::new(value).size(21.0).strong().color(TEXT));
        ui.label(RichText::new(detail).size(9.0).color(MUTED));
    });
}

fn gold_button(ui: &mut egui::Ui, label: &str) -> egui::Response {
    ui.add(egui::Button::new(RichText::new(label).color(Color32::from_rgb(20, 19, 15)).strong()).fill(GOLD).stroke(Stroke::NONE))
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Central COIN")
            .with_inner_size([1120.0, 680.0])
            .with_min_inner_size([900.0, 600.0])
            .with_icon(coin_icon()),
        vsync: true,
        ..Default::default()
    };
    eframe::run_native("Central COIN", options, Box::new(|cc| Ok(Box::new(CoinApp::new(cc)))))
}

fn coin_icon() -> egui::IconData {
    let size = 64usize;
    let mut rgba = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let dx = x as f32 - 31.5;
            let dy = y as f32 - 31.5;
            if dx * dx + dy * dy <= 29.0 * 29.0 {
                let i = (y * size + x) * 4;
                let edge = dx.abs() > 25.0 || dy.abs() > 25.0;
                rgba[i] = if edge { 194 } else { 255 };
                rgba[i + 1] = if edge { 139 } else { 196 };
                rgba[i + 2] = if edge { 0 } else { 0 };
                rgba[i + 3] = 255;
            }
        }
    }
    egui::IconData { rgba, width: size as u32, height: size as u32 }
}
