//! System tray icon and menu.

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Wry,
};

use crate::settings::{self, Language};

const TRAY_ID: &str = "main";

struct Labels {
    capture: &'static str,
    capture_window: &'static str,
    record: &'static str,
    scroll: &'static str,
    text: &'static str,
    open: &'static str,
    settings: &'static str,
    quit: &'static str,
}

fn labels(app: &AppHandle) -> Labels {
    let turkish = match settings::get(app).language {
        Language::Tr => true,
        Language::En => false,
        Language::System => sys_locale::get_locale()
            .is_some_and(|l| l.to_lowercase().starts_with("tr")),
    };
    if turkish {
        Labels {
            capture: "Alan yakala",
            capture_window: "Pencere yakala",
            record: "Ekranı kaydet",
            scroll: "Kaydırmalı yakala",
            text: "Metni kopyala (OCR)",
            open: "Shotwright'ı aç",
            settings: "Ayarlar",
            quit: "Çıkış",
        }
    } else {
        Labels {
            capture: "Capture region",
            capture_window: "Capture window",
            record: "Record screen",
            scroll: "Scrolling capture",
            text: "Grab text (OCR)",
            open: "Open Shotwright",
            settings: "Settings",
            quit: "Quit",
        }
    }
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let l = labels(app);
    let s = settings::get(app);
    let pretty = |h: &str| h.replace("CommandOrControl", "Ctrl").replace("PrintScreen", "PrtSc");
    let region_key = pretty(&s.region_hotkey);
    let window_key = pretty(&s.window_hotkey);
    let window_key = (!window_key.is_empty()).then_some(window_key);
    let video_key = pretty(&s.video_hotkey);
    let video_key = (!video_key.is_empty()).then_some(video_key);
    let text_key = pretty(&s.text_hotkey);
    let text_key = (!text_key.is_empty()).then_some(text_key);
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "capture", l.capture, true, Some(region_key.as_str()))?,
            &MenuItem::with_id(app, "capture-window", l.capture_window, true, window_key.as_deref())?,
            &MenuItem::with_id(app, "scroll", l.scroll, true, None::<&str>)?,
            &MenuItem::with_id(app, "text", l.text, true, text_key.as_deref())?,
            &MenuItem::with_id(app, "record", l.record, true, video_key.as_deref())?,
            &MenuItem::with_id(app, "open", l.open, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "settings", l.settings, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", l.quit, true, None::<&str>)?,
        ],
    )
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Shotwright")
        .menu(&build_menu(app)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "capture" => crate::trigger_capture(app, crate::capture::Mode::Region),
            "capture-window" => crate::trigger_capture(app, crate::capture::Mode::Window),
            "record" => crate::trigger_capture(app, crate::capture::Mode::Video),
            "scroll" => crate::trigger_capture(app, crate::capture::Mode::Scroll),
            "text" => crate::trigger_capture(app, crate::capture::Mode::Text),
            "open" => crate::show_main(app, None),
            "settings" => crate::show_main(app, Some("settings")),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                crate::show_main(tray.app_handle(), None);
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Rebuilds the menu, e.g. after the language or shortcut changed.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), build_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}
