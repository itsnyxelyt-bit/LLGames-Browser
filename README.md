# LLGames Browser

A simple Chromium-based browser built with Electron.

## Features
- Tabs, smart address bar, keyboard shortcuts
- Custom new-tab page with image/video wallpaper, shortcuts, clocks, focus timer, checklist
- Download manager (pause / resume / cancel) and right-click "Download image"

## Run from source
```bash
npm install
npm start
```

## Build (Windows)
```bash
npm run build
```
Installers are created in `dist/`.

## Privacy
LLGames Browser does not collect personal data and has no analytics. Settings, wallpaper and download history are stored locally on your computer. The new-tab page requests the weather from Open-Meteo and shortcut icons from Google's favicon service.

## License
MIT
