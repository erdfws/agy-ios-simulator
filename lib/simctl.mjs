import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const PLUGIN_ROOT = resolve(__dirname, "..");
export const BRIDGE_BIN = join(PLUGIN_ROOT, "bin", "ios-sim-bridge");
export const BUILD_SCRIPT = join(PLUGIN_ROOT, "scripts", "build.sh");

function execFileAsync(cmd, args, opts = {}) {
  return new Promise((resolvePromise, reject) => {
    execFile(
      cmd,
      args,
      {
        maxBuffer: 32 * 1024 * 1024,
        timeout: opts.timeout ?? 60_000,
        env: { ...process.env, ...(opts.env ?? {}) },
        cwd: opts.cwd,
      },
      (err, stdout, stderr) => {
        if (err) {
          const msg = (stderr || stdout || err.message || "").trim();
          const wrapped = new Error(msg || `${cmd} failed with code ${err.code}`);
          wrapped.code = err.code;
          wrapped.stdout = stdout;
          wrapped.stderr = stderr;
          reject(wrapped);
          return;
        }
        resolvePromise({ stdout, stderr });
      }
    );
  });
}

export async function ensureBridgeBinary() {
  if (existsSync(BRIDGE_BIN)) return BRIDGE_BIN;
  if (!existsSync(BUILD_SCRIPT)) {
    throw new Error(`ios-sim-bridge binary missing and build script not found at ${BUILD_SCRIPT}`);
  }
  await execFileAsync("/bin/bash", [BUILD_SCRIPT], { timeout: 120_000 });
  if (!existsSync(BRIDGE_BIN)) {
    throw new Error(`Build script completed but ${BRIDGE_BIN} was not created`);
  }
  return BRIDGE_BIN;
}

export async function runBridge(args, opts = {}) {
  const bin = await ensureBridgeBinary();
  return execFileAsync(bin, args, opts);
}

export async function runSimctl(args, opts = {}) {
  return execFileAsync("/usr/bin/xcrun", ["simctl", ...args], opts);
}

