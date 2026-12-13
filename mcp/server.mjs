#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import {
  bootSimulator,
  buildAndRunXcode,
  clearLocation,
  clearStatusBar,
  copyPasteboard,
  eraseSimulator,
  getAppearance,
  getRecentLogs,
  installApp,
  launchApp,
  listApps,
  listSimulators,
  openUrl,
  overrideStatusBar,
  readPasteboard,
  resolveTargetUdid,
  runBridge,
  setAppearance,
  setLocation,
  shutdownSimulator,
  terminateApp,
  triggerShake,
  uninstallApp,
} from "../lib/simctl.mjs";

const SERVER_INFO = {
  name: "ios-simulator",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "ios_list_simulators",
    description: "List available iOS Simulator devices (booted devices first), including UDID, name, state, and iOS runtime version.",
    inputSchema: {
      type: "object",
      properties: {
        includeUnavailable: { type: "boolean", description: "Include unavailable runtimes/devices (default false)." },
      },
    },
  },
  {
    name: "ios_boot_simulator",
    description: "Boot an iOS Simulator by UDID (headless, no Simulator.app window required) and wait until it is ready.",
    inputSchema: {
      type: "object",
      required: ["udid"],
      properties: {
        udid: { type: "string", description: "Simulator UDID from ios_list_simulators." },
      },
    },
  },
  {
    name: "ios_shutdown_simulator",
    description: "Shutdown a running iOS Simulator by UDID.",
    inputSchema: {
      type: "object",
      required: ["udid"],
      properties: {
        udid: { type: "string", description: "Simulator UDID." },
      },
    },
  },
  {
    name: "ios_screenshot",
    description: "Capture a fast native IOSurface screenshot of an iOS Simulator and return both the image directly for visual inspection and its metadata.",
    inputSchema: {
      type: "object",
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted' (default 'booted')." },
        maxWidth: { type: "integer", description: "Max output width in pixels (default 600 for fast vision inspection; 0 for native resolution)." },
        format: { type: "string", enum: ["jpeg", "png"], description: "Image format (default 'jpeg')." },
        outputPath: { type: "string", description: "Optional absolute file path to also save the screenshot." },
      },
    },
  },
  {
    name: "ios_tap",
    description: "Inject a native HID touch tap on the iOS Simulator screen. Coordinates can be normalized (0.0..1.0, top-left origin) or pixel values.",
    inputSchema: {
      type: "object",
      required: ["x", "y"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        x: { type: "number", description: "X coordinate (0..1 if normalized, or pixels)." },
        y: { type: "number", description: "Y coordinate (0..1 if normalized, or pixels)." },
        normalized: { type: "boolean", description: "Force normalized 0..1 interpretation (auto-detected when both x,y <= 1)." },
        durationMs: { type: "integer", description: "Touch hold duration in milliseconds (default 55; use 600+ for long press)." },
      },
    },
  },
  {
    name: "ios_swipe",
    description: "Inject a smooth native HID swipe or scroll gesture from (x1, y1) to (x2, y2). Coordinates can be normalized (0..1) or pixels.",
    inputSchema: {
      type: "object",
      required: ["x1", "y1", "x2", "y2"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        x1: { type: "number" },
        y1: { type: "number" },
        x2: { type: "number" },
        y2: { type: "number" },
        durationMs: { type: "integer", description: "Swipe duration in ms (default 280)." },
        steps: { type: "integer", description: "Interpolation steps (default 18)." },
      },
    },
  },
  {
    name: "ios_type_text",
    description: "Type text into the currently focused iOS Simulator input field (uses native HID keystrokes for ASCII and pasteboard+Cmd+V for Unicode/CJK).",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        text: { type: "string", description: "Text to type." },
      },
    },
  },
  {
    name: "ios_press_button",
    description: "Press a hardware button or trigger shake on the iOS Simulator.",
    inputSchema: {
      type: "object",
      required: ["button"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        button: {
          type: "string",
          enum: ["home", "lock", "volume_up", "volume_down", "siri", "shake"],
          description: "Hardware button or gesture name.",
        },
      },
    },
  },
  {
    name: "ios_open_url",
    description: "Open a URL, Universal Link, or custom Deep Link inside the iOS Simulator.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        url: { type: "string", description: "URL to open (e.g. https://... or myapp://...)." },
      },
    },
  },
  {
    name: "ios_set_appearance",
    description: "Switch the iOS Simulator UI appearance between dark and light mode.",
    inputSchema: {
      type: "object",
      required: ["mode"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        mode: { type: "string", enum: ["dark", "light"] },
      },
    },
  },
  {
    name: "ios_list_apps",
    description: "List installed apps on the iOS Simulator.",
    inputSchema: {
      type: "object",
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        includeSystem: { type: "boolean", description: "Include Apple system apps (default false)." },
      },
    },
  },
  {
    name: "ios_install_app",
    description: "Install a compiled .app bundle onto the iOS Simulator.",
    inputSchema: {
      type: "object",
      required: ["appPath"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        appPath: { type: "string", description: "Absolute path to the .app bundle." },
      },
    },
  },
  {
    name: "ios_launch_app",
    description: "Launch an installed app by its bundle identifier.",
    inputSchema: {
      type: "object",
      required: ["bundleId"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        bundleId: { type: "string", description: "App CFBundleIdentifier (e.g. com.apple.Preferences)." },
        args: { type: "array", items: { type: "string" }, description: "Optional launch arguments." },
      },
    },
  },
  {
    name: "ios_terminate_app",
    description: "Terminate a running app by its bundle identifier.",
    inputSchema: {
      type: "object",
      required: ["bundleId"],
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        bundleId: { type: "string" },
      },
    },
  },
  {
    name: "ios_build_and_run",
    description: "Build an Xcode project or workspace for iphonesimulator, install the built .app onto the target simulator, and launch it.",
    inputSchema: {
      type: "object",
      required: ["projectPath"],
      properties: {
        projectPath: { type: "string", description: "Directory containing .xcodeproj/.xcworkspace, or direct path to it." },
        scheme: { type: "string", description: "Xcode scheme name (auto-selects first scheme if omitted)." },
        udid: { type: "string", description: "Target simulator UDID or 'booted'." },
        configuration: { type: "string", description: "Build configuration (default 'Debug')." },
      },
    },
  },
  {
    name: "ios_get_logs",
    description: "Fetch recent system/app logs from the iOS Simulator using unified logging (`log show`).",
    inputSchema: {
      type: "object",
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        last: { type: "string", description: "Time window such as '30s', '2m', '5m' (default '2m')." },
        predicate: { type: "string", description: "Optional NSPredicate filter, e.g. 'process == \"MyApp\"'." },
        limit: { type: "integer", description: "Max log lines returned (default 120)." },
      },
    },
  },
  {
    name: "ios_set_location",
    description: "Simulate GPS location on the iOS Simulator or clear simulated location.",
    inputSchema: {
      type: "object",
      properties: {
        udid: { type: "string", description: "Simulator UDID or 'booted'." },
        lat: { type: "number", description: "Latitude." },
        lon: { type: "number", description: "Longitude." },
        clear: { type: "boolean", description: "Clear simulated location if true." },
      },
    },
  },
];

