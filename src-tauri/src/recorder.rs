//! Screen recording to MP4 (H.264 + AAC) or GIF.
//!
//! Flow: the capture overlay picks an area → `prepare` shows a frame around it
//! and a control bar → `start` records → `stop` saves (or `cancel`).
//! On Windows, frames come from Windows Graphics Capture and MP4 encoding is
//! done by Media Foundation, so nothing extra has to be installed.

use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewUrl,
    WebviewWindowBuilder,
};

use crate::{audio, capture::CaptureItem, settings};

pub const BAR_LABEL: &str = "recorder";
pub const FRAME_LABEL: &str = "rec-frame";
/// Control bar size in logical pixels.
const BAR_W: f64 = 600.0;
const BAR_H: f64 = 60.0;
/// Width of the frame drawn around the recorded area, in physical pixels.
const FRAME_PX: i32 = 3;
/// GIFs are kept small: at most this wide and this many frames per second.
#[cfg_attr(not(windows), allow(dead_code))]
const GIF_MAX_WIDTH: u32 = 960;
const GIF_MAX_FPS: u32 = 15;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum VideoFormat {
    Mp4,
    Gif,
}

impl VideoFormat {
    pub fn extension(self) -> &'static str {
        match self {
            VideoFormat::Mp4 => "mp4",
            VideoFormat::Gif => "gif",
        }
    }
}

/// What to record: an area of one monitor.
#[derive(Clone, Debug)]
pub struct Target {
    /// Monitor position and size on the desktop, physical pixels.
    pub monitor_x: i32,
    pub monitor_y: i32,
    pub monitor_w: u32,
    pub monitor_h: u32,
    pub scale: f64,
    /// Area inside the monitor, physical pixels.
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub main_was_visible: bool,
}

impl Target {
    /// The area with an even width and height (needed by H.264), inside the monitor.
    pub fn even_rect(&self) -> (u32, u32, u32, u32) {
        let x = self.x.min(self.monitor_w.saturating_sub(2));
        let y = self.y.min(self.monitor_h.saturating_sub(2));
        let w = self.w.min(self.monitor_w - x).max(2) & !1;
        let h = self.h.min(self.monitor_h - y).max(2) & !1;
        (x, y, w, h)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartOptions {
    pub format: VideoFormat,
    pub system_audio: bool,
    pub microphone: bool,
}

/// What the control bar shows.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// idle | ready | recording | paused | saving
    pub state: &'static str,
    pub elapsed_ms: u64,
    pub width: u32,
    pub height: u32,
    pub format: VideoFormat,
    /// Audio sources that opened ("system", "microphone").
    pub audio: Vec<&'static str>,
}

struct Active {
    target: Target,
    format: VideoFormat,
    path: PathBuf,
    started: Instant,
    paused_at: Option<Instant>,
    paused_total: Duration,
    paused: Arc<AtomicBool>,
    video: platform::Video,
    audio: Option<audio::AudioCapture>,
    audio_names: Vec<&'static str>,
}

impl Active {
    fn elapsed(&self) -> Duration {
        let paused_now = self.paused_at.map(|p| p.elapsed()).unwrap_or_default();
        self.started.elapsed().saturating_sub(self.paused_total + paused_now)
    }
}

#[derive(Default)]
enum Phase {
    #[default]
    Idle,
    Ready(Target),
    Recording(Box<Active>),
    Saving,
}

#[derive(Default)]
pub struct RecorderState(Mutex<Phase>);

pub fn is_busy<R: Runtime>(app: &AppHandle<R>) -> bool {
    !matches!(*app.state::<RecorderState>().0.lock().unwrap(), Phase::Idle)
}

pub fn status<R: Runtime>(app: &AppHandle<R>) -> Status {
    let s = settings::get(app);
    let phase = app.state::<RecorderState>();
    let phase = phase.0.lock().unwrap();
    let blank = |state| Status {
        state,
        elapsed_ms: 0,
        width: 0,
        height: 0,
        format: s.video_format,
        audio: Vec::new(),
    };
    match &*phase {
        Phase::Idle => blank("idle"),
        Phase::Saving => blank("saving"),
        Phase::Ready(t) => {
            let (_, _, w, h) = t.even_rect();
            Status { width: w, height: h, ..blank("ready") }
        }
        Phase::Recording(a) => {
            let (_, _, w, h) = a.target.even_rect();
            Status {
                state: if a.paused_at.is_some() { "paused" } else { "recording" },
                elapsed_ms: a.elapsed().as_millis() as u64,
                width: w,
                height: h,
                format: a.format,
                audio: a.audio_names.clone(),
            }
        }
    }
}

fn notify<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.emit("recorder-changed", status(app));
}