function parseRuntimeLabel(runtimeId) {
  // e.g. com.apple.CoreSimulator.SimRuntime.iOS-27-2 -> iOS 27.2
  const m = runtimeId.match(/SimRuntime\.([A-Za-z]+)-(.+)$/);
  if (!m) return { platform: "Unknown", version: "", label: runtimeId, sortKey: 0 };
  const platform = m[1];
  const version = m[2].replace(/-/g, ".");
  const parts = version.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const sortKey = (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
  return { platform, version, label: `${platform} ${version}`, sortKey };
}

function inferFormFactor(name = "", deviceTypeId = "") {
  const s = `${name} ${deviceTypeId}`.toLowerCase();
  if (s.includes("ipad")) return "ipad";
  if (s.includes("watch")) return "watch";
  if (s.includes("tv")) return "tv";
  if (s.includes("vision") || s.includes("xr")) return "vision";
  return "iphone";
}

export async function listSimulators({ includeUnavailable = false, platformFilter = "iOS" } = {}) {
  const { stdout } = await runSimctl(["list", "devices", "-j"]);
  const parsed = JSON.parse(stdout);
  const byRuntime = parsed.devices || {};
  const devices = [];

  for (const [runtimeId, list] of Object.entries(byRuntime)) {
    const rt = parseRuntimeLabel(runtimeId);
    if (platformFilter && rt.platform.toLowerCase() !== platformFilter.toLowerCase()) {
      continue;
    }
    for (const d of list || []) {
      if (!includeUnavailable && d.isAvailable === false) continue;
      devices.push({
        udid: d.udid,
        name: d.name,
        state: d.state, // Booted | Shutdown | Booting | Shutting Down
        isAvailable: d.isAvailable !== false,
        runtimeId,
        runtime: rt.label,
        platform: rt.platform,
        osVersion: rt.version,
        runtimeSort: rt.sortKey,
        deviceTypeIdentifier: d.deviceTypeIdentifier || "",
        formFactor: inferFormFactor(d.name, d.deviceTypeIdentifier),
        dataPath: d.dataPath || "",
        logPath: d.logPath || "",
      });
    }
  }

  devices.sort((a, b) => {
    const aBoot = a.state === "Booted" ? 0 : 1;
    const bBoot = b.state === "Booted" ? 0 : 1;
    if (aBoot !== bBoot) return aBoot - bBoot;
    if (b.runtimeSort !== a.runtimeSort) return b.runtimeSort - a.runtimeSort;
    if (a.formFactor !== b.formFactor) {
      return a.formFactor === "iphone" ? -1 : b.formFactor === "iphone" ? 1 : a.formFactor.localeCompare(b.formFactor);
    }
    return a.name.localeCompare(b.name);
  });

  return devices;
}

export async function resolveTargetUdid(udid) {
  if (udid && udid.toLowerCase() !== "booted") return udid;
  const list = await listSimulators();
  const booted = list.find((d) => d.state === "Booted");
  if (!booted) {
    throw new Error("No booted iOS Simulator found. Boot a simulator first.");
  }
  return booted.udid;
}

export async function bootSimulator(udid) {
  try {
    await runSimctl(["boot", udid], { timeout: 60_000 });
  } catch (err) {
    // Ignore "Unable to boot device in current state: Booted"
    if (!String(err.message).includes("current state: Booted")) {
      throw err;
    }
  }
  // Wait for bootstatus so IOSurface framebuffer is ready
  try {
    await runSimctl(["bootstatus", udid, "-b"], { timeout: 90_000 });
  } catch {
    // If already booted or bootstatus returns early, wait briefly
    await new Promise((r) => setTimeout(r, 800));
  }
  return { ok: true, udid };
}

export async function shutdownSimulator(udid) {
  try {
    await runSimctl(["shutdown", udid], { timeout: 30_000 });
  } catch (err) {
    if (!String(err.message).includes("current state: Shutdown")) {
      throw err;
    }
  }
  return { ok: true, udid };
}

export async function eraseSimulator(udid) {
  await shutdownSimulator(udid);
  await runSimctl(["erase", udid], { timeout: 60_000 });
  return { ok: true, udid };
}

export async function listDeviceTypesAndRuntimes() {
  const [{ stdout: dtOut }, { stdout: rtOut }] = await Promise.all([
    runSimctl(["list", "devicetypes", "-j"]),
    runSimctl(["list", "runtimes", "-j"]),
  ]);
  const deviceTypes = (JSON.parse(dtOut).devicetypes || [])
    .filter((d) => (d.productFamily || "").toLowerCase().includes("iphone") || (d.productFamily || "").toLowerCase().includes("ipad"))
    .map((d) => ({
      identifier: d.identifier,
      name: d.name,
      productFamily: d.productFamily || "iPhone",
    }));
  const runtimes = (JSON.parse(rtOut).runtimes || [])
    .filter((r) => r.isAvailable !== false && (r.platform === "iOS" || (r.name || "").startsWith("iOS")))
    .map((r) => ({
      identifier: r.identifier,
      name: r.name,
      version: r.version || "",
    }));
  return { deviceTypes, runtimes };
}

export async function createSimulator({ name, deviceTypeId, runtimeId }) {
  if (!name || !deviceTypeId || !runtimeId) {
    throw new Error("Missing name, deviceTypeId, or runtimeId");
  }
  const { stdout } = await runSimctl(["create", name, deviceTypeId, runtimeId], { timeout: 60_000 });
  return { ok: true, udid: stdout.trim(), name };
}

export async function getAppearance(udid) {
  const target = await resolveTargetUdid(udid);
  const { stdout } = await runSimctl(["ui", target, "appearance"]);
  return { udid: target, appearance: stdout.trim() };
}

export async function setAppearance(udid, mode) {
  const target = await resolveTargetUdid(udid);
  const normalized = mode === "dark" ? "dark" : "light";
  await runSimctl(["ui", target, "appearance", normalized]);
  return { ok: true, udid: target, appearance: normalized };
}

export async function openUrl(udid, url) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["openurl", target, url]);
  return { ok: true, udid: target, url };
}

export async function triggerShake(udid) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["notify_post", target, "com.apple.UIKit.SimulatorShake"]);
  return { ok: true, udid: target };
}

