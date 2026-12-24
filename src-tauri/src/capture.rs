//! Region capture: freeze every monitor, let the user pick an area on an
//! overlay window, then crop, copy to the clipboard and save as PNG.

use std::{
    borrow::Cow,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime},
};

use serde::Serialize;
use tauri::{
    http::{header, Request, Response, StatusCode},
    image::Image,
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, UriSchemeContext,
    UriSchemeResponder, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use xcap::image::{
    codecs::png::{CompressionType, FilterType, PngEncoder},
    imageops, ExtendedColorType, ImageEncoder, RgbaImage,
};

/// Custom URI scheme the webviews use to load frozen screens and saved captures.
pub const SCHEME: &str = "shot";
const OVERLAY_PREFIX: &str = "overlay-";

/// One frozen monitor image, and the windows visible on it.
struct Frozen {
    image: RgbaImage,
    windows: Vec<WindowRect>,
    /// Monitor position on the desktop (physical pixels) and its scale factor.
    origin: (i32, i32),
    scale: f64,
}

/// How a capture was started.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// Drag an area, or click a window.
    Region,
    /// Click a window.
    Window,
    /// Pick an area or a window to record.
    Video,
    /// Pick an area or a window to scroll through and capture whole.
    Scroll,
    /// Pick an area and copy the text in it (OCR).
    Text,
}

impl Mode {
    fn as_str(self) -> &'static str {
        match self {
            Mode::Region => "region",
            Mode::Window => "window",
            Mode::Video => "video",
            Mode::Scroll => "scroll",
            Mode::Text => "text",
        }
    }
}

/// A window's visible bounds on one monitor, in that monitor's physical pixels.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowRect {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub title: String,
    pub app: String,
}

/// A top-level window in desktop coordinates (physical pixels).
#[derive(Clone, Debug)]
struct DesktopWindow {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    title: String,
    app: String,
}

/// Clips desktop windows (top-most first) to one monitor and makes them local
/// to it. Windows that do not touch the monitor, or barely do, are dropped.
fn windows_on_monitor(windows: &[DesktopWindow], mx: i32, my: i32, mw: u32, mh: u32) -> Vec<WindowRect> {
    let (mr, mb) = (mx + mw as i32, my + mh as i32);
    windows
        .iter()
        .filter_map(|w| {
            let left = w.x.max(mx);
            let top = w.y.max(my);
            let right = (w.x + w.w as i32).min(mr);
            let bottom = (w.y + w.h as i32).min(mb);
            if right - left < 16 || bottom - top < 16 {
                return None;
            }
            Some(WindowRect {
                x: (left - mx) as u32,
                y: (top - my) as u32,
                w: (right - left) as u32,
                h: (bottom - top) as u32,
                title: w.title.clone(),
                app: w.app.clone(),
            })
        })
        .collect()
}

/// State of the capture currently on screen, if any.
#[derive(Default)]
pub struct CaptureState {
    session: Mutex<Option<Session>>,
}

struct Session {
    screens: Vec<Frozen>,
    mode: Mode,
    main_was_visible: bool,
}

/// Sent to the main window when a capture is saved.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureEvent<'a> {
    item: &'a CaptureItem,
    open_editor: bool,
}

/// Sent to the main window with the text read from an area.
#[derive(Clone, Serialize)]
struct TextEvent {
    text: String,
    error: Option<String>,
}

/// A capture saved to disk, as shown in the library.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureItem {
    /// "image", "video" or "gif".
    pub kind: String,
    pub file_name: String,
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub created_ms: u64,
}

/// Default folder for captures: `Pictures/Shotwright`.
pub fn default_captures_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let base = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| e.to_string())?;
    Ok(base.join("Shotwright"))
}

