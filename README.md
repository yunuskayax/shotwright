# Shotwright

An open-source, Snagit-like desktop app for taking screenshots, marking them up and recording the screen.

**Website:** [shotwright.dev](https://shotwright.dev)

> **Status:** early development. Region capture and the editor work; window capture and video recording are next.

## What works today

- **Region capture** with <kbd>Ctrl</kbd>+<kbd>PrtSc</kbd> from anywhere, or from the app window
  - every monitor is frozen while you select, so menus and tooltips stay put
  - magnifier with pixel coordinates, crosshair guides and a live size label
  - <kbd>Enter</kbd> captures the whole monitor, <kbd>Esc</kbd> or right-click cancels
- The capture is **copied to the clipboard** and **saved as PNG** in `Pictures/Shotwright`, then opens in the editor
- **Editor:** arrow, rectangle, ellipse, line, pen, highlighter, text, numbered steps, blur/pixelate and crop
  - select, move and resize annotations; colours and sizes; undo/redo
  - every change is **copied to the clipboard automatically** and saved
  - annotations stay editable: the original image and the annotation layer are kept in `Pictures/Shotwright/.shotwright`
- **Library** of captures: edit, copy, show in folder

### Editor shortcuts

| Key | Action |
|---|---|
| <kbd>V</kbd> <kbd>A</kbd> <kbd>R</kbd> <kbd>E</kbd> <kbd>L</kbd> <kbd>P</kbd> <kbd>H</kbd> <kbd>T</kbd> <kbd>N</kbd> <kbd>B</kbd> <kbd>C</kbd> | Select, arrow, rectangle, ellipse, line, pen, highlighter, text, step, blur, crop |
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
| Video | Windows Graphics Capture / bundled ffmpeg |
| GIF | `gifski` |
| Library | SQLite |

Windows is the first target; macOS and Linux will follow.

## Roadmap

1. **Capture + editor:** ~~region capture, hotkey, copy and save, annotation editor~~ ✓, window capture, tray icon
2. **Library:** history, tags, search, drag and drop
3. **Video:** screen recording with audio, MP4/GIF export, trimming
4. **Advanced:** scrolling capture, OCR, styles, upload targets
5. **Distribution:** signed installers, auto-update, winget and Scoop packages

## Development

Requirements: [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install
npm run tauri dev     # run the app in development mode
npm run tauri build   # build an installer
```

## Contributing

Issues and pull requests are welcome. For larger changes, please open an issue first to discuss what you'd like to change.

## License

[MIT](LICENSE) © Yunus Kaya
