<h2 align="center">🌌 Aurora Music Player</h2>

<div align="center">

An **ad-free** third-party music player with a fresh, tech-styled interface and **lossless FLAC download**.
Search, stream, and download (selectable quality); downloaded files are automatically embedded with **cover art** and **lyrics**, named as `Artist - Song.ext`.

[![GitHub stars](https://img.shields.io/github/stars/CaryonShinchan/AuroraMusicPlayer?style=for-the-badge&logo=github&label=Stars&logoColor=white&color=22c55e)](https://github.com/CaryonShinchan/AuroraMusicPlayer/stargazers)
[![GitHub release](https://img.shields.io/github/v/release/CaryonShinchan/AuroraMusicPlayer?style=for-the-badge&logo=github&label=Release&logoColor=white&color=1a67af)](https://github.com/CaryonShinchan/AuroraMusicPlayer/releases)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge&color=6366f1)](./LICENSE)

[English](./README.en.md) | [中文](./README.md)

</div>

<div align="center">
  <img src="./docs/screenshots/demo.gif" alt="Aurora Music Player demo" width="540" />
</div>

## Features

- 🔍 **Multi-source search**
  - NetEase Cloud Music, QQ Music (real data + cross-source resolution)
  - Migu, JOOX, Qianqian Music, Kugou, Bilibili (powered by go-music-api local service)
  - Tidal, Qobuz
- 🎼 **Playback**
  - Online streaming, seek, play modes (list / single / shuffle)
  - Volume control, synced lyrics with auto-scroll, immersive fullscreen lyrics
  - Play queue (remove single / batch remove / clear)
- 💿 **Lossless download**
  - Five quality tiers: Hi-Res / Lossless FLAC / 320K / 192K / 128K
  - Auto-embeds cover art (FLAC `PICTURE` / MP3 `APIC`) and lyrics (FLAC `LYRICS` / MP3 `USLT`)
  - Configurable filename order (Artist-Song / Song-Artist) and format (auto / FLAC / MP3)
- ❤️ **Favorites & playlists**
  - One-click favorite with count badge
  - Create playlists, import NetEase / QQ Music playlists
- 📥 **Download manager**: real-time progress, completed list
- 🔐 **Source authenticity check**: no silent impersonation when a third-party source fails — clearly labels the actual source and notifies fallback
- 🎨 **UI & skins**
  - Light / dark themes
  - Three skins: Aurora (default) / Bamboo / Sunset
  - Frameless custom title bar on desktop (dark frosted glass, theme-aware)

## Screenshots

<div align="center">

| Home | Search |
| :---: | :---: |
| <img src="./docs/screenshots/home.png" alt="Home" width="420" /> | <img src="./docs/screenshots/search.png" alt="Search" width="420" /> |

| Now Playing | Lyrics |
| :---: | :---: |
| <img src="./docs/screenshots/playing.png" alt="Now Playing" width="420" /> | <img src="./docs/screenshots/lyrics.png" alt="Lyrics" width="420" /> |

</div>

## Introduction

A third-party music player with a built-in local service, supporting lossless download, cover & lyrics embedding, a desktop client (Electron) and a web client.

## Audio Sources

This project relies on third-party free music APIs, which are subject to rate limiting and instability. To ensure availability, the backend implements **automatic multi-source failover**:

| Source | Purpose | Notes |
| --- | --- | --- |
| NetEase Cloud official | Primary | Direct connection, stable lossless |
| QQ Music | Search / cover / lyrics | Real data, playback falls back cross-source |
| go-music-api | Migu / JOOX / Qianqian / Bilibili / Kugou | Local aggregation service (port 8080); **Migu supports login-free lossless FLAC playback/download of QQ-exclusive songs (e.g. Jay Chou)** |
| GD Music / Meting | Fallback | Auto-switches when a primary source fails |

> **About go-music-api**: Migu, JOOX, Qianqian, Bilibili, Kugou rely on the local sidecar service `vendor/go-music-api/go-music-api.exe` (auto-started with the main service).
> The binary is **not included in the source repo** for size reasons. Download the platform-matching `go-music-api` executable from upstream [guohuiyuan/go-music-api](https://github.com/guohuiyuan/go-music-api), rename it to `go-music-api.exe` (Windows) and place it under `vendor/go-music-api/`, or download the fully packaged bundle from [Releases](https://github.com/CaryonShinchan/AuroraMusicPlayer/releases).
> You can also point `GO_MUSIC_API_URL` to an external instance, or set `GO_MUSIC_API=off` to disable it.

## About QQ Music

QQ Music has no public API for individual developers, and free unauthenticated streaming endpoints are generally unavailable. This project uses a **real data + cross-source resolution** strategy for QQ Music: search / cover / lyrics use real data, while playback / download automatically fall back to NetEase Cloud to resolve the same song (marked as `QQ音乐 ↻` in the UI).

## Getting Started

```bash
# Requirements: Node.js >= 18

# 1. Install dependencies (add --registry if the default npm registry is unreachable)
npm install --registry=https://registry.npmmirror.com

# 2. Start (default: http://localhost:3000)
npm start
```

## Desktop (Electron)

- Package the Windows installer: `npm run dist` (outputs `dist/AuroraMusic-<version>-Setup.exe`)
- Run the desktop client locally: `npm run desktop`
- The desktop client auto-starts the backend on a built-in port — no extra command line needed. Single-instance: relaunching focuses the existing window.

## Project Structure

```
.
├── server.js              # Express backend (search / resolve / download / metadata / failover)
├── lib/
│   ├── netease.js         # NetEase Cloud official API
│   ├── qq.js              # QQ Music (real data + cross-source fallback)
│   ├── goapi.js           # go-music-api client (sidecar process management)
│   ├── gd.js              # GD Music API client
│   ├── meting.js          # Meting client (fallback)
│   ├── flac.js            # FLAC metadata writer (Vorbis Comment + PICTURE block)
│   ├── meta.js            # Unified metadata embedding (FLAC / MP3)
│   ├── duration.js        # Audio duration / quality probe (cached)
│   └── config.js          # Configuration
├── electron/
│   ├── main.js            # Electron main process (frameless window + IPC)
│   └── preload.js         # Preload script (contextBridge window controls)
├── public/
│   ├── index.html
│   ├── css/               # style.css + two skins (loaded on demand)
│   └── js/app.js          # Frontend logic
├── build/                 # Icon assets (icon.png / icon.ico / afterPack.js)
└── package.json
```

## Technical Highlights

- **FLAC metadata**: pure-JS Vorbis Comment + PICTURE block writing, no external binary like `metaflac` needed — cross-platform
- **MP3 metadata**: `node-id3` for ID3v2 (APIC cover + USLT lyrics)
- **Rate-limit avoidance**: request throttling + in-memory cache + backoff retry + multi-source failover
- **Audio resolution cache**: caches results by `source:id:quality:title:artist:duration`, eliminating repeated resolution latency on track switch
- **CORS**: audio / cover / lyrics are all proxied through the backend

## Support ☕️

If this project helps you, feel free to buy me a coffee ☕️ or milk tea 🧋

| WeChat | Alipay |
| :---: | :---: |
| <img src="./docs/wechat.jpg" alt="WeChat" width="220"> <br><small>Coffee keeps me coding ☕️</small> | <img src="./docs/alipay.jpg" alt="Alipay" width="220"> <br><small>A milk tea would be nice 🧋</small> |

## Support the project ⭐

If this project helps you, please consider giving it a **Star** ⭐ — it encourages the author and makes it easy for you to find it again.

## Issues

## Disclaimer

This software is for learning and communication only. Commercial use is prohibited; you assume all responsibility otherwise.
All music copyrights belong to their original authors. Please support the official releases; this software is intended solely for development education.

## License

[MIT](./LICENSE)