/// Folder where captures are saved (from the settings, or the default).
pub fn captures_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = match crate::settings::get(app).save_dir {
        Some(d) if !d.trim().is_empty() => PathBuf::from(d),
        _ => default_captures_dir(app)?,
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Starts a region capture. Safe to call from the hotkey or from the UI.
pub async fn start<R: Runtime>(app: AppHandle<R>, mode: Mode) -> Result<(), String> {
    let state = app.state::<CaptureState>();
    if state.session.lock().unwrap().is_some() {
        return Ok(()); // a capture is already on screen
    }

    // Hide our own window so it is not part of the screenshot.
    let main = app.get_webview_window("main");
    let main_was_visible = main
        .as_ref()
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if main_was_visible {
        if let Some(w) = &main {
            let _ = w.hide();
        }
        tokio_sleep(Duration::from_millis(180)).await;
    }

    // Grab every monitor at once so the picture is consistent.
    let grabbed = tauri::async_runtime::spawn_blocking(grab_monitors)
        .await
        .map_err(|e| e.to_string())?;
    let grabbed = match grabbed {
        Ok(g) if !g.is_empty() => g,
        Ok(_) => return restore_main(&app, main_was_visible, "No monitors found"),
        Err(e) => return restore_main(&app, main_was_visible, &e),
    };

    let tauri_monitors = app.available_monitors().map_err(|e| e.to_string())?;

    let mut screens = Vec::with_capacity(grabbed.len());
    let mut placements = Vec::with_capacity(grabbed.len());
    for (i, g) in grabbed.into_iter().enumerate() {
        // Place the overlay on the matching Tauri monitor (physical pixels).
        let (pos, size, scale) = tauri_monitors
            .iter()
            .find(|m| m.position().x == g.x && m.position().y == g.y)
            .or_else(|| {
                tauri_monitors.iter().find(|m| {
                    let s = m.scale_factor();
                    (m.position().x as f64 / s).round() as i32 == g.x
                        && (m.position().y as f64 / s).round() as i32 == g.y
                })
            })
            .or_else(|| tauri_monitors.get(i))
            .map(|m| (*m.position(), *m.size(), m.scale_factor()))
            .unwrap_or((
                PhysicalPosition::new(g.x, g.y),
                PhysicalSize::new(g.image.width(), g.image.height()),
                1.0,
            ));
        placements.push((pos, size));
        let windows = windows_on_monitor(&g.windows, g.x, g.y, g.image.width(), g.image.height());
        screens.push(Frozen { image: g.image, windows, origin: (g.x, g.y), scale });
    }

    *state.session.lock().unwrap() = Some(Session {
        screens,
        mode,
        main_was_visible,
    });

    for (i, (pos, size)) in placements.into_iter().enumerate() {
        let label = format!("{OVERLAY_PREFIX}{i}");
        let url = WebviewUrl::App(format!("index.html#/overlay?m={i}&mode={}", mode.as_str()).into());
        let window = WebviewWindowBuilder::new(&app, &label, url)
            .title("Shotwright capture")
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .shadow(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;
        let _ = window.set_position(pos);
        let _ = window.set_size(size);
        // The page shows the window once the frozen image has loaded.
    }

    Ok(())
}

/// Crops the chosen area of monitor `monitor`, copies it and saves it.
/// For a video capture, shows the recording controls for that area instead
/// (and returns `None`).
pub fn finish<R: Runtime>(
    app: &AppHandle<R>,
    monitor: usize,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
) -> Result<Option<CaptureItem>, String> {
    let session = take_session(app)?;
    close_overlays(app);

    let frozen = session
        .screens
        .get(monitor)
        .ok_or("Unknown monitor")?;
    let img = &frozen.image;
    let x = x.min(img.width().saturating_sub(1));
    let y = y.min(img.height().saturating_sub(1));
    let width = width.clamp(1, img.width() - x);
    let height = height.clamp(1, img.height() - y);

    if session.mode == Mode::Video {
        let target = crate::recorder::Target {
            monitor_x: frozen.origin.0,
            monitor_y: frozen.origin.1,
            monitor_w: img.width(),
            monitor_h: img.height(),
            scale: frozen.scale,
            x,
            y,
            w: width,
            h: height,
            main_was_visible: session.main_was_visible,
        };
        if let Err(e) = crate::recorder::prepare(app, target) {
            show_main_if(app, session.main_was_visible);
            return Err(e);
        }
        return Ok(None);
    }

    if session.mode == Mode::Text {
        let cropped = imageops::crop_imm(img, x, y, width, height).to_image();
        let result = crate::ocr::recognize(&cropped);
        if let Ok(text) = &result {
            if !text.is_empty() {
                let _ = app.clipboard().write_text(text.clone());
            }
        }
        let event = match result {
            Ok(text) => TextEvent { text, error: None },
            Err(e) => TextEvent { text: String::new(), error: Some(e) },
        };
        let _ = app.emit("text-captured", event);
        show_main_if(app, true);
        return Ok(None);
    }

    let cropped = if session.mode == Mode::Scroll {
        // The overlay windows must be gone before the page can be scrolled.
        std::thread::sleep(Duration::from_millis(350));
        match crate::scroll::run(frozen.origin, x, y, width, height) {
            Ok(img) => img,
            Err(e) => {
                show_main_if(app, session.main_was_visible);
                return Err(e);
            }
        }
    } else {
        imageops::crop_imm(img, x, y, width, height).to_image()
    };

    let result = save_and_copy(app, &cropped);
    let item = match result {
        Ok(item) => item,
        Err(e) => {
            show_main_if(app, session.main_was_visible);
            return Err(e);
        }
    };
    let open_editor =
        crate::settings::get(app).after_capture == crate::settings::AfterCapture::Editor;
    announce(app, &item, open_editor);
    // Show the editor, or go back to how things were.
    show_main_if(app, open_editor || session.main_was_visible);
    Ok(Some(item))
}

/// Tells the main window about a new capture (and whether to open it).
pub fn announce<R: Runtime>(app: &AppHandle<R>, item: &CaptureItem, open_editor: bool) {
    let _ = app.emit("capture-saved", CaptureEvent { item, open_editor });
}

/// Shows the main window again when `visible`.
pub fn show_main<R: Runtime>(app: &AppHandle<R>, visible: bool) {
    show_main_if(app, visible);
}

/// Size of a recording, kept next to it (videos have no cheap way to read it).
#[derive(Serialize, serde::Deserialize)]
struct VideoMeta {
    width: u32,
    height: u32,
}

/// Library entry for a finished recording.
pub fn video_item<R: Runtime>(
    app: &AppHandle<R>,
    path: &std::path::Path,
    format: crate::recorder::VideoFormat,
    width: u32,
    height: u32,
) -> Result<CaptureItem, String> {
    let file_name = path
        .file_name()
        .ok_or("Bad path")?
        .to_string_lossy()
        .into_owned();
    if let Ok(dir) = meta_dir(app) {
        let meta = serde_json::to_string(&VideoMeta { width, height }).unwrap_or_default();
        let _ = std::fs::write(dir.join(format!("{file_name}.meta.json")), meta);
    }
    Ok(CaptureItem {
        kind: match format {
            crate::recorder::VideoFormat::Mp4 => "video",
            crate::recorder::VideoFormat::Gif => "gif",
        }
        .into(),
        file_name,
        path: path.to_string_lossy().into_owned(),
        width,
        height,
        created_ms: chrono::Local::now().timestamp_millis() as u64,
    })
}

/// "image", "video" or "gif", from a file name; `None` for other files.
fn kind_of(name: &str) -> Option<&'static str> {
    let ext = name.rsplit('.').next()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image"),
        "mp4" => Some("video"),
        "gif" => Some("gif"),
        _ => None,
    }
}

