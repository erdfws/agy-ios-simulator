---
name: ios-simulator
description: Interactive iOS Simulator side panel and headless MCP automation for developing, building, mirroring, controlling, and debugging iOS apps on macOS. Use when the user asks to open the iOS Simulator panel, run/test an iOS or Xcode app on a simulator, inspect simulator screenshots, tap/swipe/type in a simulator, open deep links, toggle appearance, or read simulator logs.
---

# iOS Simulator Skill

This plugin provides two tightly coupled channels for iOS app development in Antigravity on macOS:

1. **Interactive Sidecar Panel**: A live mirrored iOS Simulator rendered directly in Antigravity's right auxiliary pane (`[iOS Simulator](sidecar://ios-simulator/ios-simulator/)`), with mouse-to-touch/drag/wheel control, keyboard forwarding, hardware buttons, device switcher, live logs, deep links, and environment tools.
2. **Headless MCP Automation (`ios-simulator_ios-simulator`)**: Fast native `CoreSimulator` / `SimulatorKit` tools so you can autonomously build, install, launch, observe screenshots, tap/swipe/type, toggle appearance, open URLs, and inspect logs — while any action you take is mirrored live in the user's side panel.

## Surfacing the Side Panel

When the user is working on an iOS app or wants to view/interact with a simulator, offer the one-click pill to toggle the side panel:

```markdown
[iOS Simulator](sidecar://ios-simulator/ios-simulator/)
```

## Standard Autonomous Verification Loop

1. **Discover or boot a simulator**:
   - Call `ios_list_simulators` to inspect booted and available iOS devices.
   - If none is booted, call `ios_boot_simulator` with the desired UDID.
2. **Build & run (when developing an Xcode app)**:
   - Call `ios_build_and_run` with `projectPath` (and optional `scheme` and `udid`).
   - Or use `ios_install_app` + `ios_launch_app` if you already have a `.app` path.
3. **Observe**:
   - Call `ios_screenshot` to capture the live `IOSurface` screen (returns the image directly for visual inspection, no Simulator.app window needed).
4. **Interact & verify**:
   - Use `ios_tap` (normalized `0.0..1.0` coordinates, top-left origin, e.g. `x: 0.5, y: 0.8`), `ios_swipe`, `ios_type_text`, `ios_press_button`, `ios_open_url`, or `ios_set_appearance`.
   - Re-capture with `ios_screenshot` after UI transitions to verify visual state.
   - Use `ios_get_logs` (with `predicate` such as `process == "MyApp"`) to inspect runtime errors or crashes.

## Notes

- Native touch/capture runs directly against `CoreSimulator.framework` and `SimulatorKit.framework` via `bin/ios-sim-bridge` without requiring `Simulator.app` to be open or focused.
- If `bin/ios-sim-bridge` needs rebuilding after an Xcode upgrade, run `scripts/build.sh` inside the plugin directory.
