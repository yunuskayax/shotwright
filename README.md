# Shotwright

An open-source, Snagit-like desktop app for taking screenshots, marking them up and recording the screen.

**Website:** [shotwright.dev](https://shotwright.dev)

> **Status:** early development. Screenshots, scrolling capture, text grabbing (OCR), the editor, screen recording with trimming, settings and auto-update work.

## What works today

- **Region capture** with <kbd>Ctrl</kbd>+<kbd>PrtSc</kbd> from anywhere, or from the app window
  - every monitor is frozen while you select, so menus and tooltips stay put
  - magnifier with pixel coordinates, crosshair guides and a live size label
  - click a window instead of dragging to capture just that window
  - <kbd>Enter</kbd> captures the whole monitor, <kbd>Esc</kbd> or right-click cancels
- **Window capture** with <kbd>Shift</kbd>+<kbd>PrtSc</kbd>: the window under the pointer is highlighted, click to take it
- **Scrolling capture** from the home page or the tray: select an area (or click a window) and Shotwright scrolls it and joins the pictures into one tall image; sticky headers are kept once, <kbd>Esc</kbd> stops early
- **Grab text (OCR)** with <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>PrtSc</kbd>: select an area and its text goes to the clipboard, from any app, picture or video; uses the OCR built into Windows, in the languages of your Windows profile (Turkish included)
- **Screen recording** with <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>PrtSc</kbd> (press again to stop)
  - record an area or a window to **MP4** (H.264, with system sound and/or microphone) or **GIF**
  - pause, resume, stop or discard from a small control bar; a frame shows what is being recorded
  - the bar and the frame never show up in the recording
  - **trim** the start and end of a recording without re-encoding (no quality loss), as a new file or in place
  - uses Windows Graphics Capture and Media Foundation, so nothing extra has to be installed
- The capture is **copied to the clipboard** and **saved as PNG** in `Pictures/Shotwright`, then opens in the editor
- **Editor:** arrow, rectangle, ellipse, line, pen, highlighter, text, speech bubbles, numbered steps, blur/pixelate and crop
  - insert other images from a file or the clipboard (<kbd>Ctrl</kbd>+<kbd>V</kbd>)
  - select, move and resize annotations; colours and sizes; undo/redo
  - every change is **copied to the clipboard automatically** and saved
  - annotations stay editable: the original image and the annotation layer are kept in `Pictures/Shotwright/.shotwright`
- **Library** of captures: edit, copy, show in folder
- **Settings:** capture shortcut, save folder, what happens after a capture, clipboard behaviour, start with Windows, keep running in the tray
- **English and Turkish**, following the system language; **light and dark theme**, following the system (both can be set by hand)
- **Tray icon** and **automatic updates** from GitHub Releases

### Editor shortcuts

| Key | Action |
|---|---|
| <kbd>V</kbd> <kbd>A</kbd> <kbd>R</kbd> <kbd>E</kbd> <kbd>L</kbd> <kbd>P</kbd> <kbd>H</kbd> <kbd>T</kbd> <kbd>K</kbd> <kbd>N</kbd> <kbd>B</kbd> <kbd>C</kbd> | Select, arrow, rectangle, ellipse, line, pen, highlighter, text, speech bubble, step, blur, crop |
| <kbd>Ctrl</kbd>+<kbd>V</kbd> | Paste an image from the clipboard |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | Undo / redo |
| <kbd>Ctrl</kbd>+<kbd>C</kbd> | Copy the result |
| <kbd>Delete</kbd> | Delete the selected annotation |
| <kbd>Enter</kbd> / <kbd>Esc</kbd> | Apply / cancel crop |

## Planned features

- **Capture:** region (with magnifier and pixel guides), window and full screen, multi-monitor and HiDPI aware
- **Global hotkeys** for every capture mode
- **Editor:** arrows, shapes, text, numbered steps, highlighter, blur/pixelate, crop, undo/redo
- **Library:** capture history with tags and search
- **Video:** region recording with microphone and system audio, MP4 and GIF export
- **Extras:** scrolling capture, OCR (copy text from a capture), upload targets

## Tech stack

| Layer | Tooling |
|---|---|
| App shell | [Tauri 2](https://tauri.app) (Rust) |
| UI | React 19 + TypeScript + Vite |
| Screenshots | `xcap` crate |
| Editor canvas | Konva.js (`react-konva`) |
| Video | Windows Graphics Capture + Media Foundation (`windows-capture`) |
| Audio | WASAPI loopback and microphone (`cpal`) |
| GIF | `gif` |
| Library | SQLite |

Windows is the first target; macOS and Linux will follow.

## Roadmap

1. **Capture + editor:** ~~region capture, window capture, hotkeys, tray icon, copy and save, annotation editor~~ ✓
2. **Library:** history, tags, search, drag and drop
3. **Video:** ~~screen recording with audio, MP4/GIF export~~ ✓, ~~trimming~~ ✓
4. **Advanced:** scrolling capture, OCR, styles, upload targets
5. **Distribution:** signed installers, auto-update, winget and Scoop packages

## Development

Requirements: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install
npm run tauri dev     # run the app in development mode
npm run tauri build   # build an installer
```

## Releasing

Releases are built and signed by GitHub Actions, and installed copies update themselves from them.

1. One-time setup: add the updater signing key as the repository secret `TAURI_SIGNING_PRIVATE_KEY`
   (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if the key has a password).
2. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
3. Push a tag with the same version: `git tag v0.2.0 && git push origin v0.2.0`.

The **Release** workflow then publishes the installer and `latest.json`, which the app checks.

## Website

The site at [shotwright.dev](https://shotwright.dev) lives in [`website/`](website) (plain HTML, CSS and JS, English and Turkish)
and is published to GitHub Pages by the **Website** workflow whenever it changes.
Download counts, stars and the latest version are read live from the GitHub API.

## Contributing

Issues and pull requests are welcome. For larger changes, please open an issue first to discuss what you'd like to change.

## License

[MIT](LICENSE) © Yunus Kaya
