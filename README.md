# AGY iOS Simulator

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Platform: macOS](https://img.shields.io/badge/Platform-macOS%20%2B%20Xcode-black.svg)](#requirements)
[![Zero Dependencies](https://img.shields.io/badge/npm%20dependencies-0-brightgreen.svg)](#architecture)

An interactive **iOS Simulator Side Panel + Headless MCP Automation** plugin for **Antigravity** on macOS — inspired by Claude Code Desktop's iOS Simulator pane.

为 **Antigravity** 打造的 macOS 原生 **iOS 模拟器侧边栏与 Agent 自动化调试插件**，复刻 Claude Code Desktop 风格的右侧实时交互界面，并内置 17 个无头 MCP 工具，打通「改代码 → 编译安装 → 实时看图 → 触控交互 → 抓日志排错」完整闭环。

---

## Highlights / 核心特性

- **Zero External Dependencies / 零外部依赖**
  - Uses Apple's built-in `CoreSimulator.framework` & `SimulatorKit.framework` via a lightweight native Swift bridge (`native/ios-sim-bridge.swift`) + pure Node.js standard library (zero `npm install`, no `idb`, no WebDriverAgent, no need to open `Simulator.app`).
- **Claude Code Desktop-Style Side Panel / 同款侧边栏实时交互面板**
  - Direct `IOSurface` framebuffer mirroring over WebSocket (with `IOSurfaceGetSeed` dirty-frame detection and automatic HTTP frame fallback).
  - Dual compact top bar (`Edit / Device / View` menus, grouped simulator picker with boot/detach/shutdown/create, and 4 zoom controls: Zoom Out / Fit / 1:1 / Zoom In).
  - Realistic titanium iPhone/iPad bezel with clickable side hardware buttons (Action, Volume +/-, Power), floating 5-icon bottom pill (Home, Rotate, PNG Screenshot, WebM Recording, Developer Drawer), mouse-to-touch/drag/scroll, and direct keyboard forwarding.
- **Built-In Developer Drawer / 内置开发调试抽屉**
  - Real-time filtered system & app logs (`simctl spawn log stream`).
  - Installed user apps list (Launch / Stop) + one-click Xcode Build & Run.
  - Deep Link / URL launcher, CJK/Unicode text input, bidirectional pasteboard sync, GPS location presets, 9:41 clean status bar, Dark/Light appearance toggle, and simulator erase.
- **Autonomous Agent Debugging (17 MCP Tools + Skill) / Agent 无头自动化闭环**
  - Exposes 17 native MCP tools so Antigravity can autonomously boot simulators, build & run Xcode projects, capture live inline screenshots for multimodal inspection, tap/swipe/type/press buttons, open URLs, toggle appearance, simulate GPS, and inspect unified logs — while every action streams live in your side panel.

---

## Requirements / 环境要求

- **macOS** (Apple Silicon / Intel)
- **Xcode** with at least one iOS Simulator runtime installed (`xcode-select` configured)
- **Node.js** 18+ (Node 22/24 recommended)
- **Antigravity** desktop app

---

## Quick Install / 快速安装

```bash
git clone https://github.com/erdfws/agy-ios-simulator.git
cd agy-ios-simulator
chmod +x scripts/build.sh scripts/install.sh
./scripts/install.sh
```

`scripts/install.sh` will:
1. Compile `native/ios-sim-bridge.swift` into `bin/ios-sim-bridge` against your local macOS SDK.
2. Symlink the plugin directory to `~/.gemini/config/plugins/ios-simulator`.

Antigravity automatically discovers the plugin, launches its Sidecar panel, and loads the MCP server + `ios-simulator` skill without manual config editing.

> **After an Xcode upgrade**: re-run `./scripts/build.sh` to recompile the native bridge if needed.

---

## Architecture / 架构概览

```text
agy-ios-simulator/
├── native/ios-sim-bridge.swift          # Native Swift bridge (CoreSimulator IOSurface + IndigoHID)
├── lib/simctl.mjs                       # Shared xcrun simctl / xcodebuild / bridge wrapper
├── sidecars/ios-simulator/
│   ├── sidecar.json                     # Antigravity AUX_PANE sidecar manifest
│   ├── server.mjs                       # Zero-dep HTTP + RFC6455 WebSocket + inline single-doc server
│   └── public/                          # Claude Code Desktop-style interactive frontend
├── mcp/server.mjs                       # Zero-dep Stdio JSON-RPC 2.0 MCP Server (17 tools)
├── skills/ios-simulator/SKILL.md        # Antigravity agent skill instructions
├── scripts/
│   ├── build.sh                         # Compiles bin/ios-sim-bridge
│   └── install.sh                       # Builds & symlinks into ~/.gemini/config/plugins/ios-simulator
├── plugin.json                          # Antigravity plugin manifest
└── mcp_config.json                      # MCP server registration
```

---

## MCP Tools / Agent 自动化工具清单

| Tool | Description |
| :--- | :--- |
| `ios_list_simulators` | List available iOS simulators (booted devices first) |
| `ios_boot_simulator` | Boot a simulator headless and wait until ready |
| `ios_shutdown_simulator` | Shutdown a running simulator |
| `ios_screenshot` | Fast native `IOSurface` capture returning inline image + metadata |
| `ios_tap` | Native HID tap (supports normalized `0..1` or pixel coordinates, plus long press) |
| `ios_swipe` | Smooth ease-out HID swipe / scroll gesture |
| `ios_type_text` | Type ASCII via HID keystrokes or Unicode/CJK via pasteboard + `⌘V` |
| `ios_press_button` | Trigger `home`, `lock`, `volume_up`, `volume_down`, `siri`, or `shake` |
| `ios_open_url` | Open URLs, Universal Links, or custom Deep Links |
| `ios_set_appearance` | Toggle simulator `dark` / `light` mode |
| `ios_list_apps` | List installed apps (user or system) |
| `ios_install_app` | Install a `.app` bundle |
| `ios_launch_app` | Launch an app by bundle identifier |
| `ios_terminate_app` | Terminate a running app |
| `ios_build_and_run` | Build Xcode `.xcodeproj`/`.xcworkspace` for `iphonesimulator`, install, and launch |
| `ios_get_logs` | Query recent unified logs (`simctl spawn log show`) with optional `NSPredicate` |
| `ios_set_location` | Simulate GPS coordinates or clear mock location |

---

## Keyboard Shortcuts / 快捷键

When the simulator screen is focused:

| Shortcut | Action |
| :--- | :--- |
| `⌘⇧H` | Home |
| `⌘L` | Lock / Wake |
| `⌘↑` / `⌘↓` | Volume Up / Down |
| `⌃⌘Z` | Shake Gesture (Dev Menu) |
| `⌘0` / `⌘1` | Fit to Window / Actual Size (1:1) |
| `⌘+` / `⌘-` | Zoom In / Zoom Out |

---

## License

[MIT](./LICENSE) © 2026 [erdfws](https://github.com/erdfws)