/// The windows on monitor `monitor` of the capture on screen, top-most first,
/// and how the capture was started.
pub fn windows<R: Runtime>(app: &AppHandle<R>, monitor: usize) -> (Mode, Vec<WindowRect>) {
    let state = app.state::<CaptureState>();
    let guard = state.session.lock().unwrap();
    match guard.as_ref() {
        Some(s) => (
            s.mode,
            s.screens.get(monitor).map(|f| f.windows.clone()).unwrap_or_default(),
        ),
        None => (Mode::Region, Vec::new()),
    }
}

/// Throws the current capture away.
pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    let session = app.state::<CaptureState>().session.lock().unwrap().take();
    close_overlays(app);
    if let Some(s) = session {
        show_main_if(app, s.main_was_visible);
    }
}

/// Lists saved captures, newest first.
pub fn list<R: Runtime>(app: &AppHandle<R>, limit: usize) -> Result<Vec<CaptureItem>, String> {
    let dir = captures_dir(app)?;
    let meta = meta_dir(app).ok();
    let mut items: Vec<CaptureItem> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let path = e.path();
            let kind = kind_of(&path.file_name()?.to_string_lossy())?;
            let created_ms = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let name = path.file_name()?.to_string_lossy().into_owned();
            let (width, height) = match kind {
                "image" => xcap::image::image_dimensions(&path).unwrap_or((0, 0)),
                _ => meta
                    .as_ref()
                    .and_then(|d| std::fs::read_to_string(d.join(format!("{name}.meta.json"))).ok())
                    .and_then(|s| serde_json::from_str::<VideoMeta>(&s).ok())
                    .map(|m| (m.width, m.height))
                    .unwrap_or((0, 0)),
            };
            Some(CaptureItem {
                kind: kind.into(),
                file_name: path.file_name()?.to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                width,
                height,
                created_ms,
            })
        })
        .collect();
    items.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
    items.truncate(limit);
    Ok(items)
}