/// Shows the frame and the control bar for `target`.
pub fn prepare<R: Runtime>(app: &AppHandle<R>, target: Target) -> Result<(), String> {
    {
        let state = app.state::<RecorderState>();
        let mut phase = state.0.lock().unwrap();
        if !matches!(*phase, Phase::Idle) {
            return Err("A recording is already in progress".into());
        }
        *phase = Phase::Ready(target.clone());
    }
    if let Err(e) = open_windows(app, &target) {
        *app.state::<RecorderState>().0.lock().unwrap() = Phase::Idle;
        close_windows(app);
        return Err(e);
    }
    notify(app);
    Ok(())
}

/// Starts recording the prepared area.
pub fn start<R: Runtime>(app: &AppHandle<R>, opts: StartOptions) -> Result<(), String> {
    let target = {
        let state = app.state::<RecorderState>();
        let phase = state.0.lock().unwrap();
        match &*phase {
            Phase::Ready(t) => t.clone(),
            _ => return Err("Nothing to record".into()),
        }
    };

    // Remember the choices for next time.
    let mut s = settings::get(app);
    s.video_format = opts.format;
    s.record_system_audio = opts.system_audio;
    s.record_microphone = opts.microphone;
    let _ = settings::store(app, &s);

    let dir = crate::capture::captures_dir(app)?;
    let stamp = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    let ext = opts.format.extension();
    let mut path = dir.join(format!("Shotwright_{stamp}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("Shotwright_{stamp}_{n}.{ext}"));
        n += 1;
    }

    let paused = Arc::new(AtomicBool::new(false));
    let mut audio = if opts.format == VideoFormat::Mp4 {
        audio::start(opts.system_audio, opts.microphone, paused.clone())
    } else {
        None
    };
    let audio_names = audio.as_ref().map(|a| a.sources.clone()).unwrap_or_default();

    let (x, y, w, h) = target.even_rect();
    let fps = match opts.format {
        VideoFormat::Mp4 => s.video_fps.clamp(10, 60),
        VideoFormat::Gif => s.video_fps.clamp(5, GIF_MAX_FPS),
    };
    let job = platform::Job {
        center: (
            target.monitor_x + target.monitor_w as i32 / 2,
            target.monitor_y + target.monitor_h as i32 / 2,
        ),
        rect: (x, y, w, h),
        fps,
        cursor: s.record_cursor,
        format: opts.format,
        path: path.clone(),
        audio: audio.as_mut().and_then(|a| a.rx.take()),
        paused: paused.clone(),
    };
    let video = match platform::start(job) {
        Ok(v) => v,
        Err(e) => {
            if let Some(a) = audio {
                a.stop();
            }
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
    };

    *app.state::<RecorderState>().0.lock().unwrap() = Phase::Recording(Box::new(Active {
        target,
        format: opts.format,
        path,
        started: Instant::now(),
        paused_at: None,
        paused_total: Duration::ZERO,
        paused,
        video,
        audio,
        audio_names,
    }));
    notify(app);
    Ok(())
}

pub fn set_paused<R: Runtime>(app: &AppHandle<R>, pause: bool) -> Result<(), String> {
    {
        let state = app.state::<RecorderState>();
        let mut phase = state.0.lock().unwrap();
        let Phase::Recording(a) = &mut *phase else {
            return Err("Not recording".into());
        };
        match (pause, a.paused_at) {
            (true, None) => {
                a.paused_at = Some(Instant::now());
                a.paused.store(true, Ordering::Relaxed);
            }
            (false, Some(at)) => {
                a.paused_total += at.elapsed();
                a.paused_at = None;
                a.paused.store(false, Ordering::Relaxed);
            }
            _ => {}
        }
    }
    notify(app);
    Ok(())
}

/// Stops and saves. Returns the saved file.
pub fn stop<R: Runtime>(app: &AppHandle<R>) -> Result<CaptureItem, String> {
    let active = {
        let state = app.state::<RecorderState>();
        let mut phase = state.0.lock().unwrap();
        match std::mem::replace(&mut *phase, Phase::Saving) {
            Phase::Recording(a) => a,
            other => {
                *phase = other;
                return Err("Not recording".into());
            }
        }
    };
    notify(app);
    close_windows(app);

    let Active { target, format, path, video, audio, .. } = *active;
    // Audio first, so its last chunk is in the queue before the video closes.
    if let Some(a) = audio {
        a.stop();
    }
    let result = video.stop();

    *app.state::<RecorderState>().0.lock().unwrap() = Phase::Idle;
    notify(app);

    if let Err(e) = result {
        let _ = std::fs::remove_file(&path);
        crate::capture::show_main(app, target.main_was_visible);
        return Err(e);
    }

    let (_, _, w, h) = target.even_rect();
    let item = crate::capture::video_item(app, &path, format, w, h)?;
    let open = settings::get(app).after_capture == settings::AfterCapture::Editor;
    crate::capture::announce(app, &item, open);
    crate::capture::show_main(app, open || target.main_was_visible);
    Ok(item)
}

/// Throws the recording (or the prepared area) away.
pub fn cancel<R: Runtime>(app: &AppHandle<R>) {
    let phase = std::mem::take(&mut *app.state::<RecorderState>().0.lock().unwrap());
    close_windows(app);
    let main_was_visible = match phase {
        Phase::Ready(t) => t.main_was_visible,
        Phase::Recording(a) => {
            let Active { target, path, video, audio, .. } = *a;
            if let Some(a) = audio {
                a.stop();
            }
            let _ = video.stop();
            let _ = std::fs::remove_file(path);
            target.main_was_visible
        }
        _ => false,
    };
    crate::capture::show_main(app, main_was_visible);
    notify(app);
}

// ---------------------------------------------------------------------------
// Frame and control bar windows

/// Where the bar goes: centred under the area, else above it, else inside it.
pub fn bar_position(t: &Target) -> (i32, i32, u32, u32) {
    let bw = (BAR_W * t.scale).round() as i32;
    let bh = (BAR_H * t.scale).round() as i32;
    let gap = (12.0 * t.scale).round() as i32;
    let (mx, my) = (t.monitor_x, t.monitor_y);
    let (mr, mb) = (mx + t.monitor_w as i32, my + t.monitor_h as i32);
    let (ax, ay) = (mx + t.x as i32, my + t.y as i32);
    let (aw, ah) = (t.w as i32, t.h as i32);

    let x = (ax + aw / 2 - bw / 2).clamp(mx, (mr - bw).max(mx));
    let below = ay + ah + gap;
    let above = ay - gap - bh;
    let y = if below + bh <= mb {
        below
    } else if above >= my {
        above
    } else {
        ay + ah - gap - bh
    };
    (x, y, bw as u32, bh as u32)
}

fn open_windows<R: Runtime>(app: &AppHandle<R>, t: &Target) -> Result<(), String> {
    let frame = WebviewWindowBuilder::new(app, FRAME_LABEL, WebviewUrl::App("index.html#/rec-frame".into()))
        .title("Shotwright recording area")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    let (x, y, w, h) = t.even_rect();
    let _ = frame.set_position(PhysicalPosition::new(
        t.monitor_x + x as i32 - FRAME_PX,
        t.monitor_y + y as i32 - FRAME_PX,
    ));
    let _ = frame.set_size(PhysicalSize::new(w + 2 * FRAME_PX as u32, h + 2 * FRAME_PX as u32));
    let _ = frame.set_ignore_cursor_events(true);
    platform::exclude_from_capture(&frame);
    let _ = frame.show();

    let (bx, by, bw, bh) = bar_position(t);
    let bar = WebviewWindowBuilder::new(app, BAR_LABEL, WebviewUrl::App("index.html#/recorder".into()))
        .title("Shotwright recorder")
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = bar.set_position(PhysicalPosition::new(bx, by));
    let _ = bar.set_size(PhysicalSize::new(bw, bh));
    platform::exclude_from_capture(&bar);
    let _ = bar.show();
    let _ = bar.set_focus();
    Ok(())
}

fn close_windows<R: Runtime>(app: &AppHandle<R>) {
    for label in [BAR_LABEL, FRAME_LABEL] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.destroy();
        }
    }
}

