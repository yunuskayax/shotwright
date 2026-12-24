//! Scrolling capture: scroll the content under an area step by step, take a
//! picture each time and join the pictures into one tall image.
//!
//! The joining is platform independent and tested here; scrolling the page
//! and taking pictures is done on Windows only.

use xcap::image::RgbaImage;

/// Columns at the right edge that are left out when comparing rows: the
/// scroll bar moves with every step.
const SCROLLBAR: u32 = 28;
/// Share of compared rows that must match for an overlap to count.
const MIN_MATCH: f64 = 0.94;
/// Highest the joined image may grow.
pub const MAX_HEIGHT: u32 = 30_000;

/// One row of a picture, reduced to a number; `None` for a row of one colour
/// (it matches anything of the same colour and proves nothing).
fn row_keys(img: &RgbaImage) -> Vec<(u64, bool)> {
    let w = img.width();
    let cols = if w > SCROLLBAR * 4 { w - SCROLLBAR } else { w };
    let raw = img.as_raw();
    (0..img.height())
        .map(|y| {
            let start = (y * w * 4) as usize;
            let row = &raw[start..start + (cols * 4) as usize];
            let mut h: u64 = 0xcbf2_9ce4_8422_2325;
            let first = &row[..4];
            let mut plain = true;
            for px in row.chunks_exact(4) {
                if px[..3] != first[..3] {
                    plain = false;
                }
                for &b in &px[..3] {
                    h ^= b as u64;
                    h = h.wrapping_mul(0x100_0000_01b3);
                }
            }
            (h, plain)
        })
        .collect()
}

/// How the next picture relates to the one before it.
#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    /// Nothing moved: the end of the page was reached.
    Same,
    /// The content moved up by `shift` rows; `header` rows at the top and
    /// `footer` rows at the bottom stayed put.
    Moved { shift: u32, header: u32, footer: u32 },
    /// The pictures could not be lined up.
    Lost,
}

/// Compares two pictures of the same area taken before and after scrolling.
pub fn compare(prev: &RgbaImage, next: &RgbaImage) -> Step {
    if prev.dimensions() != next.dimensions() {
        return Step::Lost;
    }
    let (a, b) = (row_keys(prev), row_keys(next));
    let h = a.len();
    if a == b {
        return Step::Same;
    }
    // Rows that stay put at the top (a sticky header) and bottom.
    let cap = h / 3;
    let header = (0..h).take_while(|&i| a[i] == b[i]).count().min(cap);
    let footer = (0..h).rev().take_while(|&i| a[i] == b[i]).count().min(cap);
    let band = h - header - footer;
    if band < 8 {
        return Step::Lost;
    }
    let min_overlap = (band / 10).max(6);

    // Try every shift; keep the one where the most informative rows agree.
    let mut best: Option<(usize, usize)> = None; // (shift, matches)
    for shift in 1..=band - min_overlap {
        let overlap = band - shift;
        let mut informative = 0;
        let mut matches = 0;
        for i in 0..overlap {
            let old = a[header + shift + i];
            let new = b[header + i];
            if old.1 && new.1 {
                continue;
            }
            informative += 1;
            if old == new {
                matches += 1;
            }
        }
        if informative < 4 || (matches as f64) < informative as f64 * MIN_MATCH {
            continue;
        }
        if best.map_or(true, |(_, m)| matches > m) {
            best = Some((shift, matches));
        }
    }
    match best {
        Some((shift, _)) => Step::Moved { shift: shift as u32, header: header as u32, footer: footer as u32 },
        None => Step::Lost,
    }
}

/// Builds the tall image one picture at a time.
pub struct Stitcher {
    width: u32,
    /// Height of one picture.
    height: u32,
    rows: Vec<u8>,
    last: RgbaImage,
}

impl Stitcher {
    pub fn new(first: RgbaImage) -> Self {
        Self { width: first.width(), height: first.height(), rows: first.as_raw().clone(), last: first }
    }

