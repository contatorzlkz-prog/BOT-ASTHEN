#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod core;
mod server;

use std::{sync::Arc, thread};
use tauri::{menu::{Menu, MenuItem, PredefinedMenuItem}, tray::TrayIconBuilder, Emitter, Manager, State};

struct AppState {
    runtime: Arc<core::Runtime>,
    tx: std::sync::mpsc::Sender<core::UiMessage>,
}

#[tauri::command]
async fn dashboard(state: State<'_, AppState>) -> Result<core::DashboardData, String> {
    let runtime = state.runtime.clone();
    tauri::async_runtime::spawn_blocking(move || core::current_dashboard(&runtime))
        .await.map_err(|error| error.to_string())
}

#[tauri::command]
fn settings(state: State<'_, AppState>) -> core::SettingsData {
    core::current_settings(&state.runtime)
}

#[tauri::command]
fn activity(state: State<'_, AppState>) -> Vec<String> {
    core::activity_snapshot(&state.runtime)
}

#[tauri::command]
fn start_bot(state: State<'_, AppState>) -> Result<(), String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        if let Err(error) = core::start_bot_managed(&runtime, &tx) {
            core::push_log(&runtime, &tx, "Central", &error);
            let _ = tx.send(core::UiMessage::Toast(error));
        }
    });
    Ok(())
}

#[tauri::command]
fn stop_bot(state: State<'_, AppState>) -> Result<(), String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        if let Err(error) = core::stop_bot_managed(&runtime, &tx) {
            let _ = tx.send(core::UiMessage::Toast(error));
        }
    });
    Ok(())
}

#[tauri::command]
fn restart_bot(state: State<'_, AppState>) -> Result<(), String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        if let Err(error) = core::restart_bot_managed(&runtime, &tx) {
            let _ = tx.send(core::UiMessage::Toast(error));
        }
    });
    Ok(())
}

#[tauri::command]
fn choose_bot_folder(state: State<'_, AppState>) -> Result<(), String> {
    let Some(folder) = core::choose_folder_path() else { return Ok(()); };
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        if let Err(error) = core::attach_bot_folder(&runtime, &tx, folder) {
            let _ = tx.send(core::UiMessage::Toast(error));
        }
        core::send_dashboard(&runtime, &tx);
        core::send_settings(&runtime, &tx);
    });
    Ok(())
}

#[tauri::command]
fn open_bot_folder(state: State<'_, AppState>) -> Result<(), String> {
    core::open_bot_folder(&state.runtime)
}

#[tauri::command]
fn open_data_folder(state: State<'_, AppState>) -> Result<(), String> {
    core::open_data_folder(&state.runtime)
}

#[tauri::command]
fn open_plugins_folder(state: State<'_, AppState>) -> Result<(), String> {
    core::open_plugins_folder(&state.runtime)
}

#[tauri::command]
fn open_env(state: State<'_, AppState>) -> Result<(), String> {
    core::open_env_file(&state.runtime)
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<bool, String> {
    core::set_autostart(enabled)
}

#[tauri::command]
fn check_updates(state: State<'_, AppState>) -> Result<(), String> {
    core::check_updates(&state.runtime, &state.tx);
    Ok(())
}

#[tauri::command]
fn install_bot_update(state: State<'_, AppState>) -> Result<(), String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        let _ = tx.send(core::UiMessage::Busy(true));
        match core::install_bot_update(&runtime, &tx) {
            Ok(version) => {
                let _ = tx.send(core::UiMessage::Toast(format!("ASTHEN BOT {version} atualizado.")));
                core::send_dashboard(&runtime, &tx);
                core::send_settings(&runtime, &tx);
            }
            Err(error) => { let _ = tx.send(core::UiMessage::Toast(error)); }
        }
        let _ = tx.send(core::UiMessage::Busy(false));
        core::check_updates(&runtime, &tx);
    });
    Ok(())
}

#[tauri::command]
fn install_central_update(state: State<'_, AppState>) -> Result<(), String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    thread::spawn(move || {
        let _ = tx.send(core::UiMessage::Busy(true));
        if let Err(error) = core::install_app_update(&runtime, &tx) {
            let _ = tx.send(core::UiMessage::Toast(error));
            let _ = tx.send(core::UiMessage::Busy(false));
        }
    });
    Ok(())
}