// ---------------------------------------------------------------------------
// Frame helpers and GIF writing (used by the Windows recorder; tested everywhere)

#[cfg_attr(not(windows), allow(dead_code))]
pub enum GifMsg {
    Frame { rgba: Vec<u8>, w: u16, h: u16, ts: i64 },
    /// End of recording at this timestamp (100 ns units).
    End(i64),
}

/// Writes frames to a GIF. Each frame's delay is the time until the next one.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn write_gif(path: PathBuf, rx: std::sync::mpsc::Receiver<GifMsg>) -> Result<(), String> {
    use std::io::BufWriter;
    let file = std::fs::File::create(&path).map_err(|e| e.to_string())?;
    let mut encoder: Option<gif::Encoder<BufWriter<std::fs::File>>> = None;
    let mut file = Some(BufWriter::new(file));
    let mut pending: Option<(Vec<u8>, u16, u16, i64)> = None;

    let write = |encoder: &mut Option<gif::Encoder<BufWriter<std::fs::File>>>,
                     file: &mut Option<BufWriter<std::fs::File>>,
                     (mut rgba, w, h, ts): (Vec<u8>, u16, u16, i64),
                     next_ts: i64|
     -> Result<(), String> {
        if encoder.is_none() {
            let mut e = gif::Encoder::new(file.take().unwrap(), w, h, &[]).map_err(|e| e.to_string())?;
            e.set_repeat(gif::Repeat::Infinite).map_err(|e| e.to_string())?;
            *encoder = Some(e);
        }
        let mut frame = gif::Frame::from_rgba_speed(w, h, &mut rgba, 10);
        frame.delay = gif_delay(ts, next_ts);
        encoder.as_mut().unwrap().write_frame(&frame).map_err(|e| e.to_string())
    };

    while let Ok(msg) = rx.recv() {
        match msg {
            GifMsg::Frame { rgba, w, h, ts } => {
                if let Some(p) = pending.take() {
                    write(&mut encoder, &mut file, p, ts)?;
                }
                pending = Some((rgba, w, h, ts));
            }
            GifMsg::End(ts) => {
                if let Some(p) = pending.take() {
                    let end = ts.max(p.3 + 1_000_000);
                    write(&mut encoder, &mut file, p, end)?;
                }
                break;
            }
        }
    }
    if encoder.is_none() {
        let _ = std::fs::remove_file(&path);
        return Err("Nothing was recorded".into());
    }
    Ok(())
}

