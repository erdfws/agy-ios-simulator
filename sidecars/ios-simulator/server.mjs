import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bootSimulator,
  buildAndRunXcode,
  clearLocation,
  clearStatusBar,
  copyPasteboard,
  createSimulator,
  ensureBridgeBinary,
  eraseSimulator,
  getAppearance,
  getRecentLogs,
  installApp,
  launchApp,
  listApps,
  listDeviceTypesAndRuntimes,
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
} from "../../lib/simctl.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "public");
const PORT = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.IOS_SIM_PORT || 0);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Sidecar-Token",
  "Cache-Control": "no-store",
};

// MARK: - Minimal Zero-Dependency RFC 6455 WebSocket Implementation

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

class WsClient {
  constructor(socket) {
    this.socket = socket;
    this.closed = false;
    this.buf = Buffer.alloc(0);
    this.listeners = { message: [], close: [] };

    socket.on("data", (chunk) => this._onData(chunk));
    socket.on("close", () => this._emitClose());
    socket.on("error", () => this._emitClose());
  }

  on(event, fn) {
    this.listeners[event]?.push(fn);
  }

  _emitClose() {
    if (this.closed) return;
    this.closed = true;
    for (const fn of this.listeners.close) {
      try { fn(); } catch {}
    }
  }

  _onData(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buf.length < 4) return;
        payloadLen = this.buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buf.length < 10) return;
        payloadLen = Number(this.buf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buf.length < offset + maskLen + payloadLen) return;

      let payload = this.buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const mask = this.buf.subarray(offset, offset + 4);
        const decoded = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          decoded[i] = payload[i] ^ mask[i & 3];
        }
        payload = decoded;
      }

      this.buf = this.buf.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        this.close();
        return;
      } else if (opcode === 0x9) {
        this._sendRaw(0x0a, payload);
      } else if (opcode === 0x1 || opcode === 0x2) {
        for (const fn of this.listeners.message) {
          try {
            fn(opcode === 0x1 ? payload.toString("utf8") : payload, opcode === 0x2);
          } catch {}
        }
      }
    }
  }

  _sendRaw(opcode, data) {
    if (this.closed || this.socket.destroyed) return;
    const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(header);
      if (len > 0) this.socket.write(payload);
    } catch {
      this._emitClose();
    }
  }

  sendText(objOrStr) {
    const str = typeof objOrStr === "string" ? objOrStr : JSON.stringify(objOrStr);
    this._sendRaw(0x1, Buffer.from(str, "utf8"));
  }

  sendBinary(buf) {
    this._sendRaw(0x2, buf);
  }

  close() {
    if (this.closed) return;
    try {
      this._sendRaw(0x8, Buffer.alloc(0));
      this.socket.end();
    } catch {}
    this._emitClose();
  }
}

function acceptWebSocket(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return null;
  }
  const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      "\r\n"
  );
  socket.setNoDelay(true);
  return new WsClient(socket);
}

// MARK: - Persistent Mirror Session Manager

const mirrorSessions = new Map();
const activeLogProcs = new Set();

class MirrorSession {
  constructor(udid, { fps = 30, quality = 0.72, maxWidth = 640 } = {}) {
    this.udid = udid;
    this.fps = fps;
    this.quality = quality;
    this.maxWidth = maxWidth;
    this.clients = new Set();
    this.proc = null;
    this.buf = Buffer.alloc(0);
    this.lastFrame = null;
    this.stopTimer = null;
    this.ready = false;
  }