export async function setLocation(udid, lat, lon) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["location", target, "set", `${lat},${lon}`]);
  return { ok: true, udid: target, lat, lon };
}

export async function clearLocation(udid) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["location", target, "clear"]);
  return { ok: true, udid: target };
}

export async function copyPasteboard(udid, text) {
  const target = await resolveTargetUdid(udid);
  return new Promise((resolvePromise, reject) => {
    const proc = spawn("/usr/bin/xcrun", ["simctl", "pbcopy", target]);
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolvePromise({ ok: true, udid: target });
      else reject(new Error(stderr.trim() || `pbcopy exited with ${code}`));
    });
    proc.stdin.end(String(text ?? ""), "utf8");
  });
}

export async function readPasteboard(udid) {
  const target = await resolveTargetUdid(udid);
  const { stdout } = await runSimctl(["pbpaste", target]);
  return { udid: target, text: stdout };
}

export async function listApps(udid, { includeSystem = false } = {}) {
  const target = await resolveTargetUdid(udid);
  const { stdout } = await runSimctl(["listapps", target]);
  // Convert OpenStep plist stdout -> JSON via plutil
  const jsonStr = await new Promise((resolvePromise, reject) => {
    const proc = spawn("/usr/bin/plutil", ["-convert", "json", "-o", "-", "-"]);
    let out = "";
    let err = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (err += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolvePromise(out);
      else reject(new Error(err.trim() || `plutil exited with ${code}`));
    });
    proc.stdin.end(stdout, "utf8");
  });

  const map = JSON.parse(jsonStr || "{}");
  const apps = [];
  for (const [bundleId, info] of Object.entries(map)) {
    const appType = info.ApplicationType || "System";
    if (!includeSystem && appType !== "User") continue;
    apps.push({
      bundleId,
      name: info.CFBundleDisplayName || info.CFBundleName || bundleId,
      version: info.CFBundleVersion || "",
      type: appType,
      path: info.Path || "",
    });
  }
  apps.sort((a, b) => a.name.localeCompare(b.name));
  return { udid: target, apps };
}

export async function installApp(udid, appPath) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["install", target, appPath], { timeout: 120_000 });
  return { ok: true, udid: target, appPath };
}

export async function launchApp(udid, bundleId, args = []) {
  const target = await resolveTargetUdid(udid);
  const { stdout } = await runSimctl(["launch", target, bundleId, ...args]);
  return { ok: true, udid: target, bundleId, output: stdout.trim() };
}

export async function terminateApp(udid, bundleId) {
  const target = await resolveTargetUdid(udid);
  try {
    await runSimctl(["terminate", target, bundleId]);
  } catch {
    // Ignore if app wasn't running
  }
  return { ok: true, udid: target, bundleId };
}

export async function uninstallApp(udid, bundleId) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["uninstall", target, bundleId]);
  return { ok: true, udid: target, bundleId };
}

export async function getRecentLogs(udid, { last = "2m", predicate = "", limit = 120 } = {}) {
  const target = await resolveTargetUdid(udid);
  const args = ["spawn", target, "log", "show", "--last", last, "--style", "compact"];
  if (predicate) {
    args.push("--predicate", predicate);
  }
  const { stdout } = await runSimctl(args, { timeout: 30_000 });
  const lines = stdout.split("\n").filter(Boolean);
  return {
    udid: target,
    total: lines.length,
    lines: lines.slice(-Math.max(10, Math.min(1000, limit))),
  };
}

export async function overrideStatusBar(udid, { time = "9:41", batteryLevel = 100, batteryState = "charged", wifiBars = 3, cellularBars = 4 } = {}) {
  const target = await resolveTargetUdid(udid);
  await runSimctl([
    "status_bar",
    target,
    "override",
    "--time",
    String(time),
    "--batteryLevel",
    String(batteryLevel),
    "--batteryState",
    String(batteryState),
    "--wifiBars",
    String(wifiBars),
    "--cellularBars",
    String(cellularBars),
  ]);
  return { ok: true, udid: target };
}