/// Delay between two timestamps (100 ns) in GIF units (1/100 s), at least 2.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn gif_delay(ts: i64, next_ts: i64) -> u16 {
    (((next_ts - ts).max(0) + 50_000) / 100_000).clamp(2, u16::MAX as i64) as u16
}

/// BGRA (top-down) → RGBA scaled to fit `max_w` wide.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn bgra_to_gif_rgba(bgra: &[u8], w: u32, h: u32, max_w: u32) -> (Vec<u8>, u32, u32) {
    let mut rgba = bgra.to_vec();
    for px in rgba.chunks_exact_mut(4) {
        px.swap(0, 2);
        px[3] = 255;
    }
    if w <= max_w {
        return (rgba, w, h);
    }
    let nh = ((h as u64 * max_w as u64) / w as u64).max(1) as u32;
    let img = xcap::image::RgbaImage::from_raw(w, h, rgba).expect("buffer size matches");
    let small = xcap::image::imageops::resize(&img, max_w, nh, xcap::image::imageops::FilterType::Triangle);
    (small.into_raw(), max_w, nh)
}

/// Copies a top-down image into `out` bottom-up (what Media Foundation wants).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn flip_rows(src: &[u8], w: u32, h: u32, out: &mut Vec<u8>) {
    let row = w as usize * 4;
    out.resize(row * h as usize, 0);
    for y in 0..h as usize {
        let from = &src[y * row..(y + 1) * row];
        let to = (h as usize - 1 - y) * row;
        out[to..to + row].copy_from_slice(from);
    }
}