  async start() {
    if (this.proc) return;
    const bin = await ensureBridgeBinary();
    const args = [
      "stream",
      "--udid",
      this.udid,
      "--fps",
      String(this.fps),
      "--quality",
      String(this.quality),
      "--max-width",
      String(this.maxWidth),
    ];
    const proc = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"] });
    this.proc = proc;

    proc.stdout.on("data", (chunk) => this._onStdout(chunk));
    proc.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8").trim();
      if (text.startsWith("READY")) {
        this.ready = true;
        this.broadcastText({ type: "ready", udid: this.udid, info: text });
      } else if (text.includes("ERROR")) {
        console.error(`[bridge:${this.udid.slice(0, 8)}] ${text}`);
        this.broadcastText({ type: "error", message: text });
      }
    });

    proc.on("close", (code) => {
      this.proc = null;
      this.ready = false;
      this.broadcastText({ type: "stopped", udid: this.udid, code });
      if (this.clients.size === 0) {
        mirrorSessions.delete(this.udid);
      }
    });
  }

  _onStdout(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    while (this.buf.length >= 16) {
      if (
        this.buf[0] !== 0x53 ||
        this.buf[1] !== 0x49 ||
        this.buf[2] !== 0x4d ||
        this.buf[3] !== 0x46
      ) {
        const idx = this.buf.indexOf("SIMF");
        if (idx === -1) {
          this.buf = Buffer.alloc(0);
          return;
        }
        this.buf = this.buf.subarray(idx);
        if (this.buf.length < 16) return;
      }

      const width = this.buf.readUInt32BE(4);
      const height = this.buf.readUInt32BE(8);
      const len = this.buf.readUInt32BE(12);
      if (this.buf.length < 16 + len) return;

      const frame = Buffer.allocUnsafe(8 + len);
      frame.writeUInt32BE(width, 0);
      frame.writeUInt32BE(height, 4);
      this.buf.copy(frame, 8, 16, 16 + len);
      this.buf = this.buf.subarray(16 + len);

      this.lastFrame = frame;
      for (const client of this.clients) {
        if (!client.closed) client.sendBinary(frame);
      }
    }
  }

  addClient(client) {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    this.clients.add(client);
    client.sendText({ type: "connected", udid: this.udid, ready: this.ready });
    if (this.lastFrame) {
      client.sendBinary(this.lastFrame);
    } else {
      this.sendCommand({ cmd: "refresh" });
    }

    client.on("message", (msg) => {
      if (typeof msg !== "string") return;
      try {
        this.sendCommand(JSON.parse(msg));
      } catch {}
    });

    client.on("close", () => {
      this.clients.delete(client);
      if (this.clients.size === 0) {
        this.stopTimer = setTimeout(() => {
          if (this.clients.size === 0) this.destroy();
        }, 3000);
      }
    });
  }

  sendCommand(cmdObj) {
    if (!this.proc || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(JSON.stringify(cmdObj) + "\n");
    } catch {}
  }

  broadcastText(obj) {
    const str = JSON.stringify(obj);
    for (const c of this.clients) {
      if (!c.closed) c.sendText(str);
    }
  }

  destroy() {
    if (this.stopTimer) clearTimeout(this.stopTimer);
    if (this.proc) {
      try { this.proc.stdin.write('{"cmd":"quit"}\n'); } catch {}
      try { this.proc.kill("SIGTERM"); } catch {}
      this.proc = null;
    }
    mirrorSessions.delete(this.udid);
  }
}

async function getOrCreateMirrorSession(udid, opts) {
  let session = mirrorSessions.get(udid);
  if (!session) {
    session = new MirrorSession(udid, opts);
    mirrorSessions.set(udid, session);
  }
  await session.start();
  return session;
}