/// Length and possible cut points of a recording.
pub fn media_info<R: Runtime>(app: &AppHandle<R>, file_name: &str) -> Result<crate::trim::MediaInfo, String> {
    let path = capture_path(app, file_name)?;
    match kind_of(file_name) {
        Some("video") => crate::trim::mp4_info(&path),
        Some("gif") => crate::trim::gif_info(&path),
        _ => Err("Not a recording".into()),
    }
}

/// Cuts a recording down to `start_ms`..`end_ms`, either into a new file next
/// to it ("…_trim") or in place.
pub fn trim<R: Runtime>(
    app: &AppHandle<R>,
    file_name: &str,
    start_ms: u64,
    end_ms: u64,
    replace: bool,
) -> Result<CaptureItem, String> {
    let src = capture_path(app, file_name)?;
    let kind = kind_of(file_name).ok_or("Not a recording")?;
    let (stem, ext) = file_name.rsplit_once('.').ok_or("Bad file name")?;
    let dir = captures_dir(app)?;
    let target = if replace {
        src.clone()
    } else {
        let mut n = 1;
        loop {
            let name = if n == 1 { format!("{stem}_trim.{ext}") } else { format!("{stem}_trim{n}.{ext}") };
            let p = dir.join(&name);
            if !p.exists() {
                break p;
            }
            n += 1;
        }
    };
    let tmp = dir.join(format!(".{stem}.trimming.{ext}"));
    let result = match kind {
        "video" => crate::trim::trim_mp4(&src, &tmp, start_ms, end_ms),
        "gif" => crate::trim::trim_gif(&src, &tmp, start_ms, end_ms),
        _ => Err("Not a recording".into()),
    };
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    if replace {
        // Windows will not rename over an existing file.
        std::fs::remove_file(&target).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            e.to_string()
        })?;
    }
    std::fs::rename(&tmp, &target).map_err(|e| e.to_string())?;

    let name = target.file_name().ok_or("Bad path")?.to_string_lossy().into_owned();
    let (width, height) = meta_dir(app)
        .ok()
        .and_then(|d| {
            let meta = std::fs::read_to_string(d.join(format!("{file_name}.meta.json"))).ok()?;
            if !replace {
                let _ = std::fs::write(d.join(format!("{name}.meta.json")), &meta);
            }
            serde_json::from_str::<VideoMeta>(&meta).ok()
        })
        .map(|m| (m.width, m.height))
        .unwrap_or((0, 0));
    Ok(CaptureItem {
        kind: kind.into(),
        file_name: name,
        path: target.to_string_lossy().into_owned(),
        width,
        height,
        created_ms: chrono::Local::now().timestamp_millis() as u64,
    })
}

/// Resolves a library file name to its path, refusing anything outside the folder.
pub fn capture_path<R: Runtime>(app: &AppHandle<R>, file_name: &str) -> Result<PathBuf, String> {
    if file_name.is_empty()
        || file_name.contains(['/', '\\'])
        || file_name.contains("..")
    {
        return Err("Invalid file name".into());
    }
    Ok(captures_dir(app)?.join(file_name))
}

/// Hidden folder next to the captures that keeps the untouched original of
/// every edited capture and its editable annotation layer.
fn meta_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = captures_dir(app)?.join(".shotwright");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// The unedited image of a capture: the saved original if it was edited,
/// otherwise the capture itself.
pub fn original_path<R: Runtime>(app: &AppHandle<R>, file_name: &str) -> Result<PathBuf, String> {
    let capture = capture_path(app, file_name)?;
    let original = meta_dir(app)?.join(format!("{file_name}.orig.png"));
    Ok(if original.exists() { original } else { capture })
}