// ---------------------------------------------------------------------------
// Platform: Windows

#[cfg(windows)]
mod platform {
    use std::{
        path::PathBuf,
        sync::{
            atomic::{AtomicBool, Ordering},
            mpsc, Arc,
        },
        thread::JoinHandle,
        time::Instant,
    };

    use tauri::{Runtime, WebviewWindow};
    use windows::Win32::{
        Foundation::{HWND, POINT},
        Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONEAREST},
        UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE},
    };
    use windows_capture::{
        capture::{CaptureControl, Context, GraphicsCaptureApiHandler},
        encoder::{AudioSettingsBuilder, ContainerSettingsBuilder, VideoEncoder, VideoSettingsBuilder, VideoSettingsSubType},
        frame::Frame,
        graphics_capture_api::{GraphicsCaptureApi, InternalCaptureControl},
        monitor::Monitor,
        settings::{
            ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
            MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
        },
    };

    use super::{bgra_to_gif_rgba, flip_rows, write_gif, GifMsg, VideoFormat, GIF_MAX_WIDTH};

    type BoxErr = Box<dyn std::error::Error + Send + Sync>;

    pub struct Job {
        /// A point on the monitor to record (desktop, physical pixels).
        pub center: (i32, i32),
        /// Area on that monitor: x, y, width, height (even).
        pub rect: (u32, u32, u32, u32),
        pub fps: u32,
        pub cursor: bool,
        pub format: VideoFormat,
        pub path: PathBuf,
        pub audio: Option<mpsc::Receiver<Vec<u8>>>,
        pub paused: Arc<AtomicBool>,
    }

    enum Sink {
        Mp4(Option<VideoEncoder>),
        Gif {
            tx: Option<mpsc::SyncSender<GifMsg>>,
            writer: Option<JoinHandle<Result<(), String>>>,
        },
    }

    pub struct Handler {
        rect: (u32, u32, u32, u32),
        /// Minimum time between frames, 100 ns units.
        interval: i64,
        paused: Arc<AtomicBool>,
        was_paused: bool,
        audio: Option<mpsc::Receiver<Vec<u8>>>,
        sink: Sink,
        scratch: Vec<u8>,
        flipped: Vec<u8>,
        /// Timestamps minus time spent paused.
        offset: i64,
        last_ts: Option<i64>,
        last_at: Option<Instant>,
        error: Option<String>,
    }

    impl GraphicsCaptureApiHandler for Handler {
        type Flags = Job;
        type Error = BoxErr;

        fn new(ctx: Context<Job>) -> Result<Self, BoxErr> {
            let job = ctx.flags;
            let (_, _, w, h) = job.rect;
            let sink = match job.format {
                VideoFormat::Mp4 => {
                    let bitrate = ((w as f64 * h as f64 * job.fps as f64) * 0.1).clamp(2.0e6, 40.0e6) as u32;
                    let encoder = VideoEncoder::new(
                        VideoSettingsBuilder::new(w, h)
                            .sub_type(VideoSettingsSubType::H264)
                            .bitrate(bitrate)
                            .frame_rate(job.fps),
                        AudioSettingsBuilder::new().disabled(job.audio.is_none()),
                        ContainerSettingsBuilder::new(),
                        &job.path,
                    )?;
                    Sink::Mp4(Some(encoder))
                }
                VideoFormat::Gif => {
                    // A short queue: if encoding falls behind, frames are skipped.
                    let (tx, rx) = mpsc::sync_channel::<GifMsg>(8);
                    let path = job.path.clone();
                    let writer = std::thread::spawn(move || write_gif(path, rx));
                    Sink::Gif { tx: Some(tx), writer: Some(writer) }
                }
            };
            Ok(Self {
                rect: job.rect,
                interval: 10_000_000 / job.fps.max(1) as i64,
                paused: job.paused,
                was_paused: false,
                audio: job.audio,
                sink,
                scratch: Vec::new(),
                flipped: Vec::new(),
                offset: 0,
                last_ts: None,
                last_at: None,
                error: None,
            })
        }

        fn on_frame_arrived(&mut self, frame: &mut Frame, _control: InternalCaptureControl) -> Result<(), BoxErr> {
            if self.paused.load(Ordering::Relaxed) {
                self.was_paused = true;
                return Ok(());
            }
            let ts = frame.timestamp()?.Duration;
            if std::mem::take(&mut self.was_paused) {
                // Continue one frame after the last one, as if the pause never happened.
                if let Some(last) = self.last_ts {
                    self.offset = ts - (last + self.interval);
                }
            }
            let adjusted = ts - self.offset;
            if let Some(last) = self.last_ts {
                if adjusted - last < self.interval * 9 / 10 {
                    self.feed_audio();
                    return Ok(());
                }
            }

            let (x, y, w, h) = self.rect;
            let mut scratch = std::mem::take(&mut self.scratch);
            {
                let buffer = frame.buffer_crop(x, y, x + w, y + h)?;
                let pixels = buffer.as_nopadding_buffer(&mut scratch);
                match &mut self.sink {
                    Sink::Mp4(Some(encoder)) => {
                        flip_rows(pixels, w, h, &mut self.flipped);
                        encoder.send_frame_buffer(&self.flipped, adjusted)?;
                    }
                    Sink::Gif { tx: Some(tx), .. } => {
                        let (rgba, gw, gh) = bgra_to_gif_rgba(pixels, w, h, GIF_MAX_WIDTH);
                        let _ = tx.try_send(GifMsg::Frame { rgba, w: gw as u16, h: gh as u16, ts: adjusted });
                    }
                    _ => {}
                }
            }
            self.scratch = scratch;
            self.last_ts = Some(adjusted);
            self.last_at = Some(Instant::now());
            self.feed_audio();
            Ok(())
        }
    }

    impl Handler {
        fn feed_audio(&mut self) {
            let (Sink::Mp4(Some(encoder)), Some(rx)) = (&mut self.sink, &self.audio) else {
                return;
            };
            while let Ok(chunk) = rx.try_recv() {
                if let Err(e) = encoder.send_audio_buffer(&chunk, 0) {
                    self.error.get_or_insert_with(|| e.to_string());
                    break;
                }
            }
        }

        /// Timestamp for "now", in the same clock as the frames.
        fn now_ts(&self) -> Option<i64> {
            let (last, at) = (self.last_ts?, self.last_at?);
            Some(last + (at.elapsed().as_nanos() / 100) as i64)
        }

        /// Writes out everything and closes the file.
        fn finish(&mut self) -> Result<(), String> {
            let end = self.now_ts();
            match &mut self.sink {
                Sink::Mp4(encoder) => {
                    let Some(mut encoder) = encoder.take() else { return Ok(()) };
                    if self.last_ts.is_none() {
                        return Err("Nothing was recorded".into());
                    }
                    // Hold the last picture until the moment recording stopped.
                    if let (Some(end), Some(last)) = (end, self.last_ts) {
                        if end - last > self.interval && !self.flipped.is_empty() {
                            let _ = encoder.send_frame_buffer(&self.flipped, end);
                        }
                    }
                    if let Some(rx) = &self.audio {
                        while let Ok(chunk) = rx.try_recv() {
                            let _ = encoder.send_audio_buffer(&chunk, 0);
                        }
                    }
                    encoder.finish().map_err(|e| e.to_string())?;
                }
                Sink::Gif { tx, writer } => {
                    if let Some(tx) = tx.take() {
                        let _ = tx.send(GifMsg::End(end.unwrap_or(0)));
                    }
                    if let Some(w) = writer.take() {
                        w.join().map_err(|_| "GIF writer stopped unexpectedly".to_string())??;
                    }
                }
            }
            match self.error.take() {
                Some(e) => Err(e),
                None => Ok(()),
            }
        }
    }

    pub struct Video {
        control: CaptureControl<Handler, BoxErr>,
    }

    impl Video {
        /// Stops capturing and finalises the file.
        pub fn stop(self) -> Result<(), String> {
            let handler = self.control.callback();
            let stopped = self.control.stop().map_err(|e| format!("{e:?}"));
            let finished = handler.lock().finish();
            finished.and(stopped.map(|_| ()))
        }
    }

    pub fn start(job: Job) -> Result<Video, String> {
        let monitor = unsafe {
            let h = MonitorFromPoint(POINT { x: job.center.0, y: job.center.1 }, MONITOR_DEFAULTTONEAREST);
            Monitor::from_raw_hmonitor(h.0)
        };
        let supported = |f: fn() -> Result<bool, windows_capture::graphics_capture_api::Error>| f().unwrap_or(false);
        let cursor = if !supported(GraphicsCaptureApi::is_cursor_settings_supported) {
            CursorCaptureSettings::Default
        } else if job.cursor {
            CursorCaptureSettings::WithCursor
        } else {
            CursorCaptureSettings::WithoutCursor
        };
        // Windows 10 draws a yellow border while capturing unless this is supported.
        let border = if supported(GraphicsCaptureApi::is_border_settings_supported) {
            DrawBorderSettings::WithoutBorder
        } else {
            DrawBorderSettings::Default
        };
        let settings = Settings::new(
            monitor,
            cursor,
            border,
            SecondaryWindowSettings::Default,
            MinimumUpdateIntervalSettings::Default,
            DirtyRegionSettings::Default,
            ColorFormat::Bgra8,
            job,
        );
        let control = Handler::start_free_threaded(settings).map_err(|e| format!("Could not start recording: {e:?}"))?;
        Ok(Video { control })
    }

    /// Keeps a window (the frame, the control bar) out of screenshots and recordings.
    pub fn exclude_from_capture<R: Runtime>(window: &WebviewWindow<R>) {
        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                let _ = SetWindowDisplayAffinity(HWND(hwnd.0 as _), WDA_EXCLUDEFROMCAPTURE);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Platform: everything else (not supported yet)

#[cfg(not(windows))]
mod platform {
    use std::{
        path::PathBuf,
        sync::{atomic::AtomicBool, mpsc, Arc},
    };

    use tauri::{Runtime, WebviewWindow};

    use super::VideoFormat;

    #[allow(dead_code)]
    pub struct Job {
        pub center: (i32, i32),
        pub rect: (u32, u32, u32, u32),
        pub fps: u32,
        pub cursor: bool,
        pub format: VideoFormat,
        pub path: PathBuf,
        pub audio: Option<mpsc::Receiver<Vec<u8>>>,
        pub paused: Arc<AtomicBool>,
    }

    pub struct Video;

    impl Video {
        pub fn stop(self) -> Result<(), String> {
            Ok(())
        }
    }

    pub fn start(_job: Job) -> Result<Video, String> {
        Err("Screen recording is only available on Windows for now".into())
    }

    pub fn exclude_from_capture<R: Runtime>(_window: &WebviewWindow<R>) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(mw: u32, mh: u32, x: u32, y: u32, w: u32, h: u32) -> Target {
        Target {
            monitor_x: 0,
            monitor_y: 0,
            monitor_w: mw,
            monitor_h: mh,
            scale: 1.0,
            x,
            y,
            w,
            h,
            main_was_visible: false,
        }
    }

    #[test]
    fn rect_is_even_and_inside_the_monitor() {
        assert_eq!(target(1920, 1080, 101, 51, 333, 201).even_rect(), (101, 51, 332, 200));
        assert_eq!(target(1920, 1080, 1800, 1000, 500, 500).even_rect(), (1800, 1000, 120, 80));
        assert_eq!(target(1920, 1080, 0, 0, 1, 1).even_rect(), (0, 0, 2, 2));
    }

    #[test]
    fn bar_goes_below_then_above_then_inside() {
        let (_, y, _, h) = bar_position(&target(1920, 1080, 100, 100, 800, 400));
        assert_eq!(y, 100 + 400 + 12);
        assert_eq!(h, 60);
        let (_, y, _, _) = bar_position(&target(1920, 1080, 100, 600, 800, 450));
        assert_eq!(y, 600 - 12 - 60);
        let (x, y, _, _) = bar_position(&target(1920, 1080, 0, 0, 1920, 1080));
        assert_eq!((x, y), (660, 1080 - 12 - 60));
    }

    #[test]
    fn rows_are_flipped() {
        // 1 px wide, 3 rows: A, B, C → C, B, A
        let src = [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3];
        let mut out = Vec::new();
        flip_rows(&src, 1, 3, &mut out);
        assert_eq!(out, vec![3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1]);
    }

    #[test]
    fn gif_frames_are_rgba_and_scaled_down() {
        let bgra = vec![10u8, 20, 30, 0].repeat(2000 * 10);
        let (rgba, w, h) = bgra_to_gif_rgba(&bgra, 2000, 10, 960);
        assert_eq!((w, h), (960, 4));
        assert_eq!(&rgba[..4], &[30, 20, 10, 255]);
        let (rgba, w, h) = bgra_to_gif_rgba(&[1, 2, 3, 4], 1, 1, 960);
        assert_eq!((rgba, w, h), (vec![3, 2, 1, 255], 1, 1));
    }

    #[test]
    fn gif_delays_round_to_centiseconds() {
        assert_eq!(gif_delay(0, 666_666), 7); // 66.7 ms
        assert_eq!(gif_delay(0, 0), 2); // never faster than 50 fps
    }

    #[test]
    fn gif_writer_writes_a_playable_file() {
        let dir = std::env::temp_dir().join(format!("sw-gif-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("t.gif");
        let (tx, rx) = std::sync::mpsc::channel();
        for i in 0..3u8 {
            let rgba = vec![i * 80, 0, 255 - i * 80, 255].repeat(16 * 8);
            tx.send(GifMsg::Frame { rgba, w: 16, h: 8, ts: i as i64 * 700_000 }).unwrap();
        }
        tx.send(GifMsg::End(3_000_000)).unwrap();
        write_gif(path.clone(), rx).unwrap();
        let bytes = std::fs::read(&path).unwrap();
        assert_eq!(&bytes[..6], b"GIF89a");
        let mut decoder = gif::DecodeOptions::new().read_info(std::fs::File::open(&path).unwrap()).unwrap();
        let mut delays = Vec::new();
        while let Some(f) = decoder.read_next_frame().unwrap() {
            delays.push(f.delay);
        }
        // 70 ms apart; the last one lasts until the end (160 ms).
        assert_eq!(delays, vec![7, 7, 16]);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn empty_gif_is_an_error_and_leaves_no_file() {
        let path = std::env::temp_dir().join(format!("sw-empty-{}.gif", std::process::id()));
        let (tx, rx) = std::sync::mpsc::channel();
        tx.send(GifMsg::End(0)).unwrap();
        assert!(write_gif(path.clone(), rx).is_err());
        assert!(!path.exists());
    }
}
