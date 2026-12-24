//! Shotwright — Rust side of the app.

mod audio;
pub mod capture;
mod recorder;
#[cfg_attr(not(windows), allow(dead_code))]
mod ocr;
#[cfg_attr(not(windows), allow(dead_code))]
mod scroll;
mod trim;
mod settings;
mod tray;

use std::sync::Mutex;

use capture::{Asset, CaptureItem, CaptureState, Mode, WindowRect};
use settings::{Settings, SettingsState};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

/// Started by Windows at login: stay in the tray.
const HIDDEN_ARG: &str = "--hidden";

// ---------------------------------------------------------------------------
// Commands

/// Returns the app version so the UI can show it.
#[tauri::command]
fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

/// The operating system's language, e.g. `tr-TR`.
#[tauri::command]
fn system_locale() -> String {
    sys_locale::get_locale().unwrap_or_else(|| "en-US".into())
}

/// Freezes the screens and opens the selection overlay.
#[tauri::command]
async fn start_capture(app: AppHandle, mode: Option<Mode>) -> Result<(), String> {
    capture::start(app, mode.unwrap_or(Mode::Region)).await
}

/// For the overlay: how the capture was started and the windows on its monitor.
#[tauri::command]
fn capture_windows(app: AppHandle, monitor: usize) -> (Mode, Vec<WindowRect>) {
    capture::windows(&app, monitor)
}

/// Called by the overlay with the chosen area, in physical pixels of that monitor.
///
/// Must not run on the main thread: for a recording it opens the control bar
/// and frame windows, and creating a window from a synchronous command (which
/// Tauri runs on the main thread) deadlocks on Windows.
#[tauri::command]
async fn finish_capture(
    app: AppHandle,
    monitor: usize,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<Option<CaptureItem>, String> {
    tauri::async_runtime::spawn_blocking(move || capture::finish(&app, monitor, x, y, width, height))
        .await
        .map_err(|e| e.to_string())?
}

/// State of the recording, for the control bar.
#[tauri::command]
fn recorder_status(app: AppHandle) -> recorder::Status {
    recorder::status(&app)
}

/// Off the main thread: opening the audio devices can take a moment.
#[tauri::command]
async fn recorder_start(app: AppHandle, options: recorder::StartOptions) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || recorder::start(&app, options))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn recorder_pause(app: AppHandle, paused: bool) -> Result<(), String> {
    recorder::set_paused(&app, paused)
}

