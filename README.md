<h2 align="center">🌌 极光音乐 · Aurora Music Player</h2>

<div align="center">

一个**无广告**、界面清新科技感、支持**无损 FLAC 下载**的第三方音乐播放器。
搜索、在线播放、下载（可选音质），下载文件自动嵌入**封面**与**歌词**，文件名规范为「歌手名-歌曲名.扩展名」。

[![GitHub stars](https://img.shields.io/github/stars/CaryonShinchan/AuroraMusicPlayer?style=for-the-badge&logo=github&label=Stars&logoColor=white&color=22c55e)](https://github.com/CaryonShinchan/AuroraMusicPlayer/stargazers)
[![GitHub release](https://img.shields.io/github/v/release/CaryonShinchan/AuroraMusicPlayer?style=for-the-badge&logo=github&label=Release&logoColor=white&color=1a67af)](https://github.com/CaryonShinchan/AuroraMusicPlayer/releases)
[![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge&color=6366f1)](./LICENSE)

<br>

[中文](./README.md) · [English](./README.en.md)

</div>

<div align="center">
  <img src="./docs/screenshots/demo.gif" alt="极光音乐播放器演示" width="540" />
</div>

## 主要功能

- 🔍 **多音源搜索**
  - 网易云、QQ音乐（真实数据 + 跨源解析）
  - 咪咕、JOOX、千千音乐、酷狗、B站（基于 go-music-api 本地服务）
  - Tidal、Qobuz
- 🎼 **音乐播放**
  - 在线播放、进度拖动、播放模式（列表 / 单曲 / 随机）
  - 音量控制、同步歌词自动滚动、全屏沉浸歌词
  - 播放队列（单条删除 / 批量删除 / 清空）
- 💿 **无损下载**
  - 五档音质：Hi-Res 无损 / 无损 FLAC / 320K / 192K / 128K
  - 自动嵌入封面（FLAC `PICTURE` / MP3 `APIC`）与歌词（FLAC `LYRICS` / MP3 `USLT`）
  - 可配置文件名顺序（歌手-歌名 / 歌名-歌手）、格式（自动 / FLAC / MP3）
- ❤️ **收藏与歌单**
  - 一键收藏、数量角标
  - 新建歌单、导入网易云 / QQ音乐歌单
- 📥 **下载管理**：实时进度、已完成列表
- 🔐 **音源真实性校验**：第三方源失效时不再静默冒充，明确标注真实来源并提示回退
- 🎨 **界面与皮肤**
  - 明暗双主题
  - 三套风格：极光 Aurora（默认）/ 青竹 Bamboo / 落日 Sunset
  - 桌面端无边框自定义标题栏（深色毛玻璃，融入主题）

## 软件截图

<div align="center">

| 首页 | 搜索 |
| :---: | :---: |
| <img src="./docs/screenshots/home.png" alt="首页" width="420" /> | <img src="./docs/screenshots/search.png" alt="搜索" width="420" /> |

| 在线播放 | 歌词 |
| :---: | :---: |
| <img src="./docs/screenshots/playing.png" alt="在线播放" width="420" /> | <img src="./docs/screenshots/lyrics.png" alt="歌词" width="420" /> |

</div>

## 项目简介

一个第三方音乐播放器，内置本地服务，支持无损下载、封面歌词嵌入、桌面端（Electron）与网页端。

## 音源说明

本项目依赖第三方免费音乐 API，此类接口存在限流与不稳定的情况。为保障可用性，后端实现了**多数据源自动故障转移**：

| 数据源 | 用途 | 说明 |
| --- | --- | --- |
| 网易云官方 | 主源 | 直连，无损稳定 |
| QQ音乐 | 搜索 / 封面 / 歌词 | 真实数据，播放走跨源回退 |
| go-music-api | 咪咕 / JOOX / 千千 / B站 / 酷狗 | 本地聚合服务（端口 8080），**咪咕可免登录播放/下载周杰伦等 QQ 独占歌曲的无损 FLAC** |
| GD音乐台 / 祈杰 Meting | 备用兜底 | 任一主源失败时自动切换 |

> **关于 go-music-api**：咪咕、JOOX、千千、B站、酷狗等音源依赖本地 sidecar 服务 `vendor/go-music-api/go-music-api.exe`（随主服务自动拉起）。
> 出于体积考虑该二进制**未纳入源码仓库**，请从上游 [guohuiyuan/go-music-api](https://github.com/guohuiyuan/go-music-api) 下载对应平台的 `go-music-api` 可执行文件，重命名为 `go-music-api.exe`（Windows）后放入 `vendor/go-music-api/` 目录，或从本项目 [Releases](https://github.com/CaryonShinchan/AuroraMusicPlayer/releases) 下载打包好的完整包。
> 也可通过环境变量 `GO_MUSIC_API_URL` 指向外部实例，或 `GO_MUSIC_API=off` 关闭该源。

## QQ音乐说明

QQ音乐无面向个人开发者的公开 API，免费无鉴权接口的播放直链普遍不可用。本项目对 QQ音乐采用**真实数据 + 跨源解析**策略：搜索 / 封面 / 歌词使用真实数据，播放 / 下载自动跨源回退到网易云解析同一首歌（界面以 `QQ音乐 ↻` 标识）。

## 项目启动

```bash
# 环境要求：Node.js >= 18

# 1. 安装依赖（如公司内网 npm 源不可用，可加 --registry 参数）
npm install --registry=https://registry.npmmirror.com

# 2. 启动（默认 http://localhost:3000）
npm start
```

## 桌面版（Electron）

- 打包 Windows 安装程序：`npm run dist`（生成 `dist/AuroraMusic-<版本>-Setup.exe`）
- 本地调试桌面版：`npm run desktop`
- 桌面版启动时会在内置端口自动拉起后端，**无需另开命令行**；单实例运行，重复启动会聚焦已有窗口

## 项目结构

```
.
├── server.js              # Express 后端（搜索/取址/下载/元数据嵌入/跨源回退）
├── lib/
│   ├── netease.js         # 网易云官方接口
│   ├── qq.js              # QQ音乐（真实数据 + 跨源回退）
│   ├── goapi.js           # go-music-api 本地服务客户端（sidecar 进程管理）
│   ├── gd.js              # GD音乐台 API 客户端
│   ├── meting.js          # 祈杰 Meting 客户端（备源）
│   ├── flac.js            # FLAC 元数据写入（Vorbis Comment + PICTURE 块）
│   ├── meta.js            # 元数据嵌入统一入口（FLAC / MP3）
│   ├── duration.js        # 音频时长 / 品质探测（带缓存）
│   └── config.js          # 配置
├── electron/
│   ├── main.js            # Electron 主进程（无边框窗口 + 窗口控制 IPC）
│   └── preload.js         # preload 脚本（contextBridge 暴露窗口控制）
├── public/
│   ├── index.html
│   ├── css/               # style.css + 两套皮肤（按需加载）
│   └── js/app.js          # 前端交互逻辑
├── build/                 # 图标资源（icon.png / icon.ico / afterPack.js）
└── package.json
```

## 技术要点

- **FLAC 元数据**：纯 JS 实现 Vorbis Comment + PICTURE 块写入，无需 `metaflac` 等外部二进制，跨平台可用
- **MP3 元数据**：`node-id3` 写入 ID3v2（APIC 封面 + USLT 歌词）
- **限流规避**：请求节流 + 内存缓存 + 退避重试 + 多源自动故障转移
- **音频解析缓存**：按「源:id:音质:歌名:歌手:时长」缓存解析结果，消除切歌时的重复解析延迟
- **跨域**：音频 / 封面 / 歌词均经后端代理

## 赞赏 ☕️

如果这个项目对你有帮助，欢迎请我喝杯咖啡 ☕️ 或来杯奶茶 🧋

| 微信赞赏 | 支付宝赞赏 |
| :---: | :---: |
| <img src="./docs/wechat.jpg" alt="微信赞赏码" width="220"> <br><small>喝杯咖啡继续干 ☕️</small> | <img src="./docs/alipay.jpg" alt="支付宝赞赏码" width="220"> <br><small>来杯奶茶吧~ 🧋</small> |

## 支持项目 ⭐

如果这个项目对你有帮助，欢迎点亮 **Star** ⭐，既是对作者的鼓励，也方便你随时回来找到它。

## 欢迎提 Issues

## 声明

本软件仅用于学习交流，禁止用于商业用途，否则后果自负。
音乐资源版权归原作者所有，希望大家还是要多多支持官方正版，此软件仅用作开发教学。

## License

[MIT](./LICENSE)
