# Pulse Monitor

A local Electron app that monitors system performance, estimates power usage by application, and runs quick benchmarks — like a Task Manager that lives on your Mac.

## Features

- **Overview** — CPU sparkline, memory, battery/power, disk, per-core load
- **Processes** — All apps grouped by name with CPU, memory, and power share
- **Power** — Battery stats and energy impact distribution by app
- **Benchmarks** — Local CPU, memory, and disk tests (nothing leaves your machine)
- **Menu bar tray** — Stays running in the background; close window to hide, not quit
- **Launch at login** — Enabled by default when installed

## Quick start (development)

```bash
npm install
npm start
```

## Build a standalone app (no npm run needed)

```bash
npm install
npm run build:mac
```

This creates `dist/Pulse Monitor.app` and a `.dmg` installer. Drag the app to **Applications** and open it like any other Mac app.

After installing:
1. Open **Pulse Monitor** from Applications
2. It adds itself to **Login Items** so it starts with your Mac
3. Click the menu bar icon to show/hide the window

## Notes

- Power usage is **estimated** from CPU and memory (similar to Activity Monitor's energy impact). True watt-level per-process data on macOS requires elevated system access.
- All monitoring runs locally — no network calls, no cloud.