    pub fn height(&self) -> u32 {
        (self.rows.len() / (self.width as usize * 4)) as u32
    }

    /// Adds the next picture; returns what happened.
    pub fn push(&mut self, next: RgbaImage) -> Step {
        let step = compare(&self.last, &next);
        if let Step::Moved { shift, footer, .. } = step {
            let stride = self.width as usize * 4;
            // The bottom of what we have is the previous picture's footer:
            // replace it with the new rows and the (same) footer.
            self.rows.truncate(self.rows.len() - footer as usize * stride);
            let from = (self.height - footer - shift) as usize * stride;
            self.rows.extend_from_slice(&next.as_raw()[from..]);
            self.last = next;
        }
        step
    }

    pub fn finish(self) -> RgbaImage {
        let h = self.height();
        RgbaImage::from_raw(self.width, h, self.rows).expect("rows are whole")
    }
}

#[cfg(windows)]
pub use platform::run;

#[cfg(windows)]
mod platform {
    use std::{thread::sleep, time::Duration};

    use windows::Win32::{
        Foundation::POINT,
        UI::{
            Input::KeyboardAndMouse::{
                GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_WHEEL, MOUSEINPUT, VK_ESCAPE,
            },
            WindowsAndMessaging::{GetCursorPos, SetCursorPos, WHEEL_DELTA},
        },
    };
    use xcap::image::RgbaImage;

    use super::{Step, Stitcher, MAX_HEIGHT};

    fn wheel(notches: i32) {
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    mouseData: (-(notches * WHEEL_DELTA as i32)) as u32,
                    dwFlags: MOUSEEVENTF_WHEEL,
                    ..Default::default()
                },
            },
        };
        unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
    }

    fn escape_pressed() -> bool {
        unsafe { GetAsyncKeyState(VK_ESCAPE.0 as i32) as u16 & 0x8001 != 0 }
    }

    /// Takes a picture once the content has stopped moving (smooth scrolling).
    fn settled(grab: &dyn Fn() -> Result<RgbaImage, String>) -> Result<RgbaImage, String> {
        let mut last = grab()?;
        for _ in 0..10 {
            sleep(Duration::from_millis(90));
            let next = grab()?;
            if next.as_raw() == last.as_raw() {
                return Ok(next);
            }
            last = next;
        }
        Ok(last)
    }

    /// Scrolls the content under the area (`x`, `y`, `w`, `h` in the physical
    /// pixels of the monitor at `origin`) and joins the pictures.
    pub fn run(origin: (i32, i32), x: u32, y: u32, w: u32, h: u32) -> Result<RgbaImage, String> {
        let monitor = xcap::Monitor::all()
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|m| m.x().ok() == Some(origin.0) && m.y().ok() == Some(origin.1))
            .ok_or("The monitor is gone")?;
        let grab = || monitor.capture_region(x, y, w, h).map_err(|e| e.to_string());

        let mut was = POINT::default();
        unsafe {
            let _ = GetCursorPos(&mut was);
            let _ = SetCursorPos(origin.0 + (x + w / 2) as i32, origin.1 + (y + h / 2) as i32);
        }
        // Clear an Esc press from before (the one that may have closed something).
        let _ = escape_pressed();
        sleep(Duration::from_millis(120));

        let result = (|| {
            let mut stitcher = Stitcher::new(settled(&grab)?);
            let mut notches = 3;
            let mut lost = 0;
            for _ in 0..120 {
                if escape_pressed() || stitcher.height() >= MAX_HEIGHT {
                    break;
                }
                wheel(notches);
                sleep(Duration::from_millis(120));
                match stitcher.push(settled(&grab)?) {
                    Step::Same => break,
                    Step::Moved { shift, header, footer } => {
                        lost = 0;
                        // Aim for about half the area per step.
                        let band = h.saturating_sub(header + footer).max(1);
                        let per_notch = (shift as f64 / notches as f64).max(1.0);
                        notches = ((band as f64 * 0.5 / per_notch).floor() as i32).clamp(1, 10);
                    }
                    Step::Lost => {
                        // Something moved that is not the page; try smaller steps.
                        lost += 1;
                        if lost > 2 {
                            break;
                        }
                        notches = (notches / 2).max(1);
                    }
                }
            }
            Ok(stitcher.finish())
        })();

        unsafe {
            let _ = SetCursorPos(was.x, was.y);
        }
        result
    }
}

