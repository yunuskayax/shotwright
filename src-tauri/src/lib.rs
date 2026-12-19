//! Shotwright — Rust side of the app.

mod capture;

use capture::{CaptureItem, CaptureState};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

/// Global shortcut for a region capture.
#[cfg(desktop)]
const REGION_SHORTCUT: &str = "CommandOrControl+PrintScreen";

/// Returns the app version so the UI can show it.
#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// Freezes the screens and opens the region selection overlay.
#[tauri::command]
async fn start_capture(app: AppHandle) -> Result<(), String> {
    capture::start(app).await
}

/// Called by the overlay with the chosen area, in physical pixels of that monitor.
#[tauri::command]
fn finish_capture(
    app: AppHandle,
    monitor: usize,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<CaptureItem, String> {
    capture::finish(&app, monitor, x, y, width, height)
}

/// Called by the overlay when the user presses Esc.
#[tauri::command]
fn cancel_capture(app: AppHandle) {
    capture::cancel(&app);
}

/// Saved captures, newest first.
#[tauri::command]
fn list_captures(app: AppHandle) -> Result<Vec<CaptureItem>, String> {
    capture::list(&app, 200)
}

/// Saves an edited capture. The body is the PNG; the `x-file-name` header
/// (URI-encoded) names the capture. Also copies the result to the clipboard.
#[tauri::command]
fn save_edited(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<CaptureItem, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("Expected PNG bytes".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing x-file-name header")?;
    let name = percent_encoding::percent_decode_str(name).decode_utf8_lossy();
    capture::save_edited(&app, &name, png)
}

/// Stores the editable annotation layer of a capture.
#[tauri::command]
fn save_doc(app: AppHandle, file_name: String, doc: String) -> Result<(), String> {
    capture::save_doc(&app, &file_name, &doc)
}

/// Returns the editable annotation layer of a capture, if any.
#[tauri::command]
fn load_doc(app: AppHandle, file_name: String) -> Result<Option<String>, String> {
    capture::load_doc(&app, &file_name)
}

/// Copies a saved capture to the clipboard.
#[tauri::command]
fn copy_capture(app: AppHandle, file_name: String) -> Result<(), String> {
    capture::copy_capture(&app, &file_name)
}

/// Opens a saved capture in the default image viewer.
#[tauri::command]
fn open_capture(app: AppHandle, file_name: String) -> Result<(), String> {
    let path = capture::capture_path(&app, &file_name)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// Shows a saved capture in the file manager.
#[tauri::command]
fn reveal_capture(app: AppHandle, file_name: String) -> Result<(), String> {
    let path = capture::capture_path(&app, &file_name)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}

/// Opens the captures folder.
#[tauri::command]
fn open_captures_folder(app: AppHandle) -> Result<(), String> {
    let dir = capture::captures_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(CaptureState::default())
        .register_asynchronous_uri_scheme_protocol(capture::SCHEME, capture::handle_protocol)
        .setup(|app| {
            #[cfg(desktop)]
            register_shortcuts(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            start_capture,
            finish_capture,
            cancel_capture,
            list_captures,
            open_capture,
            reveal_capture,
            open_captures_folder,
            save_edited,
            save_doc,
            load_doc,
            copy_capture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Shotwright");
}

#[cfg(desktop)]
fn register_shortcuts(app: &AppHandle) -> tauri::Result<()> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

    let region: Shortcut = REGION_SHORTCUT
        .parse()
        .expect("valid shortcut definition");

    app.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(move |app, shortcut, event| {
                if event.state() == ShortcutState::Pressed && shortcut == &region {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(e) = capture::start(app).await {
                            eprintln!("capture failed: {e}");
                        }
                    });
                }
            })
            .build(),
    )?;

    // Another app may already own the shortcut; the button still works then.
    if let Err(e) = app.global_shortcut().register(region) {
        eprintln!("could not register {REGION_SHORTCUT}: {e}");
    }
    Ok(())
}

#[cfg(all(test, desktop))]
mod tests {
    #[test]
    fn region_shortcut_parses() {
        let parsed: Result<tauri_plugin_global_shortcut::Shortcut, _> =
            super::REGION_SHORTCUT.parse();
        assert!(parsed.is_ok());
    }
}