export async function clearStatusBar(udid) {
  const target = await resolveTargetUdid(udid);
  await runSimctl(["status_bar", target, "clear"]);
  return { ok: true, udid: target };
}

export async function listXcodeSchemes(projectPath) {
  const absPath = resolve(projectPath);
  const isWorkspace = absPath.endsWith(".xcworkspace");
  const flag = isWorkspace ? "-workspace" : "-project";
  const { stdout } = await execFileAsync("/usr/bin/xcodebuild", ["-list", "-json", flag, absPath], {
    timeout: 30_000,
  });
  const data = JSON.parse(stdout);
  const container = data.workspace || data.project || {};
  return {
    path: absPath,
    name: container.name || "",
    schemes: container.schemes || [],
    targets: container.targets || [],
    configurations: container.configurations || [],
  };
}

export async function buildAndRunXcode({ projectPath, scheme, udid, configuration = "Debug", derivedDataPath }) {
  const target = await resolveTargetUdid(udid);
  let resolvedPath = resolve(projectPath);

  // If caller passed a directory, auto-discover .xcworkspace or .xcodeproj
  if (statSync(resolvedPath).isDirectory() && !resolvedPath.endsWith(".xcodeproj") && !resolvedPath.endsWith(".xcworkspace")) {
    const entries = readdirSync(resolvedPath);
    const ws = entries.find((e) => e.endsWith(".xcworkspace"));
    const proj = entries.find((e) => e.endsWith(".xcodeproj"));
    if (ws) resolvedPath = join(resolvedPath, ws);
    else if (proj) resolvedPath = join(resolvedPath, proj);
    else throw new Error(`No .xcworkspace or .xcodeproj found in ${resolvedPath}`);
  }

  let selectedScheme = scheme;
  if (!selectedScheme) {
    const meta = await listXcodeSchemes(resolvedPath);
    if (!meta.schemes.length) throw new Error(`No Xcode schemes found in ${resolvedPath}`);
    selectedScheme = meta.schemes[0];
  }

  const isWorkspace = resolvedPath.endsWith(".xcworkspace");
  const buildArgs = [
    isWorkspace ? "-workspace" : "-project",
    resolvedPath,
    "-scheme",
    selectedScheme,
    "-configuration",
    configuration,
    "-sdk",
    "iphonesimulator",
    "-destination",
    `id=${target}`,
  ];
  if (derivedDataPath) {
    buildArgs.push("-derivedDataPath", derivedDataPath);
  }
  buildArgs.push("build");

  const { stdout: buildStdout } = await execFileAsync("/usr/bin/xcodebuild", buildArgs, {
    timeout: 300_000,
  });

  // Resolve BUILT_PRODUCTS_DIR & FULL_PRODUCT_NAME via -showBuildSettings
  const settingsArgs = buildArgs.slice(0, -1).concat(["-showBuildSettings"]);
  const { stdout: settingsOut } = await execFileAsync("/usr/bin/xcodebuild", settingsArgs, {
    timeout: 30_000,
  });
  const getSetting = (key) => {
    const re = new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`, "m");
    const m = settingsOut.match(re);
    return m ? m[1].trim() : "";
  };

  const productsDir = getSetting("BUILT_PRODUCTS_DIR");
  const productName = getSetting("FULL_PRODUCT_NAME") || `${getSetting("PRODUCT_NAME")}.app`;
  const appPath = join(productsDir, productName);
  if (!existsSync(appPath)) {
    throw new Error(`Build succeeded but .app bundle not found at ${appPath}`);
  }

  const infoPlist = join(appPath, "Info.plist");
  const { stdout: bundleIdOut } = await execFileAsync(
    "/usr/libexec/PlistBuddy",
    ["-c", "Print :CFBundleIdentifier", infoPlist],
    { timeout: 10_000 }
  );
  const bundleId = bundleIdOut.trim();

  await installApp(target, appPath);
  await terminateApp(target, bundleId);
  const launch = await launchApp(target, bundleId);

  return {
    ok: true,
    udid: target,
    scheme: selectedScheme,
    bundleId,
    appPath,
    launchOutput: launch.output,
    buildSummary: buildStdout.split("\n").slice(-15).join("\n"),
  };
}