async function handleToolCall(name, args = {}) {
  switch (name) {
    case "ios_list_simulators": {
      const devices = await listSimulators({ includeUnavailable: Boolean(args.includeUnavailable) });
      return { content: [{ type: "text", text: JSON.stringify({ devices }, null, 2) }] };
    }

    case "ios_boot_simulator": {
      const res = await bootSimulator(args.udid);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_shutdown_simulator": {
      const res = await shutdownSimulator(args.udid);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_screenshot": {
      const udid = await resolveTargetUdid(args.udid || "booted");
      const format = args.format === "png" ? "png" : "jpeg";
      const maxWidth = args.maxWidth !== undefined ? Number(args.maxWidth) : 600;
      const outPath = args.outputPath || `/tmp/agy-ios-mcp-${Date.now()}.${format === "png" ? "png" : "jpg"}`;
      const { stdout } = await runBridge([
        "screenshot",
        "--udid",
        udid,
        "--format",
        format,
        "--max-width",
        String(maxWidth),
        "--output",
        outPath,
      ]);
      const meta = JSON.parse(stdout.trim());
      const base64 = readFileSync(outPath).toString("base64");
      return {
        content: [
          {
            type: "image",
            data: base64,
            mimeType: format === "png" ? "image/png" : "image/jpeg",
          },
          {
            type: "text",
            text: JSON.stringify({ udid, ...meta }, null, 2),
          },
        ],
      };
    }

    case "ios_tap": {
      const udid = await resolveTargetUdid(args.udid || "booted");
      const cliArgs = ["tap", "--udid", udid, "--x", String(args.x), "--y", String(args.y)];
      if (args.normalized) cliArgs.push("--normalized");
      if (args.durationMs) cliArgs.push("--duration-ms", String(args.durationMs));
      await runBridge(cliArgs);
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, udid, x: args.x, y: args.y }) }] };
    }

    case "ios_swipe": {
      const udid = await resolveTargetUdid(args.udid || "booted");
      const cliArgs = [
        "swipe",
        "--udid",
        udid,
        "--x1",
        String(args.x1),
        "--y1",
        String(args.y1),
        "--x2",
        String(args.x2),
        "--y2",
        String(args.y2),
        "--duration-ms",
        String(args.durationMs ?? 280),
        "--steps",
        String(args.steps ?? 18),
      ];
      await runBridge(cliArgs);
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, udid }) }] };
    }

    case "ios_type_text": {
      const udid = await resolveTargetUdid(args.udid || "booted");
      await runBridge(["text", "--udid", udid, "--text", String(args.text ?? "")]);
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, udid, length: String(args.text ?? "").length }) }] };
    }

    case "ios_press_button": {
      const udid = await resolveTargetUdid(args.udid || "booted");
      if (args.button === "shake") {
        await triggerShake(udid);
      } else {
        await runBridge(["button", "--udid", udid, "--name", String(args.button)]);
      }
      return { content: [{ type: "text", text: JSON.stringify({ ok: true, udid, button: args.button }) }] };
    }

    case "ios_open_url": {
      const res = await openUrl(args.udid || "booted", args.url);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_set_appearance": {
      const res = await setAppearance(args.udid || "booted", args.mode);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_list_apps": {
      const res = await listApps(args.udid || "booted", { includeSystem: Boolean(args.includeSystem) });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_install_app": {
      const res = await installApp(args.udid || "booted", args.appPath);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_launch_app": {
      const res = await launchApp(args.udid || "booted", args.bundleId, args.args || []);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_terminate_app": {
      const res = await terminateApp(args.udid || "booted", args.bundleId);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_build_and_run": {
      const res = await buildAndRunXcode(args);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_get_logs": {
      const res = await getRecentLogs(args.udid || "booted", {
        last: args.last || "2m",
        predicate: args.predicate || "",
        limit: args.limit ?? 120,
      });
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    case "ios_set_location": {
      if (args.clear) {
        const res = await clearLocation(args.udid || "booted");
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      const res = await setLocation(args.udid || "booted", args.lat, args.lon);
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// MARK: - Stdio JSON-RPC 2.0 Loop

function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message) {
  sendMessage({ jsonrpc: "2.0", id, error: { code, message } });
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params } = req;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    switch (method) {
      case "initialize": {
        sendResult(id, {
          protocolVersion: params?.protocolVersion || "2024-11-05",
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
        });
        break;
      }

      case "ping": {
        sendResult(id, {});
        break;
      }

      case "tools/list": {
        sendResult(id, { tools: TOOLS });
        break;
      }

      case "tools/call": {
        try {
          const result = await handleToolCall(params?.name, params?.arguments || {});
          sendResult(id, result);
        } catch (err) {
          sendResult(id, {
            isError: true,
            content: [{ type: "text", text: err?.message || String(err) }],
          });
        }
        break;
      }

      default: {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    }
  } catch (err) {
    sendError(id, -32603, err?.message || String(err));
  }
});