/// Saves an edited capture (PNG bytes from the editor), keeping the original
/// the first time, and copies the result to the clipboard.
pub fn save_edited<R: Runtime>(
    app: &AppHandle<R>,
    file_name: &str,
    png: &[u8],
    copy: bool,
) -> Result<CaptureItem, String> {
    let path = capture_path(app, file_name)?;
    if !path.exists() {
        return Err("Capture not found".into());
    }
    let original = meta_dir(app)?.join(format!("{file_name}.orig.png"));
    if !original.exists() {
        std::fs::copy(&path, &original).map_err(|e| e.to_string())?;
    }

    let img = xcap::image::load_from_memory(png)
        .map_err(|e| e.to_string())?
        .to_rgba8();
    if copy {
        copy_rgba(app, &img)?;
    }
    std::fs::write(&path, png).map_err(|e| e.to_string())?;

    Ok(CaptureItem {
        kind: "image".into(),
        file_name: file_name.to_string(),
        path: path.to_string_lossy().into_owned(),
        width: img.width(),
        height: img.height(),
        created_ms: chrono::Local::now().timestamp_millis() as u64,
    })
}

/// Stores the editor's annotation layer (JSON) for a capture.
pub fn save_doc<R: Runtime>(app: &AppHandle<R>, file_name: &str, doc: &str) -> Result<(), String> {
    capture_path(app, file_name)?; // validates the name
    let path = meta_dir(app)?.join(format!("{file_name}.json"));
    std::fs::write(path, doc).map_err(|e| e.to_string())
}

/// Reads the editor's annotation layer for a capture, if it has one.
pub fn load_doc<R: Runtime>(app: &AppHandle<R>, file_name: &str) -> Result<Option<String>, String> {
    capture_path(app, file_name)?;
    let path = meta_dir(app)?.join(format!("{file_name}.json"));
    Ok(std::fs::read_to_string(path).ok())
}

/// An image placed into a capture in the editor.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: String,
    pub width: u32,
    pub height: u32,
}

/// Stores an image (any common format) for use in the editor, as PNG.
pub fn save_asset<R: Runtime>(app: &AppHandle<R>, bytes: &[u8]) -> Result<Asset, String> {
    let img = xcap::image::load_from_memory(bytes)
        .map_err(|_| "This file is not a supported image".to_string())?
        .to_rgba8();
    store_asset(app, &img)
}

fn store_asset<R: Runtime>(app: &AppHandle<R>, img: &RgbaImage) -> Result<Asset, String> {
    let dir = meta_dir(app)?.join("assets");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let id = format!(
        "{}{:04x}",
        chrono::Local::now().format("%Y%m%d%H%M%S%3f"),
        std::process::id() as u16 ^ (img.width() as u16).wrapping_mul(31)
    );
    std::fs::write(dir.join(format!("{id}.png")), encode_png(img, CompressionType::Default)?)
        .map_err(|e| e.to_string())?;
    Ok(Asset {
        id,
        width: img.width(),
        height: img.height(),
    })
}

/// Stores the image currently on the clipboard as an editor asset.
pub fn asset_from_clipboard<R: Runtime>(app: &AppHandle<R>) -> Result<Asset, String> {
    let clip = app
        .clipboard()
        .read_image()
        .map_err(|_| "There is no image on the clipboard".to_string())?;
    let img = RgbaImage::from_raw(clip.width(), clip.height(), clip.rgba().to_vec())
        .ok_or("Could not read the clipboard image")?;
    store_asset(app, &img)
}

fn asset_path<R: Runtime>(app: &AppHandle<R>, id: &str) -> Option<PathBuf> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return None;
    }
    meta_dir(app).ok().map(|d| d.join("assets").join(format!("{id}.png")))
}

/// Copies a saved capture to the clipboard.
pub fn copy_capture<R: Runtime>(app: &AppHandle<R>, file_name: &str) -> Result<(), String> {
    let path = capture_path(app, file_name)?;
    let img = xcap::image::open(path).map_err(|e| e.to_string())?.to_rgba8();
    copy_rgba(app, &img)
}

fn copy_rgba<R: Runtime>(app: &AppHandle<R>, img: &RgbaImage) -> Result<(), String> {
    let clip = Image::new(img.as_raw(), img.width(), img.height());
    app.clipboard().write_image(&clip).map_err(|e| e.to_string())
}

