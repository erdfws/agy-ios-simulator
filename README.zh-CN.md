# AGY iOS Simulator

<p align="center">
  <a href="./README.md">English</a> | <strong>简体中文</strong>
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%2B%20Xcode-black.svg" alt="Platform: macOS + Xcode">
  <img src="https://img.shields.io/badge/npm%20dependencies-0-brightgreen.svg" alt="零外部依赖">
</p>

专为 **Antigravity（macOS）** 打造的 **iOS 模拟器交互式侧边栏 + Agent 无头自动化调试插件**，视觉与交互体验对标 Claude Code Desktop 的 iOS Simulator 面板。

无需打开系统 `Simulator.app` 窗口，也无需安装 `idb` 或 WebDriverAgent，即可在对话右侧实时投屏操控 iOS 模拟器，并让 Antigravity Agent 自动完成「修改代码 → 编译安装 → 截图看图 → 点击交互 → 抓日志排查」的完整调试闭环。

---

## 界面预览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/side-panel.png" alt="iOS Simulator 侧边栏主视图" width="360" />
      <br />
      <sub><strong>右侧边栏实时主视图</strong> — 双行顶栏、钛金属仿真机身与可点击物理侧键、底部 5 图标悬浮胶囊</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/dev-drawer.png" alt="内置开发调试抽屉" width="360" />
      <br />
      <sub><strong>可折叠开发调试抽屉</strong> — 实时日志流、已装应用与 Xcode 编译运行、Deep Link、GPS 模拟与快捷控制</sub>
    </td>
  </tr>
</table>

---

## 核心特性

- **零外部依赖，开箱即用**
  - 原生 Swift 桥接程序（`native/ios-sim-bridge.swift`）直接调用系统自带的 `CoreSimulator.framework` 与 `SimulatorKit.framework`，后端仅使用 Node.js 标准库，无需 `npm install`，也不依赖第三方驱动。
- **Claude Code Desktop 同款极简侧边栏**
  - 直接读取 `IOSurface` 帧缓冲并通过 WebSocket 实时推流，基于 `IOSurfaceGetSeed` 变更检测实现静止零负载，并内置 HTTP 抓帧兜底通道。
  - 双行极简顶栏：`Edit / Device / View` 菜单、按 iOS 运行时分组的机型切换器（支持一键启动、分离预览、关机与新建模拟器）以及 4 枚缩放控制按钮（缩小、自适应、1:1、放大）。
  - 居中展示带可点击物理侧键（动作键、音量加/减、锁屏键）的仿真机身，底部配备 5 图标悬浮工具胶囊（Home、横竖屏旋转、PNG 截图、WebM 录屏、调试抽屉），支持鼠标点击/拖拽/滚轮滑动及键盘直连输入。
- **内置开发调试抽屉**
  - 支持 `simctl spawn log stream` 实时系统/应用日志流与关键字过滤。
  - 支持查看已安装用户应用（一键启停）与 Xcode 项目一键编译运行。
  - 支持打开 URL / Deep Link、中英文/Unicode 文本输入、剪贴板双向同步、模拟 GPS 定位、一键 9:41 满电状态栏、深浅色外观切换及抹除数据。
- **17 个无头 MCP 工具 + Agent Skill**
  - 让 Antigravity Agent 能够自主启停设备、编译安装运行 App、捕获原生画面内联看图、执行点击/滑动/输入/物理按键、切换外观、打开链接并抓取日志排错；Agent 的每一步操作都会实时同步展示在右侧边栏画面中。

---

## 环境要求

- **macOS**（Apple Silicon / Intel）
- **Xcode**（已安装至少一个可用的 iOS Simulator 运行时，并配置好 `xcode-select`）
- **Node.js** 18 及以上版本（推荐 Node 22 / 24）
- **Antigravity** 桌面端

---

## 快速安装

```bash
git clone https://github.com/erdfws/agy-ios-simulator.git
cd agy-ios-simulator
chmod +x scripts/build.sh scripts/install.sh
./scripts/install.sh
```

执行 `./scripts/install.sh` 后会自动完成两件事：
1. 基于本机 macOS SDK 编译 `native/ios-sim-bridge.swift` 生成 `bin/ios-sim-bridge`。
2. 将当前插件目录软链接到 `~/.gemini/config/plugins/ios-simulator`。

Antigravity 会自动发现该插件，拉起侧边栏 Sidecar 服务，并加载 MCP 工具与 `ios-simulator` 技能，无需手动修改配置文件。

> **提示**：后续升级 Xcode 后如遇底层私有框架变动，重新运行一次 `./scripts/build.sh` 即可重新编译原生桥接程序。

