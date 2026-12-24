//! Reading text from a picture, with the OCR engine built into Windows.
//! It reads the languages of the user's Windows profile (Turkish included,
//! when it is installed).

use xcap::image::{imageops, RgbaImage};

/// Small text reads much better a little bigger.
pub fn prepare(img: &RgbaImage, max_side: u32) -> RgbaImage {
    let (w, h) = img.dimensions();
    let mut factor: f64 = if h < 60 || w * h < 250_000 { 2.0 } else { 1.0 };
    let longest = w.max(h) as f64 * factor;
    if longest > max_side as f64 {
        factor *= max_side as f64 / longest;
    }
    if (factor - 1.0).abs() < 0.01 {
        return img.clone();
    }
    let nw = ((w as f64 * factor).round() as u32).max(1);
    let nh = ((h as f64 * factor).round() as u32).max(1);
    imageops::resize(img, nw, nh, imageops::FilterType::CatmullRom)
}

/// Joins recognised lines; languages without spaces between words (Chinese,
/// Japanese) come back from the engine with spaces between characters.
pub fn join_lines(lines: &[String]) -> String {
    lines
        .iter()
        .map(|l| {
            let cjk = l.chars().filter(|c| is_cjk(*c)).count();
            if cjk * 2 > l.chars().filter(|c| !c.is_whitespace()).count() {
                l.chars().filter(|c| !c.is_whitespace()).collect()
            } else {
                l.trim().to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn is_cjk(c: char) -> bool {
    matches!(c as u32, 0x3040..=0x30ff | 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0xac00..=0xd7af | 0xff00..=0xffef)
}

#[cfg(windows)]
pub fn recognize(img: &RgbaImage) -> Result<String, String> {
    use windows::{
        core::HSTRING,
        Globalization::Language,
        Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Storage::Streams::DataWriter,
    };

    let err = |e: windows::core::Error| e.message().to_string();
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()
        .or_else(|_| OcrEngine::TryCreateFromLanguage(&Language::CreateLanguage(&HSTRING::from("en-US")).map_err(err)?))
        .map_err(|_| "Windows has no OCR language installed. Add one under Settings › Time & language › Language.".to_string())?;

    let max = OcrEngine::MaxImageDimension().unwrap_or(2600);
    let img = prepare(img, max);
    let (w, h) = img.dimensions();
    let mut bgra = img.into_raw();
    for px in bgra.chunks_exact_mut(4) {
        px.swap(0, 2);
    }

    let writer = DataWriter::new().map_err(err)?;
    writer.WriteBytes(&bgra).map_err(err)?;
    let buffer = writer.DetachBuffer().map_err(err)?;
    let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
        &buffer,
        BitmapPixelFormat::Bgra8,
        w as i32,
        h as i32,
        BitmapAlphaMode::Premultiplied,
    )
    .map_err(err)?;

    let result = engine.RecognizeAsync(&bitmap).map_err(err)?.join().map_err(err)?;
    let lines = result.Lines().map_err(err)?;
    let mut out = Vec::new();
    for i in 0..lines.Size().map_err(err)? {
        out.push(lines.GetAt(i).map_err(err)?.Text().map_err(err)?.to_string_lossy());
    }
    Ok(join_lines(&out).trim_end().to_string())
}

#[cfg(not(windows))]
pub fn recognize(_img: &RgbaImage) -> Result<String, String> {
    Err("Text recognition is only available on Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn small_pictures_are_enlarged_within_the_limit() {
        let small = RgbaImage::new(300, 40);
        assert_eq!(prepare(&small, 2600).dimensions(), (600, 80));
        let wide = RgbaImage::new(2000, 50);
        assert_eq!(prepare(&wide, 2600).dimensions(), (2600, 65));
        let big = RgbaImage::new(1200, 800);
        assert_eq!(prepare(&big, 2600).dimensions(), (1200, 800));
        let huge = RgbaImage::new(5200, 1000);
        assert_eq!(prepare(&huge, 2600).dimensions(), (2600, 500));
    }

    #[test]
    fn lines_are_joined_and_cjk_spaces_removed() {
        let lines = vec!["  Merhaba dünya ".to_string(), "日 本 語 の 文".to_string(), "".into()];
        assert_eq!(join_lines(&lines), "Merhaba dünya\n日本語の文\n");
    }
}
