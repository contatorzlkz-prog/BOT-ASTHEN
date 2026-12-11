fn main() {
    println!("cargo:rerun-if-changed=ui/main.slint");
    slint_build::compile("ui/main.slint")
        .expect("Não foi possível compilar a interface Slint da ASTHEN Central.");
    tauri_build::build();
}
