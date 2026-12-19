//! Shotwright — Rust side of the app.
//!
//! Capture, hotkeys and the history library will live here as Tauri commands.
//! See the roadmap in README.md.

/// Returns the app version so the UI can show it.
#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![app_version])
        .run(tauri::generate_context!())
        .expect("error while running Shotwright");
}