#[cfg(not(windows))]
pub fn run(_origin: (i32, i32), _x: u32, _y: u32, _w: u32, _h: u32) -> Result<RgbaImage, String> {
    Err("Scrolling capture is only available on Windows".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use xcap::image::{imageops, Rgba};

    /// A tall "page" with varied rows, a sticky header and a moving scroll bar.
    fn page(h: u32) -> RgbaImage {
        let mut img = RgbaImage::from_pixel(300, h, Rgba([255, 255, 255, 255]));
        let mut seed = 7u32;
        for y in 0..h {
            // Some blank rows, like the space between paragraphs.
            if y % 37 > 30 {
                continue;
            }
            for x in 10..260 {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345);
                if (seed >> 16) % 5 == 0 {
                    img.put_pixel(x, y, Rgba([(seed >> 8) as u8, (y % 251) as u8, 40, 255]));
                }
            }
        }
        img
    }

    /// What the area shows when the page is scrolled to `top`.
    fn view(page: &RgbaImage, top: u32, h: u32, header: u32) -> RgbaImage {
        let mut out = imageops::crop_imm(page, 0, top, page.width(), h).to_image();
        for y in 0..header {
            for x in 0..out.width() {
                out.put_pixel(x, y, Rgba([30, 60, 200, 255]));
            }
        }
        // Scroll bar thumb follows the position.
        for y in 0..h {
            let on = (y as f64) >= top as f64 * h as f64 / page.height() as f64
                && (y as f64) < (top + h) as f64 * h as f64 / page.height() as f64;
            for x in 288..300 {
                out.put_pixel(x, y, if on { Rgba([120, 120, 120, 255]) } else { Rgba([235, 235, 235, 255]) });
            }
        }
        out
    }

    #[test]
    fn joins_scrolled_pictures_back_into_the_page() {
        let full = page(1500);
        let (h, header) = (400, 40);
        let tops = [0, 130, 300, 480, 700, 905, 1100, 1100];
        let mut s = Stitcher::new(view(&full, tops[0], h, header));
        let mut steps = Vec::new();
        for &t in &tops[1..] {
            steps.push(s.push(view(&full, t, h, header)));
        }
        assert_eq!(steps.last(), Some(&Step::Same));
        assert!(steps[..steps.len() - 1].iter().all(|s| matches!(s, Step::Moved { .. })), "{steps:?}");
        let out = s.finish();
        // Header once, then the page from row `header` to the bottom.
        assert_eq!(out.height(), header + (1100 + h - header));
        let expected = imageops::crop_imm(&full, 0, header, 280, 1100 + h - header).to_image();
        let got = imageops::crop_imm(&out, 0, header, 280, out.height() - header).to_image();
        assert!(expected.as_raw() == got.as_raw(), "joined page differs");
    }

    #[test]
    fn reports_the_shift_and_header() {
        let full = page(900);
        let a = view(&full, 100, 300, 25);
        let b = view(&full, 160, 300, 25);
        assert_eq!(compare(&a, &b), Step::Moved { shift: 60, header: 25, footer: 0 });
        assert_eq!(compare(&a, &a.clone()), Step::Same);
    }

    #[test]
    fn unrelated_pictures_are_lost() {
        let a = view(&page(900), 0, 300, 0);
        let mut b = a.clone();
        for p in b.pixels_mut() {
            p.0[0] = p.0[0].wrapping_add(97);
            p.0[1] = p.0[1].wrapping_mul(3);
        }
        assert_eq!(compare(&a, &b), Step::Lost);
    }
}