/// Stops and saves. Finishing the file can take a moment, so off the main thread.
#[tauri::command]
async fn recorder_stop(app: AppHandle) -> Result<CaptureItem, String> {
    tauri::async_runtime::spawn_blocking(move || recorder::stop(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn recorder_cancel(app: AppHandle) {
    let _ = tauri::async_runtime::spawn_blocking(move || recorder::cancel(&app)).await;
}

/// Called by the overlay when the user presses Esc.
#[tauri::command]
fn cancel_capture(app: AppHandle) {
    capture::cancel(&app);
}

/// Saved captures, newest first.
#[tauri::command]
async fn media_info(app: AppHandle, file_name: String) -> Result<trim::MediaInfo, String> {
    tauri::async_runtime::spawn_blocking(move || capture::media_info(&app, &file_name))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn trim_video(
    app: AppHandle,
    file_name: String,
    start_ms: u64,
    end_ms: u64,
    replace: bool,
) -> Result<CaptureItem, String> {
    tauri::async_runtime::spawn_blocking(move || capture::trim(&app, &file_name, start_ms, end_ms, replace))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_captures(app: AppHandle) -> Result<Vec<CaptureItem>, String> {
    capture::list(&app, 500)
}

/// Saves an edited capture. The body is the PNG; the `x-file-name` header
/// (URI-encoded) names the capture and `x-copy: 1` also copies it.
#[tauri::command]
fn save_edited(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<CaptureItem, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("Expected PNG bytes".into());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|v| percent_encoding::percent_decode_str(v).decode_utf8_lossy().into_owned())
    };
    let name = header("x-file-name").ok_or("Missing x-file-name header")?;
    let copy = header("x-copy").is_some_and(|v| v == "1");
    capture::save_edited(&app, &name, png, copy)
}

/// Stores an image file's bytes for use in the editor.
#[tauri::command]
fn save_asset(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Asset, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected image bytes".into());
    };
    capture::save_asset(&app, bytes)
}

/// Stores the clipboard image for use in the editor.
#[tauri::command]
fn asset_from_clipboard(app: AppHandle) -> Result<Asset, String> {
    capture::asset_from_clipboard(&app)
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

/// Current settings, plus the default captures folder for display.
#[tauri::command]
fn get_settings(app: AppHandle) -> serde_json::Value {
    let mut v = serde_json::to_value(settings::get(&app)).unwrap_or_default();
    if let Ok(dir) = capture::default_captures_dir(&app) {
        v["defaultSaveDir"] = dir.to_string_lossy().into_owned().into();
    }
    v
}

/// Validates, applies and stores new settings. Returns what was stored.
#[tauri::command]
fn set_settings(app: AppHandle, settings: Settings) -> Result<Settings, String> {
    let old = settings::get(&app);
    let mut new = settings;

    if new.region_hotkey.trim().is_empty() {
        new.region_hotkey = settings::DEFAULT_REGION_HOTKEY.into();
    }
    let hotkeys_changed = new.region_hotkey != old.region_hotkey
        || new.window_hotkey != old.window_hotkey
        || new.video_hotkey != old.video_hotkey
        || new.text_hotkey != old.text_hotkey;
    if hotkeys_changed {
        let keys = [&new.region_hotkey, &new.window_hotkey, &new.video_hotkey, &new.text_hotkey];
        for (i, a) in keys.iter().enumerate() {
            for b in &keys[i + 1..] {
                if !a.is_empty() && !b.is_empty() && same_shortcut(a, b) {
                    return Err("Each capture shortcut must be different".into());
                }
            }
        }
        register_hotkeys(&app, &new).map_err(|e| {
            // Put the old ones back so capture keeps working.
            let _ = register_hotkeys(&app, &old);
            format!("This shortcut cannot be used: {e}")
        })?;
    }

    if let Some(dir) = new.save_dir.as_deref().filter(|d| !d.trim().is_empty()) {
        std::fs::create_dir_all(dir).map_err(|e| format!("Cannot use this folder: {e}"))?;
    }

    if new.launch_at_startup != old.launch_at_startup {
        let launcher = app.autolaunch();
        let result = if new.launch_at_startup {
            launcher.enable()
        } else {
            launcher.disable()
        };
        result.map_err(|e| format!("Could not change start-up setting: {e}"))?;
    }

    settings::store(&app, &new)?;
    if new.language != old.language || hotkeys_changed {
        tray::refresh(&app);
    }
    let _ = app.emit("settings-changed", &new);
    Ok(new)
}

// ---------------------------------------------------------------------------
// App

/// Brings the main window to the front, optionally on a page.
pub fn show_main(app: &AppHandle, page: Option<&str>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    if let Some(page) = page {
        let _ = app.emit("navigate", page);
    }
}

/// Starts a capture from the tray or a hotkey.
pub fn trigger_capture(app: &AppHandle, mode: Mode) {
    // The recording shortcut also stops a recording.
    if mode == Mode::Video && recorder::is_busy(app) {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            if recorder::status(&app).state == "ready" {
                recorder::cancel(&app);
            } else if let Err(e) = recorder::stop(&app) {
                eprintln!("stopping the recording failed: {e}");
            }
        });
        return;
    }
    if recorder::is_busy(app) {
        return; // no screenshots in the middle of a recording
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = capture::start(app, mode).await {
            eprintln!("capture failed: {e}");
        }
    });
}

/// Which capture each registered global shortcut starts.
#[derive(Default)]
struct Hotkeys(Mutex<Vec<(Shortcut, Mode)>>);

fn same_shortcut(a: &str, b: &str) -> bool {
    match (a.parse::<Shortcut>(), b.parse::<Shortcut>()) {
        (Ok(a), Ok(b)) => a == b,
        _ => a.eq_ignore_ascii_case(b),
    }
}

