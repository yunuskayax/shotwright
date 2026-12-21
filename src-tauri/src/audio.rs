//! Audio for screen recordings: system sound (WASAPI loopback) and the
//! microphone, converted to 48 kHz stereo, mixed, and handed out as 16-bit PCM.
//!
//! Output is paced by the wall clock, not by the devices: when a source is
//! silent (loopback delivers nothing while nothing plays) the gap is filled
//! with silence, so audio stays in step with the video.

use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread::JoinHandle,
    time::{Duration, Instant},
};

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SizedSample};

pub const SAMPLE_RATE: u32 = 48_000;
/// Keep at most this much unread audio per source (drops the oldest).
const MAX_BUFFERED_FRAMES: usize = SAMPLE_RATE as usize / 2;
const TICK: Duration = Duration::from_millis(10);

// ---------------------------------------------------------------------------
// Resampling and mixing (pure, tested)

/// Converts one source's interleaved samples to 48 kHz stereo by linear
/// interpolation, keeping state between calls.
pub struct Resampler {
    channels: usize,
    /// Input frames per output frame.
    step: f64,
    frac: f64,
    prev: [f32; 2],
}

impl Resampler {
    pub fn new(input_rate: u32, channels: u16) -> Self {
        Self {
            channels: channels.max(1) as usize,
            step: input_rate.max(1) as f64 / SAMPLE_RATE as f64,
            frac: 0.0,
            prev: [0.0; 2],
        }
    }

    /// Appends the resampled stereo frames for `input` to `out`.
    pub fn push(&mut self, input: &[f32], out: &mut VecDeque<[f32; 2]>) {
        for frame in input.chunks_exact(self.channels) {
            let cur = if self.channels == 1 {
                [frame[0], frame[0]]
            } else {
                [frame[0], frame[1]]
            };
            while self.frac < 1.0 {
                let t = self.frac as f32;
                out.push_back([
                    self.prev[0] + (cur[0] - self.prev[0]) * t,
                    self.prev[1] + (cur[1] - self.prev[1]) * t,
                ]);
                self.frac += self.step;
            }
            self.frac -= 1.0;
            self.prev = cur;
        }
    }
}

