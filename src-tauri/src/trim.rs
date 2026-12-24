//! Cutting the start and end off recordings, without re-encoding.
//!
//! MP4: samples are copied as they are, so quality and speed are unaffected.
//! A video can only start on a key frame, so the start moves back to the
//! nearest one at or before the requested time. GIF: frames are copied.

use std::{
    fs::File,
    io::{BufReader, BufWriter},
    path::Path,
};

use mp4::{AacConfig, AvcConfig, MediaConfig, Mp4Config, Mp4Reader, Mp4Sample, Mp4Writer, TrackConfig, TrackType};
use serde::Serialize;

/// What the trim timeline needs to know about a recording.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub duration_ms: u64,
    /// Times a cut can start at (MP4 key frames, every GIF frame).
    pub cut_points_ms: Vec<u64>,
}

/// The part that was kept.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Trimmed {
    pub start_ms: u64,
    pub end_ms: u64,
}

fn ms(ticks: u64, timescale: u32) -> u64 {
    ticks * 1000 / timescale.max(1) as u64
}

fn ticks(ms: u64, timescale: u32) -> u64 {
    ms * timescale.max(1) as u64 / 1000
}

fn open_mp4(path: &Path) -> Result<Mp4Reader<BufReader<File>>, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    Mp4Reader::read_header(BufReader::new(file), size).map_err(|e| format!("Not a readable MP4: {e}"))
}

fn video_track(reader: &Mp4Reader<BufReader<File>>) -> Result<u32, String> {
    reader
        .tracks()
        .iter()
        .find(|(_, t)| matches!(t.track_type(), Ok(TrackType::Video)))
        .map(|(id, _)| *id)
        .ok_or_else(|| "The file has no video".to_string())
}

pub fn mp4_info(path: &Path) -> Result<MediaInfo, String> {
    let mut reader = open_mp4(path)?;
    let vid = video_track(&reader)?;
    let timescale = reader.tracks()[&vid].timescale();
    let count = reader.sample_count(vid).map_err(|e| e.to_string())?;
    let mut cut_points_ms = Vec::new();
    let mut end = 0;
    for id in 1..=count {
        if let Some(s) = reader.read_sample(vid, id).map_err(|e| e.to_string())? {
            if s.is_sync {
                cut_points_ms.push(ms(s.start_time, timescale));
            }
            end = end.max(s.start_time + s.duration as u64);
        }
    }
    let duration_ms = ms(end, timescale).max(reader.duration().as_millis() as u64);
    Ok(MediaInfo { duration_ms, cut_points_ms })
}

/// Copies the part of `src` from `start_ms` (moved back to a key frame) to
/// `end_ms` into `dst`.
pub fn trim_mp4(src: &Path, dst: &Path, start_ms: u64, end_ms: u64) -> Result<Trimmed, String> {
    if end_ms <= start_ms {
        return Err("The end must come after the start".into());
    }
    let mut reader = open_mp4(src)?;
    let vid = video_track(&reader)?;

    // Find the key frame to start on.
    let v_scale = reader.tracks()[&vid].timescale();
    let v_count = reader.sample_count(vid).map_err(|e| e.to_string())?;
    let mut start_ticks_v = 0;
    let want = ticks(start_ms, v_scale);
    for id in 1..=v_count {
        if let Some(s) = reader.read_sample(vid, id).map_err(|e| e.to_string())? {
            if s.start_time > want {
                break;
            }
            if s.is_sync {
                start_ticks_v = s.start_time;
            }
        }
    }
    let real_start_ms = ms(start_ticks_v, v_scale);

    let config = Mp4Config {
        major_brand: *reader.major_brand(),
        minor_version: reader.minor_version(),
        compatible_brands: reader.compatible_brands().to_vec(),
        timescale: reader.timescale(),
    };
    let out = File::create(dst).map_err(|e| e.to_string())?;
    let mut writer = Mp4Writer::write_start(BufWriter::new(out), &config).map_err(|e| e.to_string())?;

    // Video first, then audio (if any). Other tracks are dropped.
    let mut ids: Vec<u32> = vec![vid];
    ids.extend(
        reader
            .tracks()
            .iter()
            .filter(|(_, t)| matches!(t.track_type(), Ok(TrackType::Audio)))
            .map(|(id, _)| *id),
    );
    ids.truncate(2);

    for &id in &ids {
        let t = &reader.tracks()[&id];
        let media_conf = match t.track_type().map_err(|e| e.to_string())? {
            TrackType::Video => MediaConfig::AvcConfig(AvcConfig {
                width: t.width(),
                height: t.height(),
                seq_param_set: t.sequence_parameter_set().map_err(|_| "Only H.264 video can be trimmed")?.to_vec(),
                pic_param_set: t.picture_parameter_set().map_err(|_| "Only H.264 video can be trimmed")?.to_vec(),
            }),
            TrackType::Audio => MediaConfig::AacConfig(AacConfig {
                bitrate: t.bitrate(),
                profile: t.audio_profile().map_err(|_| "Only AAC audio can be trimmed")?,
                freq_index: t.sample_freq_index().map_err(|e| e.to_string())?,
                chan_conf: t.channel_config().map_err(|e| e.to_string())?,
            }),
            _ => continue,
        };
        writer
            .add_track(&TrackConfig {
                track_type: t.track_type().map_err(|e| e.to_string())?,
                timescale: t.timescale(),
                language: t.language().to_string(),
                media_conf,
            })
            .map_err(|e| e.to_string())?;
    }

    let mut kept_end_ms = real_start_ms;
    for (n, &id) in ids.iter().enumerate() {
        let scale = reader.tracks()[&id].timescale();
        let from = ticks(real_start_ms, scale);
        let to = ticks(end_ms, scale);
        let count = reader.sample_count(id).map_err(|e| e.to_string())?;
        let out_id = n as u32 + 1;
        for sid in 1..=count {
            let Some(s) = reader.read_sample(id, sid).map_err(|e| e.to_string())? else { continue };
            if s.start_time < from {
                continue;
            }
            if s.start_time >= to {
                break;
            }
            let sample = Mp4Sample {
                start_time: s.start_time - from,
                duration: s.duration,
                rendering_offset: s.rendering_offset,
                is_sync: s.is_sync,
                bytes: s.bytes,
            };
            writer.write_sample(out_id, &sample).map_err(|e| e.to_string())?;
            if id == vid {
                kept_end_ms = kept_end_ms.max(ms(s.start_time + s.duration as u64, scale));
            }
        }
    }
    writer.write_end().map_err(|e| e.to_string())?;
    Ok(Trimmed { start_ms: real_start_ms, end_ms: kept_end_ms })
}