/// Replaces the global capture shortcuts with the ones in `s`.
fn register_hotkeys(app: &AppHandle, s: &Settings) -> Result<(), String> {
    let mut wanted = vec![(s.region_hotkey.as_str(), Mode::Region)];
    if !s.window_hotkey.trim().is_empty() {
        wanted.push((s.window_hotkey.as_str(), Mode::Window));
    }
    if !s.video_hotkey.trim().is_empty() {
        wanted.push((s.video_hotkey.as_str(), Mode::Video));
    }
    if !s.text_hotkey.trim().is_empty() {
        wanted.push((s.text_hotkey.as_str(), Mode::Text));
    }
    let mut parsed = Vec::new();
    for (accel, mode) in wanted {
        let shortcut: Shortcut = accel.parse().map_err(|e| format!("{accel}: {e}"))?;
        parsed.push((shortcut, mode));
    }

    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut registered = Vec::new();
    let mut error = None;
    for (shortcut, mode) in parsed {
        match gs.register(shortcut) {
            Ok(()) => registered.push((shortcut, mode)),
            Err(e) => error = Some(format!("{shortcut}: {e}")),
        }
    }
    *app.state::<Hotkeys>().0.lock().unwrap() = registered;
    error.map_or(Ok(()), Err)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must come first: a second launch just shows the running app.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app, None);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().arg(HIDDEN_ARG).build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() != ShortcutState::Pressed {
                        return;
                    }
                    let mode = app
                        .state::<Hotkeys>()
                        .0
                        .lock()
                        .unwrap()
                        .iter()
                        .find(|(s, _)| s == shortcut)
                        .map(|(_, m)| *m);
                    if let Some(mode) = mode {
                        trigger_capture(app, mode);
                    }
                })
                .build(),
        )
        .manage(CaptureState::default())
        .manage(SettingsState::default())
        .manage(Hotkeys::default())
        .manage(recorder::RecorderState::default())
        .register_asynchronous_uri_scheme_protocol(capture::SCHEME, capture::handle_protocol)
        .setup(|app| {
            let handle = app.handle();
            let loaded = settings::load(handle);
            *handle.state::<SettingsState>().0.lock().unwrap() = loaded.clone();

            if let Err(e) = register_hotkeys(handle, &loaded) {
                // Whatever could be registered is; the rest is reported here.
                eprintln!("could not register a capture shortcut: {e}");
            }

            tray::create(handle)?;

            let hidden = std::env::args().any(|a| a == HIDDEN_ARG);
            if !hidden {
                show_main(handle, None);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && settings::get(window.app_handle()).close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            system_locale,
            start_capture,
            capture_windows,
            finish_capture,
            recorder_status,
            recorder_start,
            recorder_pause,
            recorder_stop,
            recorder_cancel,
            cancel_capture,
            list_captures,
            media_info,
            copy_text,
            trim_video,
            open_capture,
            reveal_capture,
            open_captures_folder,
            save_edited,
            save_asset,
            asset_from_clipboard,
            save_doc,
            load_doc,
            copy_capture,
            get_settings,
            set_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Shotwright");
}

#[cfg(test)]
mod tests {
    #[test]
    fn default_shortcut_parses() {
        let parsed: Result<tauri_plugin_global_shortcut::Shortcut, _> =
            crate::settings::DEFAULT_REGION_HOTKEY.parse();
        assert!(parsed.is_ok());
    }

    #[test]
    fn default_window_shortcut_parses_and_differs() {
        let parsed: Result<tauri_plugin_global_shortcut::Shortcut, _> =
            crate::settings::DEFAULT_WINDOW_HOTKEY.parse();
        assert!(parsed.is_ok());
        assert!(!super::same_shortcut(
            crate::settings::DEFAULT_REGION_HOTKEY,
            crate::settings::DEFAULT_WINDOW_HOTKEY
        ));
        assert!(super::same_shortcut("Ctrl+Shift+A", "control+shift+KeyA"));
        let video: Result<tauri_plugin_global_shortcut::Shortcut, _> =
            crate::settings::DEFAULT_VIDEO_HOTKEY.parse();
        assert!(video.is_ok());
        assert!(!super::same_shortcut(
            crate::settings::DEFAULT_REGION_HOTKEY,
            crate::settings::DEFAULT_VIDEO_HOTKEY
        ));
        let text: Result<tauri_plugin_global_shortcut::Shortcut, _> =
            crate::settings::DEFAULT_TEXT_HOTKEY.parse();
        assert!(text.is_ok());
        let all = [
            crate::settings::DEFAULT_REGION_HOTKEY,
            crate::settings::DEFAULT_WINDOW_HOTKEY,
            crate::settings::DEFAULT_VIDEO_HOTKEY,
            crate::settings::DEFAULT_TEXT_HOTKEY,
        ];
        for (i, a) in all.iter().enumerate() {
            for b in &all[i + 1..] {
                assert!(!super::same_shortcut(a, b), "{a} = {b}");
            }
        }
    }

    #[test]
    fn recorded_shortcuts_parse() {
        for s in ["Ctrl+Shift+A", "Alt+F2", "Ctrl+Alt+PrintScreen", "Shift+F12", "Ctrl+Shift+Digit1"] {
            let parsed: Result<tauri_plugin_global_shortcut::Shortcut, _> = s.parse();
            assert!(parsed.is_ok(), "{s}");
        }
    }
}
