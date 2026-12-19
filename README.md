# Shotwright

An open-source, Snagit-like desktop app for taking screenshots, marking them up and recording the screen.

> **Status:** early development. The app shell is in place; capture features are being built.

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

1. **Capture + editor:** region/window/full-screen capture, hotkeys, annotation editor, copy and save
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