---

## 在 Antigravity 中用自然语言调试 App

安装完成后，在 Antigravity 中打开任意 iOS / SwiftUI / React Native / Flutter 工程，展开右侧 **iOS Simulator** 侧边栏，然后直接向 Agent 下达调试指令：

- **自动编译并视觉验收**：
  > 「把当前 Xcode 项目编译运行到已启动的 iPhone 模拟器，启动后截图检查首页有没有排版错位或按钮被遮挡。」
- **复现 Bug 并查日志定位修复**：
  > 「在模拟器里点击登录按钮并输入测试账号，抓取最近 2 分钟的 App 日志定位报错原因，修完代码后重新编译验证。」
- **多状态回归测试**：
  > 「分别在浅色和深色模式下截图对比详情页，再测试打开 `myapp://order/123` 这个 Deep Link 以及把定位切到北京后的界面展示。」

---

## 项目结构

```text
agy-ios-simulator/
├── native/ios-sim-bridge.swift          # 原生 Swift 桥接（CoreSimulator IOSurface + IndigoHID）
├── lib/simctl.mjs                       # 共享 simctl / xcodebuild / 桥接封装
├── sidecars/ios-simulator/
│   ├── sidecar.json                     # Antigravity 右侧辅助面板配置
│   ├── server.mjs                       # 零依赖 HTTP + RFC6455 WebSocket + 单页内联服务
│   └── public/                          # Claude Code Desktop 风格侧边栏前端
├── mcp/server.mjs                       # 零依赖 Stdio JSON-RPC 2.0 MCP 服务（17 项工具）
├── skills/ios-simulator/SKILL.md        # Antigravity Agent 技能说明
├── scripts/
│   ├── build.sh                         # 编译 bin/ios-sim-bridge
│   └── install.sh                       # 编译并软链接安装到 ~/.gemini/config/plugins/ios-simulator
├── docs/screenshots/                    # 侧边栏高清预览截图
├── plugin.json                          # Antigravity 插件清单
└── mcp_config.json                      # MCP 服务注册配置
```

---

## MCP 自动化工具清单（共 17 项）

| 工具名 | 说明 |
| :--- | :--- |
| `ios_list_simulators` | 枚举可用 iOS 模拟器（已开机设备排在最前） |
| `ios_boot_simulator` | 无窗口冷启动指定模拟器并等待系统就绪 |
| `ios_shutdown_simulator` | 关闭正在运行的模拟器 |
| `ios_screenshot` | 直接读取 `IOSurface` 抓帧并内联回传图像给模型视觉检查 |
| `ios_tap` | 注入原生 HID 点击（支持 0..1 归一化或像素坐标，支持长按） |
| `ios_swipe` | 注入带缓动曲线的原生 HID 滑动/滚动手势 |
| `ios_type_text` | 向焦点输入框键入文本（ASCII 走 HID 键码，中文/Unicode 走剪贴板粘贴） |
| `ios_press_button` | 触发 `home`、`lock`、`volume_up`、`volume_down`、`siri` 或 `shake` 摇晃 |
| `ios_open_url` | 在模拟器中打开网页链接、Universal Link 或自定义 Deep Link |
| `ios_set_appearance` | 切换模拟器 `dark`（深色）或 `light`（浅色）外观 |
| `ios_list_apps` | 列出模拟器已安装的用户应用或系统应用 |
| `ios_install_app` | 安装指定的 `.app` 应用包 |
| `ios_launch_app` | 按 Bundle ID 启动已安装应用 |
| `ios_terminate_app` | 终止运行中的应用进程 |
| `ios_build_and_run` | 编译 Xcode `.xcodeproj` / `.xcworkspace` 并自动安装启动到目标模拟器 |
| `ios_get_logs` | 读取最近统一日志（`simctl spawn log show`），支持 `NSPredicate` 按进程过滤 |
| `ios_set_location` | 模拟指定经纬度 GPS 定位或清除模拟定位 |

---

## 侧边栏快捷键

点击模拟器画面聚焦后，可直接使用与 Claude Code Desktop 一致的快捷键：

| 快捷键 | 功能 |
| :--- | :--- |
| `⌘⇧H` | Home 主屏幕 |
| `⌘L` | 锁屏 / 唤醒 |
| `⌘↑` / `⌘↓` | 音量 + / 音量 - |
| `⌃⌘Z` | 摇一摇（触发开发菜单） |
| `⌘0` / `⌘1` | 自适应窗口 / 1:1 原始比例 |
| `⌘+` / `⌘-` | 放大 / 缩小视图 |

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源 © 2026 [erdfws](https://github.com/erdfws)