/// Takes `frames` frames from every source (silence where one runs short),
/// sums them and returns interleaved little-endian i16 bytes.
pub fn mix(sources: &mut [VecDeque<[f32; 2]>], frames: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(frames * 4);
    for _ in 0..frames {
        let mut l = 0.0f32;
        let mut r = 0.0f32;
        for s in sources.iter_mut() {
            if let Some([a, b]) = s.pop_front() {
                l += a;
                r += b;
            }
        }
        for v in [l, r] {
            let s = (v.clamp(-1.0, 1.0) * i16::MAX as f32) as i16;
            out.extend_from_slice(&s.to_le_bytes());
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Capture

type Buffer = Arc<Mutex<VecDeque<[f32; 2]>>>;

/// A running audio capture. Mixed PCM chunks arrive on `rx`.
pub struct AudioCapture {
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
    pub rx: Option<mpsc::Receiver<Vec<u8>>>,
    /// Which sources actually opened, for the UI.
    pub sources: Vec<&'static str>,
}

impl AudioCapture {
    /// Stops the devices. Chunks already sent stay readable on `rx`.
    pub fn stop(mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

impl Drop for AudioCapture {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

fn open_stream<T>(
    device: &cpal::Device,
    config: cpal::StreamConfig,
    buffer: Buffer,
    paused: Arc<AtomicBool>,
) -> Result<cpal::Stream, String>
where
    T: SizedSample + Send + 'static,
    f32: FromSample<T>,
{
    let mut resampler = Resampler::new(config.sample_rate, config.channels);
    let mut scratch: Vec<f32> = Vec::new();
    device
        .build_input_stream::<T, _, _>(
            config,
            move |data: &[T], _| {
                if paused.load(Ordering::Relaxed) {
                    return;
                }
                scratch.clear();
                scratch.extend(data.iter().map(|s| s.to_sample::<f32>()));
                if let Ok(mut b) = buffer.lock() {
                    resampler.push(&scratch, &mut b);
                    let extra = b.len().saturating_sub(MAX_BUFFERED_FRAMES);
                    b.drain(..extra);
                }
            },
            |e| eprintln!("audio stream error: {e}"),
            None,
        )
        .map_err(|e| e.to_string())
}

fn open(
    device: &cpal::Device,
    supported: cpal::SupportedStreamConfig,
    buffer: Buffer,
    paused: Arc<AtomicBool>,
) -> Result<cpal::Stream, String> {
    let config = supported.config();
    let stream = match supported.sample_format() {
        cpal::SampleFormat::F32 => open_stream::<f32>(device, config, buffer, paused),
        cpal::SampleFormat::I16 => open_stream::<i16>(device, config, buffer, paused),
        cpal::SampleFormat::I32 => open_stream::<i32>(device, config, buffer, paused),
        cpal::SampleFormat::U16 => open_stream::<u16>(device, config, buffer, paused),
        cpal::SampleFormat::U8 => open_stream::<u8>(device, config, buffer, paused),
        other => Err(format!("unsupported sample format {other:?}")),
    }?;
    stream.play().map_err(|e| e.to_string())?;
    Ok(stream)
}

/// Starts capturing. Returns `None` when no requested source could be opened.
/// While `paused` is set, nothing is captured and the clock stands still.
pub fn start(system: bool, microphone: bool, paused: Arc<AtomicBool>) -> Option<AudioCapture> {
    if !system && !microphone {
        return None;
    }
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel::<Vec<u8>>();
    let (ready_tx, ready_rx) = mpsc::channel::<Vec<&'static str>>();

    let stop2 = stop.clone();
    // cpal streams are not Send, so they live and die on this thread.
    let thread = std::thread::spawn(move || {
        let host = cpal::default_host();
        let mut streams = Vec::new();
        let mut buffers: Vec<Buffer> = Vec::new();
        let mut names = Vec::new();

        if system {
            // On Windows, an input stream on an output device records what it plays.
            if let Some(dev) = host.default_output_device() {
                if let Ok(cfg) = dev.default_output_config() {
                    let buf: Buffer = Arc::default();
                    match open(&dev, cfg, buf.clone(), paused.clone()) {
                        Ok(s) => {
                            streams.push(s);
                            buffers.push(buf);
                            names.push("system");
                        }
                        Err(e) => eprintln!("system audio: {e}"),
                    }
                }
            }
        }
        if microphone {
            if let Some(dev) = host.default_input_device() {
                if let Ok(cfg) = dev.default_input_config() {
                    let buf: Buffer = Arc::default();
                    match open(&dev, cfg, buf.clone(), paused.clone()) {
                        Ok(s) => {
                            streams.push(s);
                            buffers.push(buf);
                            names.push("microphone");
                        }
                        Err(e) => eprintln!("microphone: {e}"),
                    }
                }
            }
        }
        let opened = !names.is_empty();
        let _ = ready_tx.send(names);
        if !opened {
            return;
        }

        // Pace the output by the clock, minus time spent paused.
        let mut active = Duration::ZERO;
        let mut last = Instant::now();
        let mut produced: u64 = 0;
        let mut local: Vec<VecDeque<[f32; 2]>> = vec![VecDeque::new(); buffers.len()];

        while !stop2.load(Ordering::Relaxed) {
            std::thread::sleep(TICK);
            let now = Instant::now();
            let delta = now - last;
            last = now;

            if paused.load(Ordering::Relaxed) {
                for b in &buffers {
                    if let Ok(mut b) = b.lock() {
                        b.clear();
                    }
                }
                local.iter_mut().for_each(VecDeque::clear);
                continue;
            }
            active += delta;

            for (b, l) in buffers.iter().zip(local.iter_mut()) {
                if let Ok(mut b) = b.lock() {
                    l.extend(b.drain(..));
                }
            }
            let target = (active.as_secs_f64() * SAMPLE_RATE as f64) as u64;
            let frames = target.saturating_sub(produced) as usize;
            if frames == 0 {
                continue;
            }
            produced += frames as u64;
            if tx.send(mix(&mut local, frames)).is_err() {
                break;
            }
        }
        drop(streams);
    });

    let sources = ready_rx.recv_timeout(Duration::from_secs(5)).unwrap_or_default();
    if sources.is_empty() {
        stop.store(true, Ordering::Relaxed);
        let _ = thread.join();
        return None;
    }
    Some(AudioCapture {
        stop,
        thread: Some(thread),
        rx: Some(rx),
        sources,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_rate_stereo_passes_through_one_frame_late() {
        let mut r = Resampler::new(48_000, 2);
        let mut out = VecDeque::new();
        r.push(&[0.1, 0.2, 0.3, 0.4, 0.5, 0.6], &mut out);
        let got: Vec<_> = out.into_iter().collect();
        assert_eq!(got, vec![[0.0, 0.0], [0.1, 0.2], [0.3, 0.4]]);
    }

    #[test]
    fn mono_44k_becomes_about_48k_stereo() {
        let mut r = Resampler::new(44_100, 1);
        let mut out = VecDeque::new();
        r.push(&vec![0.5; 44_100], &mut out);
        assert!((out.len() as i64 - 48_000).abs() <= 2, "{}", out.len());
        assert!(out.iter().skip(2).all(|[l, r]| (l - 0.5).abs() < 1e-6 && l == r));
    }

    #[test]
    fn mixing_pads_short_sources_with_silence_and_clamps() {
        let mut sources = vec![
            VecDeque::from(vec![[0.8, 0.8], [0.8, 0.8]]),
            VecDeque::from(vec![[0.5, -0.5]]),
        ];
        let bytes = mix(&mut sources, 3);
        let s: Vec<i16> = bytes.chunks(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        assert_eq!(s.len(), 6);
        assert_eq!(s[0], i16::MAX); // 0.8 + 0.5 clamps to 1.0
        assert_eq!(s[1], (0.3 * i16::MAX as f32) as i16);
        assert_eq!(s[2], (0.8 * i16::MAX as f32) as i16);
        assert_eq!(&s[4..], &[0, 0]); // both ran out: silence
    }
}