/// Serves `frozen/<index>` (the frozen monitor image), `capture/<file>` (a
/// saved capture) and `original/<file>` (its unedited image) to the webviews.
pub fn handle_protocol<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let app = ctx.app_handle().clone();
    let raw = request.uri().path().trim_start_matches('/').to_string();
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    std::thread::spawn(move || {
        let path = percent_encoding::percent_decode_str(&raw)
            .decode_utf8_lossy()
            .into_owned();
        let response = match path.split_once('/') {
            Some(("frozen", index)) => serve_frozen(&app, index),
            Some(("original", name)) => original_path(&app, name)
                .ok()
                .and_then(|p| std::fs::read(p).ok())
                .map(png_response)
                .unwrap_or_else(not_found),
            Some(("asset", id)) => asset_path(&app, id)
                .and_then(|p| std::fs::read(p).ok())
                .map(png_response)
                .unwrap_or_else(not_found),
            Some(("capture", name)) => capture_path(&app, name)
                .ok()
                .and_then(|p| serve_file(&p, range.as_deref()))
                .unwrap_or_else(not_found),
            _ => not_found(),
        };
        responder.respond(response);
    });
}

// ---------------------------------------------------------------------------

struct Grabbed {
    x: i32,
    y: i32,
    image: RgbaImage,
    windows: Vec<DesktopWindow>,
}

/// Visible top-level windows of other apps, top-most first.
fn list_windows() -> Vec<DesktopWindow> {
    let own = std::process::id();
    let Ok(all) = xcap::Window::all() else {
        return Vec::new();
    };
    all.into_iter()
        .filter(|w| w.pid().map(|p| p != own).unwrap_or(false))
        .filter(|w| !w.is_minimized().unwrap_or(true))
        .filter_map(|w| {
            Some(DesktopWindow {
                x: w.x().ok()?,
                y: w.y().ok()?,
                w: w.width().ok()?,
                h: w.height().ok()?,
                title: w.title().unwrap_or_default(),
                app: w.app_name().unwrap_or_default(),
            })
        })
        .filter(|w| w.w >= 16 && w.h >= 16)
        .collect()
}

fn grab_monitors() -> Result<Vec<Grabbed>, String> {
    // List windows first: it is quick and matches what the screens show.
    let windows = list_windows();
    let monitors = xcap::Monitor::all().map_err(|e| e.to_string())?;
    let mut out = Vec::with_capacity(monitors.len());
    for m in monitors {
        let image = m.capture_image().map_err(|e| e.to_string())?;
        out.push(Grabbed {
            x: m.x().unwrap_or(0),
            y: m.y().unwrap_or(0),
            image,
            windows: windows.clone(),
        });
    }
    Ok(out)
}

fn serve_frozen<R: Runtime>(app: &AppHandle<R>, index: &str) -> Response<Cow<'static, [u8]>> {
    let Ok(index) = index.parse::<usize>() else {
        return not_found();
    };
    let state = app.state::<CaptureState>();
    let guard = state.session.lock().unwrap();
    let Some(frozen) = guard.as_ref().and_then(|s| s.screens.get(index)) else {
        return not_found();
    };
    // Fast compression: this image only lives for the length of one capture.
    match encode_png(&frozen.image, CompressionType::Fast) {
        Ok(bytes) => png_response(bytes),
        Err(_) => not_found(),
    }
}

fn save_and_copy<R: Runtime>(app: &AppHandle<R>, img: &RgbaImage) -> Result<CaptureItem, String> {
    let (width, height) = (img.width(), img.height());

    // Clipboard first: it is what the user is waiting for.
    if crate::settings::get(app).copy_after_capture {
        if let Err(e) = copy_rgba(app, img) {
            eprintln!("clipboard: {e}");
        }
    }

    let now = chrono::Local::now();
    let dir = captures_dir(app)?;
    let mut path = dir.join(format!("Shotwright_{}.png", now.format("%Y-%m-%d_%H-%M-%S")));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("Shotwright_{}_{n}.png", now.format("%Y-%m-%d_%H-%M-%S")));
        n += 1;
    }
    let bytes = encode_png(img, CompressionType::Default)?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;

    Ok(CaptureItem {
        kind: "image".into(),
        file_name: path.file_name().unwrap().to_string_lossy().into_owned(),
        path: path.to_string_lossy().into_owned(),
        width,
        height,
        created_ms: now.timestamp_millis() as u64,
    })
}

fn encode_png(img: &RgbaImage, compression: CompressionType) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    PngEncoder::new_with_quality(&mut bytes, compression, FilterType::Adaptive)
        .write_image(img.as_raw(), img.width(), img.height(), ExtendedColorType::Rgba8)
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn take_session<R: Runtime>(app: &AppHandle<R>) -> Result<Session, String> {
    app.state::<CaptureState>()
        .session
        .lock()
        .unwrap()
        .take()
        .ok_or_else(|| "No capture in progress".to_string())
}