// ---------------------------------------------------------------------------
// GIF

fn read_gif(path: &Path) -> Result<(u16, u16, Vec<gif::Frame<'static>>), String> {
    let mut options = gif::DecodeOptions::new();
    options.set_color_output(gif::ColorOutput::Indexed);
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut decoder = options.read_info(BufReader::new(file)).map_err(|e| e.to_string())?;
    let (w, h) = (decoder.width(), decoder.height());
    let global = decoder.global_palette().map(|p| p.to_vec());
    let mut frames = Vec::new();
    while let Some(f) = decoder.read_next_frame().map_err(|e| e.to_string())? {
        let mut f = f.clone();
        // Give every frame its own palette so frames can be dropped freely.
        if f.palette.is_none() {
            f.palette = global.clone();
        }
        frames.push(f);
    }
    Ok((w, h, frames))
}

pub fn gif_info(path: &Path) -> Result<MediaInfo, String> {
    let (_, _, frames) = read_gif(path)?;
    let mut t = 0u64;
    let mut cut_points_ms = Vec::with_capacity(frames.len());
    for f in &frames {
        cut_points_ms.push(t);
        t += f.delay as u64 * 10;
    }
    Ok(MediaInfo { duration_ms: t, cut_points_ms })
}

/// Keeps the GIF frames shown between `start_ms` and `end_ms`.
pub fn trim_gif(src: &Path, dst: &Path, start_ms: u64, end_ms: u64) -> Result<Trimmed, String> {
    if end_ms <= start_ms {
        return Err("The end must come after the start".into());
    }
    let (w, h, frames) = read_gif(src)?;
    let out = File::create(dst).map_err(|e| e.to_string())?;
    let mut encoder = gif::Encoder::new(BufWriter::new(out), w, h, &[]).map_err(|e| e.to_string())?;
    encoder.set_repeat(gif::Repeat::Infinite).map_err(|e| e.to_string())?;

    let mut t = 0u64;
    let mut first = None;
    let mut last_end = 0;
    for f in frames {
        let (from, to) = (t, t + f.delay as u64 * 10);
        t = to;
        // Frames still on screen at the start are kept; the first cut point wins.
        if to <= start_ms || from >= end_ms {
            continue;
        }
        let start = *first.get_or_insert(from);
        let mut f = f;
        // Shorten the first and last frame to the chosen range.
        let shown_from = from.max(start_ms).max(start);
        let shown_to = to.min(end_ms);
        f.delay = (((shown_to - shown_from) + 5) / 10).max(1) as u16;
        last_end = shown_to;
        encoder.write_frame(&f).map_err(|e| e.to_string())?;
    }
    if first.is_none() {
        drop(encoder);
        let _ = std::fs::remove_file(dst);
        return Err("Nothing left after trimming".into());
    }
    Ok(Trimmed { start_ms: start_ms.max(first.unwrap_or(0)), end_ms: last_end })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    fn have_ffmpeg() -> bool {
        Command::new("ffmpeg").arg("-version").output().is_ok()
    }

    fn tmp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("sw-trim-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join(name)
    }

    /// 6 s, 30 fps, key frame every second, 48 kHz AAC: like our recordings.
    fn make_mp4(name: &str, bframes: u32) -> std::path::PathBuf {
        let path = tmp(name);
        let ok = Command::new("ffmpeg")
            .args(["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30"])
            .args(["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000"])
            .args(["-t", "6", "-c:v", "libx264", "-g", "30", "-keyint_min", "30", "-sc_threshold", "0"])
            .args(["-bf", &bframes.to_string(), "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k"])
            .arg(&path)
            .status()
            .unwrap()
            .success();
        assert!(ok, "ffmpeg could not make the test video");
        path
    }

    fn probe_duration(path: &Path, stream: &str) -> f64 {
        let out = Command::new("ffprobe")
            .args(["-v", "error", "-select_streams", stream, "-show_entries", "stream=duration", "-of", "csv=p=0"])
            .arg(path)
            .output()
            .unwrap();
        String::from_utf8_lossy(&out.stdout).trim().parse().unwrap_or(-1.0)
    }

    fn decodes_cleanly(path: &Path) -> bool {
        let out = Command::new("ffmpeg")
            .args(["-v", "error", "-i"])
            .arg(path)
            .args(["-f", "null", "-"])
            .output()
            .unwrap();
        out.status.success() && out.stderr.is_empty()
    }

    #[test]
    fn mp4_info_lists_key_frames() {
        if !have_ffmpeg() {
            return;
        }
        let src = make_mp4("info.mp4", 0);
        let info = mp4_info(&src).unwrap();
        assert!((5900..=6100).contains(&info.duration_ms), "{}", info.duration_ms);
        assert_eq!(info.cut_points_ms, vec![0, 1000, 2000, 3000, 4000, 5000]);
    }

    #[test]
    fn mp4_trim_starts_on_a_key_frame_and_plays() {
        if !have_ffmpeg() {
            return;
        }
        for bframes in [0, 2] {
            let src = make_mp4(&format!("src{bframes}.mp4"), bframes);
            let dst = tmp(&format!("out{bframes}.mp4"));
            let kept = trim_mp4(&src, &dst, 2500, 4500).unwrap();
            assert_eq!(kept.start_ms, 2000, "moved back to the key frame");
            assert!((4466..=4500).contains(&kept.end_ms), "{}", kept.end_ms);
            let v = probe_duration(&dst, "v:0");
            let a = probe_duration(&dst, "a:0");
            assert!((2.4..=2.6).contains(&v), "video {v}");
            assert!((2.4..=2.6).contains(&a), "audio {a}");
            assert!(decodes_cleanly(&dst), "trimmed file has decode errors (bframes={bframes})");
        }
    }

    #[test]
    fn mp4_trim_rejects_an_empty_range() {
        let dst = tmp("never.mp4");
        assert!(trim_mp4(Path::new("missing.mp4"), &dst, 1000, 1000).is_err());
    }

    fn make_gif(name: &str) -> std::path::PathBuf {
        // 10 frames of 100 ms each = 1 s.
        let path = tmp(name);
        let file = File::create(&path).unwrap();
        let mut e = gif::Encoder::new(file, 8, 8, &[]).unwrap();
        for i in 0..10u8 {
            let mut rgba = vec![i * 25, 0, 0, 255].repeat(64);
            let mut f = gif::Frame::from_rgba_speed(8, 8, &mut rgba, 10);
            f.delay = 10;
            e.write_frame(&f).unwrap();
        }
        path
    }

    #[test]
    fn gif_trim_keeps_the_frames_in_range() {
        let src = make_gif("src.gif");
        assert_eq!(gif_info(&src).unwrap().duration_ms, 1000);
        let dst = tmp("out.gif");
        let kept = trim_gif(&src, &dst, 250, 650).unwrap();
        assert_eq!((kept.start_ms, kept.end_ms), (250, 650));
        let info = gif_info(&dst).unwrap();
        // 250–300, 300–400, 400–500, 500–600, 600–650
        assert_eq!(info.cut_points_ms.len(), 5);
        assert_eq!(info.duration_ms, 400);
    }
}