#[tauri::command]
async fn manager_action(
    action: String,
    channel_id: String,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let runtime = state.runtime.clone();
    let tx = state.tx.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core::send_manager_action(&runtime, &tx, &action, &channel_id)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
fn open_discord_channel(guild_id: String, channel_id: String) -> Result<(), String> {
    core::open_discord_channel(&guild_id, &channel_id)
}

#[tauri::command]
fn server_snapshot(server: State<'_, server::ServerManager>) -> server::ServerSnapshot {
    server.snapshot()
}

#[tauri::command]
fn save_server_config(
    config: server::ServerConfig,
    server: State<'_, server::ServerManager>,
) -> Result<server::ServerSnapshot, String> {
    server.save_config(config)?;
    Ok(server.snapshot())
}

#[tauri::command]
fn choose_server_folder() -> Option<String> {
    rfd::FileDialog::new().pick_folder().map(|path| path.to_string_lossy().to_string())
}

#[tauri::command]
async fn start_server(server: State<'_, server::ServerManager>) -> Result<server::ServerSnapshot, String> {
    let manager = server.inner().clone();
    tauri::async_runtime::spawn_blocking(move || manager.start())
        .await.map_err(|error| error.to_string())?
}

#[tauri::command]
async fn stop_server(server: State<'_, server::ServerManager>) -> Result<server::ServerSnapshot, String> {
    let manager = server.inner().clone();
    tauri::async_runtime::spawn_blocking(move || manager.stop())
        .await.map_err(|error| error.to_string())?
}

#[tauri::command]
fn server_command(command: String, server: State<'_, server::ServerManager>) -> Result<server::ServerSnapshot, String> {
    server.send_command(command)
}

#[tauri::command]
fn refresh_players(server: State<'_, server::ServerManager>) -> Result<server::ServerSnapshot, String> {
    server.refresh_players()
}

#[tauri::command]
fn minimize_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn toggle_maximize(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.is_maximized().map_err(|error| error.to_string())? {
        window.unmaximize().map_err(|error| error.to_string())
    } else {
        window.maximize().map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn close_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|error| error.to_string())
}

fn main() {
    let (runtime, tx, rx) = core::bootstrap_runtime();
    let state = AppState {
        runtime: runtime.clone(),
        tx: tx.clone(),
    };
    let runtime_setup = runtime.clone();
    let tx_setup = tx.clone();
    let mut event_receiver = Some(rx);

    let app = tauri::Builder::default()
        .manage(state)
        .manage(server::ServerManager::new())
        .invoke_handler(tauri::generate_handler![
            dashboard,
            settings,
            activity,
            start_bot,
            stop_bot,
            restart_bot,
            choose_bot_folder,
            open_bot_folder,
            open_data_folder,
            open_plugins_folder,
            open_env,
            set_autostart,
            check_updates,
            install_bot_update,
            install_central_update,
            manager_action,
            open_discord_channel,
            server_snapshot,
            save_server_config,
            choose_server_folder,
            start_server,
            stop_server,
            server_command,
            refresh_players,
            minimize_window,
            toggle_maximize,
            close_window
        ])
        .setup(move |app| {
            let app_handle = app.handle().clone();
            let rx = event_receiver.take().expect("Canal de eventos já inicializado.");
            thread::spawn(move || {
                while let Ok(message) = rx.recv() {
                    if let Some((event, payload)) = core::frontend_event(message) {
                        if event == "quit" {
                            app_handle.exit(0);
                        } else {
                            let _ = app_handle.emit("central-event", serde_json::json!({
                                "event": event,
                                "data": payload
                            }));
                        }
                    }
                }
            });

            core::start_runtime_workers(runtime_setup.clone(), tx_setup.clone());

            let show = MenuItem::with_id(app, "show", "Abrir CENTRAL ASTHEN", true, None::<&str>)?;
            let start_bot_item = MenuItem::with_id(app, "start-bot", "Iniciar ASTHEN BOT", true, None::<&str>)?;
            let stop_bot_item = MenuItem::with_id(app, "stop-bot", "Parar ASTHEN BOT", true, None::<&str>)?;
            let start_server_item = MenuItem::with_id(app, "start-server", "Iniciar servidor Minecraft", true, None::<&str>)?;
            let stop_server_item = MenuItem::with_id(app, "stop-server", "Parar servidor Minecraft", true, None::<&str>)?;
            let separator_a = PredefinedMenuItem::separator(app)?;
            let separator_b = PredefinedMenuItem::separator(app)?;
            let exit = MenuItem::with_id(app, "exit", "Sair da Central", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[
                &show, &separator_a, &start_server_item, &stop_server_item,
                &start_bot_item, &stop_bot_item, &separator_b, &exit
            ])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().expect("Ícone padrão não foi carregado.").clone())
                .tooltip("CENTRAL ASTHEN")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "start-bot" => {
                        let state = app.state::<AppState>();
                        let runtime = state.runtime.clone();
                        let tx = state.tx.clone();
                        thread::spawn(move || {
                            if let Err(error) = core::start_bot_managed(&runtime, &tx) {
                                let _ = tx.send(core::UiMessage::Toast(error));
                            }
                        });
                    }
                    "stop-bot" => {
                        let state = app.state::<AppState>();
                        let runtime = state.runtime.clone();
                        let tx = state.tx.clone();
                        thread::spawn(move || {
                            if let Err(error) = core::stop_bot_managed(&runtime, &tx) {
                                let _ = tx.send(core::UiMessage::Toast(error));
                            }
                        });
                    }
                    "start-server" => {
                        let server = app.state::<server::ServerManager>().inner().clone();
                        thread::spawn(move || { let _ = server.start(); });
                    }
                    "stop-server" => {
                        let server = app.state::<server::ServerManager>().inner().clone();
                        thread::spawn(move || { let _ = server.stop(); });
                    }
                    "exit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            if let Some(window) = app.get_webview_window("main") {
                let close_window = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = close_window.hide();
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Não foi possível iniciar a CENTRAL ASTHEN.");

    app.run(move |handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            if let Some(state) = handle.try_state::<AppState>() {
                if !core::should_preserve_bot_on_exit(&state.runtime) {
                    let _ = core::stop_bot(&state.runtime, &state.tx);
                }
            }
        }
    });
}
