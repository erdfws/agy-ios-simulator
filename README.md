# AGY iOS Simulator

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%2B%20Xcode-black.svg" alt="Platform: macOS + Xcode">
  <img src="https://img.shields.io/badge/npm%20dependencies-0-brightgreen.svg" alt="Zero Dependencies">
</p>

An interactive **iOS Simulator Side Panel + Headless MCP Automation** plugin for **Antigravity** on macOS — inspired by Claude Code Desktop's iOS Simulator pane.

Build, mirror, touch, type, inspect screenshots, and stream logs right next to your Antigravity conversation without opening `Simulator.app` or installing third-party automation frameworks.

---

## Preview

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/side-panel.png" alt="iOS Simulator Side Panel" width="360" />
      <br />
      <sub><strong>Live Side Panel</strong> — Titanium bezel, clickable hardware buttons, zoom controls &amp; 5-icon floating bar</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/dev-drawer.png" alt="Developer Tools Drawer" width="360" />
      <br />
      <sub><strong>Developer Drawer</strong> — Live logs, Xcode build &amp; run, deep links, GPS simulation &amp; quick controls</sub>
    </td>
  </tr>
</table>

---

## Highlights

- **Zero External Dependencies**
  - Dynamically loads Apple's native `CoreSimulator.framework` and `SimulatorKit.framework` via a compiled Swift bridge (`native/ios-sim-bridge.swift`) plus pure Node.js standard library — zero `npm install`, no `idb`, no WebDriverAgent, no `Simulator.app` window required.
- **Claude Code Desktop-Style Side Panel**
  - Direct `IOSurface` framebuffer streaming over WebSocket with `IOSurfaceGetSeed` dirty-frame detection (near-zero idle CPU) and automatic HTTP frame fallback.
  - Dual minimal top bar: `Edit / Device / View` menus, grouped simulator switcher (`Boot`, `Detach`, `Shutdown`, `Add simulator…`), and 4 zoom buttons (`Zoom Out`, `Fit`, `1:1`, `Zoom In`).
  - Realistic titanium iPhone/iPad bezel with clickable side hardware buttons (Action, Volume +/-, Power), floating 5-icon pill bar (Home, Rotate, PNG Screenshot, WebM Recording, Developer Drawer), mouse-to-touch/drag/wheel scrolling, and keyboard forwarding.
- **Built-In Developer Drawer**
  - Real-time filtered system & app logs (`simctl spawn log stream`).
  - Installed user apps list (Launch / Stop) and one-click Xcode Build & Run.
  - Deep Link / URL launcher, CJK/Unicode text input, bidirectional pasteboard sync, GPS location presets, 9:41 clean status bar, Dark/Light appearance toggle, and simulator erase.
- **Autonomous Agent Debugging (17 MCP Tools + Skill)**
  - Exposes 17 native MCP tools so Antigravity can autonomously boot simulators, build & run Xcode projects, capture live inline screenshots for multimodal inspection, tap/swipe/type/press buttons, open URLs, toggle appearance, simulate GPS, and inspect unified logs — while every action streams live in your side panel.

---

## Requirements

- **macOS** (Apple Silicon / Intel)
- **Xcode** with at least one iOS Simulator runtime installed (`xcode-select` configured)
- **Node.js** 18+ (Node 22/24 recommended)
- **Antigravity** desktop app

---

## Quick Install

```bash
git clone https://github.com/erdfws/agy-ios-simulator.git
cd agy-ios-simulator
chmod +x scripts/build.sh scripts/install.sh
./scripts/install.sh
```

`scripts/install.sh` compiles `native/ios-sim-bridge.swift` into `bin/ios-sim-bridge` against your local macOS SDK and symlinks this directory to `~/.gemini/config/plugins/ios-simulator`.

Antigravity discovers the plugin automatically, starts the Sidecar panel, and enables the MCP server + `ios-simulator` skill without manual configuration.

> **After an Xcode upgrade**: re-run `./scripts/build.sh` to recompile the native bridge if needed.

---

## Debugging with Antigravity Agent

Once installed, open any iOS / SwiftUI / React Native / Flutter project in Antigravity, toggle the **iOS Simulator** side panel on the right, and prompt the agent naturally:

- *"Build and run this Xcode project on the booted iPhone simulator, take a screenshot, and check if the home layout has any overlap."*
- *"Tap the login button, enter a test account, capture the last 2 minutes of app logs, fix the crash, and re-verify."*
- *"Compare the detail screen in both Light and Dark mode, then test opening `myapp://item/42`."*

---

## Architecture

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
├── docs/screenshots/                    # Side panel preview screenshots
├── plugin.json                          # Antigravity plugin manifest
└── mcp_config.json                      # MCP server registration
```

---

## MCP Tools (17)

| Tool | Description |
| :--- | :--- |
| `ios_list_simulators` | List available iOS simulators (booted devices first) |
| `ios_boot_simulator` | Boot a simulator headless and wait until ready |
| `ios_shutdown_simulator` | Shutdown a running simulator |
| `ios_screenshot` | Fast native `IOSurface` capture returning inline image + metadata |
| `ios_tap` | Native HID tap (normalized `0..1` or pixel coordinates, plus long press) |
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

## Keyboard Shortcuts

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
