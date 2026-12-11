#![cfg_attr(windows, windows_subsystem = "windows")]

use std::{env, path::PathBuf, process::Command};

fn native_executable() -> Result<PathBuf, String> {
    let current = env::current_exe().map_err(|error| error.to_string())?;
    let install = current.parent().ok_or("Pasta de instalação não encontrada.")?;
    let candidates = [
        install.join("resources/native/asthen-central-native.exe"),
        install.join("resources/native/ASTHEN-CENTRAL-NATIVE.exe"),
        install.join("native/asthen-central-native.exe"),
        install.join("asthen-central-native.exe"),
    ];
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            "O módulo nativo da ASTHEN Central não foi encontrado. Reinstale usando o instalador completo."
                .to_string()
        })
}

fn main() {
    let executable = match native_executable() {
        Ok(path) => path,
        Err(error) => {
            let _ = rfd::MessageDialog::new()
                .set_title("ASTHEN Central")
                .set_description(&error)
                .show();
            return;
        }
    };

    let mut command = Command::new(executable);
    command.args(env::args_os().skip(1));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    if let Err(error) = command.spawn() {
        let _ = rfd::MessageDialog::new()
            .set_title("ASTHEN Central")
            .set_description(format!("Não foi possível abrir a interface nativa: {error}"))
            .show();
    }
}