// MARK: - Helpers

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    ...CORS_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolvePromise, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.length > 2 * 1024 * 1024) reject(new Error("Request body too large"));
    });
    req.on("end", () => {
      if (!raw.trim()) return resolvePromise({});
      try {
        resolvePromise(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * Serves index.html with styles.css, app.js, and loopback port baked inline.
 * Eliminates subresource 401s and module CORS issues under Antigravity's gateway / SafeContentFrame.
 */
function buildBundledIndexHtml(actualPort) {
  let html = readFileSync(join(PUBLIC_DIR, "index.html"), "utf8");
  const css = readFileSync(join(PUBLIC_DIR, "styles.css"), "utf8");
  const js = readFileSync(join(PUBLIC_DIR, "app.js"), "utf8");

  html = html.replace(
    /<link\s+rel="stylesheet"\s+href="styles\.css"\s*\/?>/i,
    `<style>\n${css}\n</style>`
  );
  html = html.replace(
    /<script(?:\s+type="module")?\s+src="app\.js"><\/script>/i,
    `<script>window.__IOS_SIM_DIRECT_PORT__ = ${Number(actualPort) || 0};</script>\n<script>\n${js}\n</script>`
  );
  return html;
}

// MARK: - HTTP Server

const server = createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = urlObj.pathname;

    if (pathname !== "/api/frame") {
      console.error(`[http] ${req.method} ${pathname}`);
    }

    if (pathname.startsWith("/api/")) {
      if (req.method === "GET" && pathname === "/api/status") {
        return sendJson(res, 200, {
          status: "ok",
          port: server.address()?.port ?? PORT,
          activeMirrors: Array.from(mirrorSessions.keys()),
          serverTime: Date.now(),
        });
      }

      if (req.method === "GET" && pathname === "/api/devices") {
        const devices = await listSimulators();
        return sendJson(res, 200, { devices });
      }

      if (req.method === "GET" && pathname === "/api/create-options") {
        return sendJson(res, 200, await listDeviceTypesAndRuntimes());
      }

      if (req.method === "POST" && pathname === "/api/create") {
        return sendJson(res, 200, await createSimulator(await readJsonBody(req)));
      }

      if (req.method === "GET" && pathname === "/api/frame") {
        const udid = await resolveTargetUdid(urlObj.searchParams.get("udid") || "booted");
        const maxWidth = Number(urlObj.searchParams.get("maxWidth") || 640);
        const quality = Number(urlObj.searchParams.get("quality") || 0.72);
        const session = mirrorSessions.get(udid);
        if (session && session.lastFrame && session.lastFrame.length > 8) {
          const w = session.lastFrame.readUInt32BE(0);
          const h = session.lastFrame.readUInt32BE(4);
          res.writeHead(200, {
            ...CORS_HEADERS,
            "Content-Type": "image/jpeg",
            "X-Frame-Width": String(w),
            "X-Frame-Height": String(h),
          });
          res.end(session.lastFrame.subarray(8));
          return;
        }
        const tmpPath = `/tmp/agy-ios-frame-${process.pid}-${Date.now()}.jpg`;
        const { stdout } = await runBridge([
          "screenshot",
          "--udid",
          udid,
          "--format",
          "jpeg",
          "--quality",
          String(quality),
          "--max-width",
          String(maxWidth),
          "--output",
          tmpPath,
        ]);
        const meta = JSON.parse(stdout.trim());
        const jpg = readFileSync(tmpPath);
        try { unlinkSync(tmpPath); } catch {}
        res.writeHead(200, {
          ...CORS_HEADERS,
          "Content-Type": "image/jpeg",
          "X-Frame-Width": String(meta.width || 600),
          "X-Frame-Height": String(meta.height || 1304),
        });
        res.end(jpg);
        return;
      }

      if (req.method === "POST" && pathname === "/api/boot") {
        const { udid } = await readJsonBody(req);
        if (!udid) return sendJson(res, 400, { error: "Missing udid" });
        return sendJson(res, 200, await bootSimulator(udid));
      }

      if (req.method === "POST" && pathname === "/api/shutdown") {
        const { udid } = await readJsonBody(req);
        if (!udid) return sendJson(res, 400, { error: "Missing udid" });
        mirrorSessions.get(udid)?.destroy();
        return sendJson(res, 200, await shutdownSimulator(udid));
      }

      if (req.method === "POST" && pathname === "/api/erase") {
        const { udid } = await readJsonBody(req);
        if (!udid) return sendJson(res, 400, { error: "Missing udid" });
        mirrorSessions.get(udid)?.destroy();
        return sendJson(res, 200, await eraseSimulator(udid));
      }

      if (req.method === "GET" && pathname === "/api/appearance") {
        return sendJson(res, 200, await getAppearance(urlObj.searchParams.get("udid") || "booted"));
      }

      if (req.method === "POST" && pathname === "/api/appearance") {
        const { udid, mode } = await readJsonBody(req);
        return sendJson(res, 200, await setAppearance(udid || "booted", mode));
      }

      if (req.method === "POST" && pathname === "/api/open-url") {
        const { udid, url } = await readJsonBody(req);
        if (!url) return sendJson(res, 400, { error: "Missing url" });
        return sendJson(res, 200, await openUrl(udid || "booted", url));
      }

      if (req.method === "POST" && pathname === "/api/shake") {
        const { udid } = await readJsonBody(req);
        return sendJson(res, 200, await triggerShake(udid || "booted"));
      }

      if (req.method === "POST" && pathname === "/api/location") {
        const { udid, lat, lon, clear } = await readJsonBody(req);
        if (clear) return sendJson(res, 200, await clearLocation(udid || "booted"));
        return sendJson(res, 200, await setLocation(udid || "booted", lat, lon));
      }

      if (req.method === "GET" && pathname === "/api/pasteboard") {
        return sendJson(res, 200, await readPasteboard(urlObj.searchParams.get("udid") || "booted"));
      }

      if (req.method === "POST" && pathname === "/api/pasteboard") {
        const { udid, text } = await readJsonBody(req);
        return sendJson(res, 200, await copyPasteboard(udid || "booted", text ?? ""));
      }

      if (req.method === "POST" && pathname === "/api/status-bar") {
        const body = await readJsonBody(req);
        if (body.clear) return sendJson(res, 200, await clearStatusBar(body.udid || "booted"));
        return sendJson(res, 200, await overrideStatusBar(body.udid || "booted", body));
      }

      if (req.method === "GET" && pathname === "/api/apps") {
        const udid = urlObj.searchParams.get("udid") || "booted";
        const includeSystem = urlObj.searchParams.get("system") === "1";
        return sendJson(res, 200, await listApps(udid, { includeSystem }));
      }

      if (req.method === "POST" && pathname === "/api/app/launch") {
        const { udid, bundleId, args } = await readJsonBody(req);
        if (!bundleId) return sendJson(res, 400, { error: "Missing bundleId" });
        return sendJson(res, 200, await launchApp(udid || "booted", bundleId, args || []));
      }

      if (req.method === "POST" && pathname === "/api/app/terminate") {
        const { udid, bundleId } = await readJsonBody(req);
        if (!bundleId) return sendJson(res, 400, { error: "Missing bundleId" });
        return sendJson(res, 200, await terminateApp(udid || "booted", bundleId));
      }

      if (req.method === "POST" && pathname === "/api/app/install") {
        const { udid, appPath } = await readJsonBody(req);
        if (!appPath) return sendJson(res, 400, { error: "Missing appPath" });
        return sendJson(res, 200, await installApp(udid || "booted", appPath));
      }

      if (req.method === "POST" && pathname === "/api/app/uninstall") {
        const { udid, bundleId } = await readJsonBody(req);
        if (!bundleId) return sendJson(res, 400, { error: "Missing bundleId" });
        return sendJson(res, 200, await uninstallApp(udid || "booted", bundleId));
      }

      if (req.method === "POST" && pathname === "/api/build-run") {
        const body = await readJsonBody(req);
        if (!body.projectPath) return sendJson(res, 400, { error: "Missing projectPath" });
        return sendJson(res, 200, await buildAndRunXcode(body));
      }

      if (req.method === "GET" && pathname === "/api/logs") {
        const udid = urlObj.searchParams.get("udid") || "booted";
        const last = urlObj.searchParams.get("last") || "2m";
        const predicate = urlObj.searchParams.get("predicate") || "";
        const limit = Number(urlObj.searchParams.get("limit") || 120);
        return sendJson(res, 200, await getRecentLogs(udid, { last, predicate, limit }));
      }

      if (req.method === "GET" && pathname === "/api/screenshot") {
        const udid = await resolveTargetUdid(urlObj.searchParams.get("udid") || "booted");
        const tmpPath = `/tmp/agy-ios-shot-${Date.now()}.png`;
        await runBridge(["screenshot", "--udid", udid, "--format", "png", "--output", tmpPath]);
        const png = readFileSync(tmpPath);
        try { unlinkSync(tmpPath); } catch {}
        res.writeHead(200, {
          ...CORS_HEADERS,
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename="simulator-${udid.slice(0, 8)}.png"`,
        });
        res.end(png);
        return;
      }

      if (req.method === "POST" && pathname === "/api/hid") {
        const body = await readJsonBody(req);
        const udid = await resolveTargetUdid(body.udid || "booted");
        const active = mirrorSessions.get(udid);
        if (active && active.proc) {
          active.sendCommand(body);
          return sendJson(res, 200, { ok: true, via: "stream" });
        }
        if (body.cmd === "button") {
          await runBridge(["button", "--udid", udid, "--name", body.name || "home"]);
        } else if (body.cmd === "tap") {
          await runBridge(["tap", "--udid", udid, "--x", String(body.x), "--y", String(body.y), "--normalized"]);
        } else if (body.cmd === "text") {
          await runBridge(["text", "--udid", udid, "--text", String(body.text || "")]);
        } else if (body.cmd === "key") {
          await runBridge(["key", "--udid", udid, "--usage", String(body.usage), "--phase", body.phase || "press"]);
        } else if (body.cmd === "swipe") {
          await runBridge([
            "swipe",
            "--udid",
            udid,
            "--x1",
            String(body.x1),
            "--y1",
            String(body.y1),
            "--x2",
            String(body.x2),
            "--y2",
            String(body.y2),
            "--duration-ms",
            String(body.durationMs || 280),
          ]);
        }
        return sendJson(res, 200, { ok: true, via: "oneshot" });
      }

      return sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
    }

    // Serve self-contained HTML for / and /index.html
    if (pathname === "/" || pathname === "/index.html") {
      const html = buildBundledIndexHtml(server.address()?.port ?? PORT);
      res.writeHead(200, {
        ...CORS_HEADERS,
        "Content-Type": "text/html; charset=utf-8",
      });
      res.end(html);
      return;
    }

    // Static fallback
    const relPath = pathname.replace(/^\/+/, "");
    const safePath = resolve(PUBLIC_DIR, relPath);
    if (!safePath.startsWith(PUBLIC_DIR) || !existsSync(safePath)) {
      res.writeHead(404, { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = extname(safePath).toLowerCase();
    res.writeHead(200, {
      ...CORS_HEADERS,
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    });
    res.end(readFileSync(safePath));
  } catch (err) {
    console.error(`[http-error] ${err?.message || err}`);
    sendJson(res, 500, { error: err?.message || String(err) });
  }
});

// MARK: - WebSocket Upgrade Handler

server.on("upgrade", async (req, socket) => {
  const urlObj = new URL(req.url || "/", "http://127.0.0.1");
  console.error(`[ws] upgrade ${urlObj.pathname}`);

  if (urlObj.pathname === "/ws/mirror") {
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    try {
      const requested = urlObj.searchParams.get("udid") || "booted";
      const udid = await resolveTargetUdid(requested);
      const fps = Number(urlObj.searchParams.get("fps") || 30);
      const quality = Number(urlObj.searchParams.get("quality") || 0.72);
      const maxWidth = Number(urlObj.searchParams.get("maxWidth") || 640);
      const session = await getOrCreateMirrorSession(udid, { fps, quality, maxWidth });
      session.addClient(ws);
    } catch (err) {
      ws.sendText({ type: "error", message: err?.message || String(err) });
      ws.close();
    }
    return;
  }

  if (urlObj.pathname === "/ws/logs") {
    const ws = acceptWebSocket(req, socket);
    if (!ws) return;
    try {
      const requested = urlObj.searchParams.get("udid") || "booted";
      const udid = await resolveTargetUdid(requested);
      const predicate = urlObj.searchParams.get("predicate") || "";
      const args = ["simctl", "spawn", udid, "log", "stream", "--style", "compact", "--level", "default"];
      if (predicate) args.push("--predicate", predicate);

      const proc = spawn("/usr/bin/xcrun", args, { stdio: ["ignore", "pipe", "pipe"] });
      activeLogProcs.add(proc);
      ws.sendText({ type: "status", message: `Streaming logs for ${udid}` });

      let partial = "";
      proc.stdout.on("data", (chunk) => {
        partial += chunk.toString("utf8");
        const lines = partial.split("\n");
        partial = lines.pop() ?? "";
        if (lines.length) ws.sendText({ type: "lines", lines });
      });
      proc.stderr.on("data", (chunk) => {
        const line = chunk.toString("utf8").trim();
        if (line) ws.sendText({ type: "lines", lines: [`[stderr] ${line}`] });
      });

      const cleanup = () => {
        activeLogProcs.delete(proc);
        try { proc.kill("SIGTERM"); } catch {}
      };
      ws.on("close", cleanup);
      proc.on("close", () => {
        activeLogProcs.delete(proc);
        ws.close();
      });
    } catch (err) {
      ws.sendText({ type: "error", message: err?.message || String(err) });
      ws.close();
    }
    return;
  }

  socket.destroy();
});

// MARK: - Lifecycle

function shutdown() {
  for (const session of mirrorSessions.values()) session.destroy();
  for (const proc of activeLogProcs) {
    try { proc.kill("SIGTERM"); } catch {}
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}

for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, shutdown);
}

ensureBridgeBinary().catch((err) => {
  console.error("Warning: Failed to prepare ios-sim-bridge:", err.message);
});

server.listen(PORT, "127.0.0.1", () => {
  const actualPort = server.address().port;
  console.error(`iOS Simulator Sidecar listening on http://localhost:${actualPort}`);
});
