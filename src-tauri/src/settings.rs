//! User settings, stored as JSON in the app's config folder.

use std::{path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

pub const DEFAULT_REGION_HOTKEY: &str = "CommandOrControl+PrintScreen";
pub const DEFAULT_WINDOW_HOTKEY: &str = "Shift+PrintScreen";
pub const DEFAULT_VIDEO_HOTKEY: &str = "CommandOrControl+Shift+PrintScreen";
pub const DEFAULT_TEXT_HOTKEY: &str = "CommandOrControl+Alt+PrintScreen";

/// What happens after a capture.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AfterCapture {
    /// Show the main window with the capture in the editor.
    Editor,
    /// Stay out of the way: the capture is saved (and copied) only.
    Nothing,
}

/// Interface language; `System` follows the OS language.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    System,
    En,
    Tr,
}

/// Colour theme; `System` follows the OS light/dark setting.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    System,
    Dark,
    Light,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub language: Language,
    pub theme: Theme,
    /// Global shortcut for a region capture, e.g. `CommandOrControl+PrintScreen`.
    pub region_hotkey: String,
    /// Global shortcut for a window capture; empty turns it off.
    pub window_hotkey: String,
    /// Global shortcut to start (and stop) a recording; empty turns it off.
    pub video_hotkey: String,
    /// Reads the text in an area (OCR); empty when turned off.
    pub text_hotkey: String,
    pub video_format: crate::recorder::VideoFormat,
    pub video_fps: u32,
    pub record_system_audio: bool,
    pub record_microphone: bool,
    pub record_cursor: bool,
    /// Where captures are saved; `None` means `Pictures/Shotwright`.
    pub save_dir: Option<String>,
    pub after_capture: AfterCapture,
    /// Copy a new capture to the clipboard straight away.
    pub copy_after_capture: bool,
    /// Copy the edited image to the clipboard after every change in the editor.
    pub auto_copy_edits: bool,
    /// Show the magnifier while selecting an area.
    pub show_magnifier: bool,
    /// Closing the window keeps Shotwright running in the tray.
    pub close_to_tray: bool,
    pub launch_at_startup: bool,
    /// Look for a new version when the app starts.
    pub check_updates: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: Language::System,
            theme: Theme::System,
            region_hotkey: DEFAULT_REGION_HOTKEY.into(),
            window_hotkey: DEFAULT_WINDOW_HOTKEY.into(),
            video_hotkey: DEFAULT_VIDEO_HOTKEY.into(),
            text_hotkey: DEFAULT_TEXT_HOTKEY.into(),
            video_format: crate::recorder::VideoFormat::Mp4,
            video_fps: 30,
            record_system_audio: true,
            record_microphone: false,
            record_cursor: true,
            save_dir: None,
            after_capture: AfterCapture::Editor,
            copy_after_capture: true,
            auto_copy_edits: true,
            show_magnifier: true,
            close_to_tray: true,
            launch_at_startup: false,
            check_updates: true,
        }
    }
}

#[derive(Default)]
pub struct SettingsState(pub Mutex<Settings>);

/// Current settings (a copy).
pub fn get<R: Runtime>(app: &AppHandle<R>) -> Settings {
    app.state::<SettingsState>().0.lock().unwrap().clone()
}

fn file<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

/// Reads the settings file; missing or broken files give the defaults.
pub fn load<R: Runtime>(app: &AppHandle<R>) -> Settings {
    file(app)
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn store<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> Result<(), String> {
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(file(app)?, json).map_err(|e| e.to_string())?;
    *app.state::<SettingsState>().0.lock().unwrap() = settings.clone();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let s: Settings = serde_json::from_str(r#"{"closeToTray": false}"#).unwrap();
        assert!(!s.close_to_tray);
        assert_eq!(s.region_hotkey, DEFAULT_REGION_HOTKEY);
        assert_eq!(s.after_capture, AfterCapture::Editor);
    }

    #[test]
    fn round_trips() {
        let s = Settings {
            save_dir: Some("D:\\Shots".into()),
            after_capture: AfterCapture::Nothing,
            ..Default::default()
        };
        let back: Settings = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(s, back);
    }
}