fn close_overlays<R: Runtime>(app: &AppHandle<R>) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(OVERLAY_PREFIX) {
            let _ = window.destroy();
        }
    }
}

fn show_main_if<R: Runtime>(app: &AppHandle<R>, visible: bool) {
    if visible {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.set_focus();
        }
    }
}

fn restore_main<R: Runtime>(app: &AppHandle<R>, visible: bool, err: &str) -> Result<(), String> {
    show_main_if(app, visible);
    Err(err.to_string())
}

/// Serves a library file with the right type, honouring `Range` (video seeking).
fn serve_file(path: &std::path::Path, range: Option<&str>) -> Option<Response<Cow<'static, [u8]>>> {
    use std::io::{Read, Seek, SeekFrom};
    const MAX_CHUNK: u64 = 4 * 1024 * 1024;

    let name = path.file_name()?.to_string_lossy().into_owned();
    let mime = match kind_of(&name)? {
        "video" => "video/mp4",
        "gif" => "image/gif",
        _ => "image/png",
    };
    let mut file = std::fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let builder = Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");

    if let Some((start, end)) = range.and_then(|r| parse_range(r, len)) {
        let end = end.min(start + MAX_CHUNK - 1);
        let mut buf = vec![0; (end - start + 1) as usize];
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_exact(&mut buf).ok()?;
        return builder
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{len}"))
            .body(Cow::Owned(buf))
            .ok();
    }
    let mut buf = Vec::with_capacity(len as usize);
    file.read_to_end(&mut buf).ok()?;
    builder.status(StatusCode::OK).body(Cow::Owned(buf)).ok()
}

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` → inclusive (start, end) within `len`.
fn parse_range(header: &str, len: u64) -> Option<(u64, u64)> {
    let spec = header.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (a, b) = spec.split_once('-')?;
    if len == 0 {
        return None;
    }
    let (start, end) = if a.is_empty() {
        let n: u64 = b.parse().ok()?;
        (len.saturating_sub(n), len - 1)
    } else {
        let start: u64 = a.parse().ok()?;
        let end = if b.is_empty() { len - 1 } else { b.parse::<u64>().ok()?.min(len - 1) };
        (start, end)
    };
    (start <= end && start < len).then_some((start, end))
}

fn png_response(bytes: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "image/png")
        .header(header::CACHE_CONTROL, "no-store")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(Cow::Owned(bytes))
        .unwrap()
}

fn not_found() -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .body(Cow::Borrowed(&[][..]))
        .unwrap()
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn win(x: i32, y: i32, w: u32, h: u32) -> DesktopWindow {
        DesktopWindow { x, y, w, h, title: "t".into(), app: "a".into() }
    }

    #[test]
    fn windows_are_clipped_and_made_local() {
        // Second monitor at x = 1920, 2560 x 1440.
        let list = [win(1800, 100, 400, 300), win(2000, -50, 300, 300), win(10, 10, 300, 300)];
        let got = windows_on_monitor(&list, 1920, 0, 2560, 1440);
        assert_eq!(got.len(), 2, "the window on the first monitor is dropped");
        assert_eq!((got[0].x, got[0].y, got[0].w, got[0].h), (0, 100, 280, 300));
        assert_eq!((got[1].x, got[1].y, got[1].w, got[1].h), (80, 0, 300, 250));
    }

    #[test]
    fn ranges_are_parsed() {
        assert_eq!(parse_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=900-5000", 1000), Some((900, 999)));
        assert_eq!(parse_range("bytes=1000-", 1000), None);
        assert_eq!(parse_range("items=0-1", 1000), None);
    }

    #[test]
    fn kinds_come_from_extensions() {
        assert_eq!(kind_of("a.PNG"), Some("image"));
        assert_eq!(kind_of("a.mp4"), Some("video"));
        assert_eq!(kind_of("a.gif"), Some("gif"));
        assert_eq!(kind_of("a.json"), None);
    }

    #[test]
    fn slivers_are_ignored() {
        let got = windows_on_monitor(&[win(1910, 0, 20, 500)], 1920, 0, 2560, 1440);
        assert!(got.is_empty());
    }
}
