/* Classic non-module IIFE so it runs cleanly inline inside Antigravity SafeContentFrame / gateway / plugin:// */
(() => {
  const $ = (id) => document.getElementById(id);

  const deviceTrigger = $("deviceTrigger");
  const deviceTitleName = $("deviceTitleName");
  const deviceTitleRuntime = $("deviceTitleRuntime");
  const deviceMenu = $("deviceMenu");
  const deviceMenuList = $("deviceMenuList");
  const menuDetachBtn = $("menuDetachBtn");
  const menuShutdownBtn = $("menuShutdownBtn");
  const menuAddBtn = $("menuAddBtn");

  const zoomOutBtn = $("zoomOutBtn");
  const zoomFitBtn = $("zoomFitBtn");
  const zoomActualBtn = $("zoomActualBtn");
  const zoomInBtn = $("zoomInBtn");

  const emptyState = $("emptyState");
  const emptyTitle = $("emptyTitle");
  const emptySub = $("emptySub");
  const attachPrimaryBtn = $("attachPrimaryBtn");
  const attachArrowBtn = $("attachArrowBtn");

  const stageColumn = $("stageColumn");
  const canvasScrollArea = $("canvasScrollArea");
  const hardwareShell = $("hardwareShell");
  const screenClip = $("screenClip");
  const canvas = $("simCanvas");
  const ctx = canvas.getContext("2d");
  const touchIndicator = $("touchIndicator");
  const loadingOverlay = $("loadingOverlay");
  const loadingTitle = $("loadingTitle");
  const loadingSub = $("loadingSub");
  const loadingRetryBtn = $("loadingRetryBtn");
  const footerCaption = $("footerCaption");

  const hwActionBtn = $("hwActionBtn");
  const hwVolUpBtn = $("hwVolUpBtn");
  const hwVolDownBtn = $("hwVolDownBtn");
  const hwPowerBtn = $("hwPowerBtn");

  const pillHomeBtn = $("pillHomeBtn");
  const pillRotateBtn = $("pillRotateBtn");
  const pillShotBtn = $("pillShotBtn");
  const pillRecordBtn = $("pillRecordBtn");
  const pillToolsBtn = $("pillToolsBtn");

  const devSheet = $("devSheet");
  const sheetCloseBtn = $("sheetCloseBtn");
  const streamBadge = $("streamBadge");
  const ddBezelLabel = $("ddBezelLabel");
  const ddQualityLabel = $("ddQualityLabel");
  const ddAppearanceLabel = $("ddAppearanceLabel");

  const logFilterInput = $("logFilterInput");
  const logStreamBtn = $("logStreamBtn");
  const logClearBtn = $("logClearBtn");
  const logOutput = $("logOutput");
  const buildPathInput = $("buildPathInput");
  const buildSchemeInput = $("buildSchemeInput");
  const buildRunBtn = $("buildRunBtn");
  const refreshAppsBtn = $("refreshAppsBtn");
  const appsList = $("appsList");
  const deepLinkInput = $("deepLinkInput");
  const openUrlBtn = $("openUrlBtn");
  const sendTextInput = $("sendTextInput");
  const sendTextBtn = $("sendTextBtn");
  const clipboardInput = $("clipboardInput");
  const pbPushBtn = $("pbPushBtn");
  const pbPullBtn = $("pbPullBtn");
  const latInput = $("latInput");
  const lonInput = $("lonInput");
  const setLocBtn = $("setLocBtn");
  const clearLocBtn = $("clearLocBtn");
  const appearanceQuickBtn = $("appearanceQuickBtn");
  const shakeQuickBtn = $("shakeQuickBtn");
  const cleanStatusBarBtn = $("cleanStatusBarBtn");
  const resetStatusBarBtn = $("resetStatusBarBtn");
  const qualityQuickBtn = $("qualityQuickBtn");

  const createModal = $("createModal");
  const createNameInput = $("createNameInput");
  const createTypeSelect = $("createTypeSelect");
  const createRuntimeSelect = $("createRuntimeSelect");
  const createCancelBtn = $("createCancelBtn");
  const createConfirmBtn = $("createConfirmBtn");
  const toastEl = $("toast");

  // Resolve Antigravity sidecar auth token + direct loopback port baked into HTML
  const DIRECT_PORT = Number(window.__IOS_SIM_DIRECT_PORT__ || 0);
  const SIDECAR_TOKEN = (() => {
    const injected = window.__ANTIGRAVITY_SIDECAR_CONFIG__;
    if (injected && typeof injected.token === "string") return injected.token;
    const rawSearch =
      typeof window.__ANTIGRAVITY_SIDECAR_SEARCH__ === "string" && window.__ANTIGRAVITY_SIDECAR_SEARCH__
        ? window.__ANTIGRAVITY_SIDECAR_SEARCH__
        : location.search || "";
    const s = rawSearch && !rawSearch.startsWith("?") ? `?${rawSearch}` : rawSearch;
    return new URLSearchParams(s).get("token") || "";
  })();

  // Sync light/dark theme with Antigravity host
  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "theme-change" && msg.payload && msg.payload.cssVariables) {
      const bg = msg.payload.cssVariables["--background"] || "";
      if (bg) {
        document.documentElement.setAttribute("data-theme", isDarkColor(bg) ? "dark" : "light");
      }
    }
  });

  function isDarkColor(colorStr) {
    const hex = String(colorStr).trim();
    const m = hex.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const n = parseInt(m[1], 16);
      return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
    }
    const rgb = hex.match(/rgb\(\s*(\d+),\s*(\d+),\s*(\d+)/i);
    if (rgb) return 0.299 * +rgb[1] + 0.587 * +rgb[2] + 0.114 * +rgb[3] < 128;
    return true;
  }

  // State
  let devices = [];
  let attachedUdid = "";
  let mirrorWs = null;
  let logWs = null;
  let httpPollTimer = null;
  let wsFallbackTimer = null;
  let transportMode = "idle"; // "ws" | "http" | "idle"
  let logLines = [];
  let currentAppearance = "light";
  let highQuality = false;
  let showBezel = true;
  let rotated = false;
  let zoomMode = "fit"; // "fit" | "actual" | "custom"
  let zoomScale = 1.0;
  let frameWidth = 1206;
  let frameHeight = 2622;
  let isDragging = false;
  let dragStart = null;
  let decodingFrame = false;
  let pendingFrameBuf = null;
  let frameTimestamps = [];
  let mediaRecorder = null;
  let recordedChunks = [];
  let toastTimer = null;

  // Bulletproof URL construction: works in gateway (http://127.0.0.1:gw/?token=), plugin://, blob:, or direct loopback
  function buildApiCandidates(relPath) {
    const clean = relPath.replace(/^\/+/, "");
    const withToken = SIDECAR_TOKEN
      ? `${clean}${clean.includes("?") ? "&" : "?"}token=${encodeURIComponent(SIDECAR_TOKEN)}`
      : clean;
    const list = [];
    if (location.protocol === "http:" || location.protocol === "https:") {
      list.push(`/${withToken}`);
    } else if (location.protocol === "plugin:") {
      list.push(withToken);
    }
    if (DIRECT_PORT > 0) {
      list.push(`http://127.0.0.1:${DIRECT_PORT}/${clean}`);
    }
    if (!list.length) list.push(withToken);
    return list;
  }

  async function apiFetchRaw(relPath, opts = {}) {
    const candidates = buildApiCandidates(relPath);
    const headers = new Headers(opts.headers || {});
    if (opts.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (SIDECAR_TOKEN) {
      headers.set("X-Sidecar-Token", SIDECAR_TOKEN);
    }
    let lastErr = null;
    for (const url of candidates) {
      try {
        const res = await fetch(url, { ...opts, headers });
        if (res.status === 401 && candidates.length > 1) {
          lastErr = new Error("HTTP 401");
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("Network request failed");
  }

  async function apiFetch(relPath, opts = {}) {
    const res = await apiFetchRaw(relPath, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function buildWsCandidates(pathAndQuery) {
    const norm = pathAndQuery.startsWith("/") ? pathAndQuery : `/${pathAndQuery}`;
    const list = [];
    // Prefer direct loopback port first (bypasses gateway token/WS proxy edge cases!)
    if (DIRECT_PORT > 0) {
      list.push(`ws://127.0.0.1:${DIRECT_PORT}${norm}`);
    }
    if (location.protocol === "http:" || location.protocol === "https:") {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const tok = SIDECAR_TOKEN ? `${norm.includes("?") ? "&" : "?"}token=${encodeURIComponent(SIDECAR_TOKEN)}` : "";
      list.push(`${proto}//${location.host}${norm}${tok}`);
    }
    if (!list.length) {
      try {
        const st = await apiFetch("api/status");
        if (st.port) list.push(`ws://127.0.0.1:${st.port}${norm}`);
      } catch {}
    }
    return list;
  }

  function showToast(msg, ms = 2200) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), ms);
  }

  function currentDevice() {
    return devices.find((d) => d.udid === attachedUdid) || null;
  }

  function setLoading(visible, title = "", sub = "", showRetry = false) {
    loadingOverlay.classList.toggle("hidden", !visible);
    loadingTitle.textContent = title;
    loadingSub.textContent = sub;
    loadingRetryBtn.classList.toggle("hidden", !showRetry);
  }

  function updateHeaderUI() {
    const dev = currentDevice();
    if (!dev || !attachedUdid) {
      deviceTitleName.textContent = "iOS Simulator";
      deviceTitleRuntime.textContent = "";
      menuDetachBtn.classList.add("hidden");
      menuShutdownBtn.classList.add("hidden");
      return;
    }
    deviceTitleName.textContent = dev.name;
    deviceTitleRuntime.textContent = dev.runtime || "";
    menuDetachBtn.classList.remove("hidden");
    menuShutdownBtn.classList.toggle("hidden", dev.state !== "Booted");
    hardwareShell.classList.toggle("ipad", dev.formFactor === "ipad");
  }

  function showEmptyState(title = "iOS Simulator", sub = "Attach a local Xcode simulator to preview and interact with your app.") {
    emptyTitle.textContent = title;
    emptySub.textContent = sub;
    emptyState.classList.remove("hidden");
    stageColumn.classList.add("hidden");
    streamBadge.textContent = "--";
    updateHeaderUI();
  }

  function showStage() {
    emptyState.classList.add("hidden");
    stageColumn.classList.remove("hidden");
    updateHeaderUI();
    applyZoomLayout();
  }

  // MARK: - Zoom & Orientation Layout

  function applyZoomLayout() {
    zoomFitBtn.classList.toggle("active", zoomMode === "fit");
    zoomActualBtn.classList.toggle("active", zoomMode === "actual");

    hardwareShell.classList.toggle("no-bezel", !showBezel);
    hardwareShell.classList.toggle("rotated", rotated);
    ddBezelLabel.textContent = `${showBezel ? "✓ " : "   "}Show Device Bezel`;

    if (zoomMode === "fit") {
      canvasScrollArea.classList.remove("scrollable");
      hardwareShell.style.height = "100%";
      hardwareShell.style.width = "auto";
      hardwareShell.style.maxHeight = "100%";
      hardwareShell.style.maxWidth = "calc(100% - 14px)";
      hardwareShell.style.aspectRatio = `${frameWidth} / ${frameHeight}`;
    } else {
      canvasScrollArea.classList.add("scrollable");
      const baseH = zoomMode === "actual" ? Math.round(frameHeight / 2) : Math.round((frameHeight / 2) * zoomScale);
      const baseW = Math.round((baseH * frameWidth) / frameHeight);
      hardwareShell.style.height = `${baseH}px`;
      hardwareShell.style.width = `${baseW}px`;
      hardwareShell.style.maxHeight = "none";
      hardwareShell.style.maxWidth = "none";
      hardwareShell.style.aspectRatio = `${frameWidth} / ${frameHeight}`;
    }
  }

  function setZoom(mode) {
    if (mode === "fit") {
      zoomMode = "fit";
      zoomScale = 1.0;
    } else if (mode === "actual") {
      zoomMode = "actual";
      zoomScale = 1.0;
    } else if (mode === "in") {
      if (zoomMode === "fit") zoomScale = 1.15;
      else zoomScale = Math.min(2.2, zoomScale + 0.15);
      zoomMode = "custom";
    } else if (mode === "out") {
      if (zoomMode === "fit") zoomScale = 0.82;
      else zoomScale = Math.max(0.45, zoomScale - 0.15);
      zoomMode = "custom";
    }
    applyZoomLayout();
  }

  zoomOutBtn.addEventListener("click", () => setZoom("out"));
  zoomFitBtn.addEventListener("click", () => setZoom("fit"));
  zoomActualBtn.addEventListener("click", () => setZoom("actual"));
  zoomInBtn.addEventListener("click", () => setZoom("in"));

  // MARK: - Dropdown Menu Management (Edit / Device / View / Device Picker)

  function closeAllMenus() {
    document.querySelectorAll(".dropdown").forEach((d) => d.classList.add("hidden"));
    document.querySelectorAll(".menu-trigger").forEach((t) => t.classList.remove("open"));
    deviceTrigger.setAttribute("aria-expanded", "false");
  }

  document.querySelectorAll(".menu-trigger").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetId = `menu-${btn.getAttribute("data-menu")}`;
      const menu = $(targetId);
      const wasOpen = !menu.classList.contains("hidden");
      closeAllMenus();
      if (!wasOpen) {
        menu.classList.remove("hidden");
        btn.classList.add("open");
      }
    });
  });

  deviceTrigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const wasOpen = !deviceMenu.classList.contains("hidden");
    closeAllMenus();
    if (!wasOpen) {
      deviceMenu.classList.remove("hidden");
      deviceTrigger.setAttribute("aria-expanded", "true");
      refreshDevices({ autoAttachBooted: false });
    }
  });

  attachArrowBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeAllMenus();
    deviceMenu.classList.remove("hidden");
    deviceTrigger.setAttribute("aria-expanded", "true");
    refreshDevices({ autoAttachBooted: false });
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".dropdown") && !e.target.closest(".menu-trigger") && !e.target.closest("#deviceTrigger")) {
      closeAllMenus();
    }
  });

  // MARK: - Device Discovery

  async function refreshDevices({ autoAttachBooted = false } = {}) {
    try {
      const res = await apiFetch("api/devices");
      devices = res.devices || [];
      renderDeviceMenu();

      if (autoAttachBooted && !attachedUdid) {
        const booted = devices.find((d) => d.state === "Booted");
        if (booted) {
          await attachSimulator(booted.udid);
          return;
        }
        if (!devices.length) {
          showEmptyState("No iOS Simulators Found", "Install an iOS Simulator runtime in Xcode to get started.");
        } else {
          showEmptyState();
        }
      } else if (attachedUdid) {
        updateHeaderUI();
      }
    } catch (err) {
      showEmptyState("Unable to load simulators", err.message);
    }
  }

  function renderDeviceMenu() {
    deviceMenuList.innerHTML = "";
    if (!devices.length) {
      deviceMenuList.innerHTML = `<div class="muted-center">No available iOS simulators</div>`;
      return;
    }
    const groups = new Map();
    for (const d of devices) {
      if (!groups.has(d.runtime)) groups.set(d.runtime, []);
      groups.get(d.runtime).push(d);
    }
    for (const [runtime, list] of groups.entries()) {
      const g = document.createElement("div");
      g.className = "dd-group";
      g.textContent = runtime;
      deviceMenuList.appendChild(g);

      for (const d of list) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dd-item";
        btn.innerHTML = `
          <span class="dd-dev-left">
            <span class="dd-check">${d.udid === attachedUdid ? "✓" : ""}</span>
            <span class="dd-dev-name"></span>
          </span>
          <span class="dd-booted">${d.state === "Booted" ? "Booted" : ""}</span>
        `;
        btn.querySelector(".dd-dev-name").textContent = d.name;
        btn.onclick = () => {
          closeAllMenus();
          attachSimulator(d.udid);
        };
        deviceMenuList.appendChild(btn);
      }
    }
  }

  attachPrimaryBtn.addEventListener("click", async () => {
    if (!devices.length) await refreshDevices();
    const target = devices.find((d) => d.state === "Booted") || devices.find((d) => d.formFactor === "iphone") || devices[0];
    if (!target) return showToast("No available iOS simulator found");
    attachSimulator(target.udid);
  });

  // MARK: - Attach / Boot / Detach / Shutdown

  async function attachSimulator(udid) {
    disconnectMirror();
    attachedUdid = udid;
    const dev = currentDevice();
    showStage();
    renderDeviceMenu();

    if (dev && dev.state !== "Booted") {
      setLoading(true, `Booting ${dev.name}…`, `${dev.runtime} · Starting simulator runtime`);
      try {
        await apiFetch("api/boot", { method: "POST", body: JSON.stringify({ udid }) });
        await refreshDevices({ autoAttachBooted: false });
      } catch (err) {
        setLoading(true, "Failed to boot simulator", err.message, true);
        return;
      }
    }

    startMirror(udid);
    refreshAppearance(udid);
  }

  function detachSimulator() {
    disconnectMirror();
    disconnectLogs();
    attachedUdid = "";
    renderDeviceMenu();
    showEmptyState();
  }

  async function shutdownSimulatorUI() {
    const udid = attachedUdid;
    if (!udid) return;
    const name = currentDevice()?.name || "Simulator";
    disconnectMirror();
    disconnectLogs();
    setLoading(true, `Shutting down ${name}…`, "");
    try {
      await apiFetch("api/shutdown", { method: "POST", body: JSON.stringify({ udid }) });
      attachedUdid = "";
      await refreshDevices({ autoAttachBooted: false });
      showEmptyState();
      showToast(`Shut down ${name}`);
    } catch (err) {
      showToast(err.message);
      await refreshDevices({ autoAttachBooted: false });
    }
  }

  menuDetachBtn.addEventListener("click", () => { closeAllMenus(); detachSimulator(); });
  menuShutdownBtn.addEventListener("click", () => { closeAllMenus(); shutdownSimulatorUI(); });

  // MARK: - Mirror Transport (Direct Loopback WS -> Gateway WS -> HTTP Frame Fallback)

  function disconnectMirror() {
    clearTimeout(wsFallbackTimer);
    wsFallbackTimer = null;
    clearTimeout(httpPollTimer);
    httpPollTimer = null;
    transportMode = "idle";
    if (mirrorWs) {
      try { mirrorWs.close(); } catch {}
      mirrorWs = null;
    }
    frameTimestamps = [];
  }

  async function startMirror(udid) {
    disconnectMirror();
    const dev = currentDevice();
    setLoading(true, `Connecting to ${dev ? dev.name : "simulator"}…`, "Attaching to live display");

    const maxWidth = highQuality ? 960 : 620;
    const quality = highQuality ? 0.85 : 0.74;
    const query = `/ws/mirror?udid=${encodeURIComponent(udid)}&fps=30&quality=${quality}&maxWidth=${maxWidth}`;
    const candidates = await buildWsCandidates(query);

    let receivedFirstFrame = false;

    const tryCandidate = (idx) => {
      if (attachedUdid !== udid || receivedFirstFrame) return;
      if (idx >= candidates.length) {
        startHttpFrameLoop(udid);
        return;
      }

      let ws;
      try {
        ws = new WebSocket(candidates[idx]);
      } catch {
        tryCandidate(idx + 1);
        return;
      }
      ws.binaryType = "arraybuffer";
      mirrorWs = ws;

      const attemptTimer = setTimeout(() => {
        if (!receivedFirstFrame && mirrorWs === ws) {
          try { ws.close(); } catch {}
          tryCandidate(idx + 1);
        }
      }, 2200);

      ws.onopen = () => {
        transportMode = "ws";
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data === "string") {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === "error" && !receivedFirstFrame) {
              clearTimeout(attemptTimer);
              try { ws.close(); } catch {}
              tryCandidate(idx + 1);
            } else if (msg.type === "stopped") {
              refreshDevices({ autoAttachBooted: false });
            }
          } catch {}
          return;
        }
        if (!receivedFirstFrame) {
          receivedFirstFrame = true;
          clearTimeout(attemptTimer);
          clearTimeout(httpPollTimer);
          transportMode = "ws";
        }
        pendingFrameBuf = ev.data;
        if (!decodingFrame) drainFrameQueue();
      };

      ws.onerror = () => {
        if (!receivedFirstFrame && mirrorWs === ws) {
          clearTimeout(attemptTimer);
          try { ws.close(); } catch {}
          tryCandidate(idx + 1);
        }
      };

      ws.onclose = () => {
        if (mirrorWs === ws) {
          mirrorWs = null;
          if (attachedUdid === udid && receivedFirstFrame && transportMode === "ws") {
            startHttpFrameLoop(udid);
          }
        }
      };
    };

    tryCandidate(0);
  }

  async function startHttpFrameLoop(udid) {
    if (attachedUdid !== udid || transportMode === "http") return;
    transportMode = "http";
    if (mirrorWs) {
      try { mirrorWs.close(); } catch {}
      mirrorWs = null;
    }

    const loop = async () => {
      if (attachedUdid !== udid || transportMode !== "http") return;
      try {
        const maxWidth = highQuality ? 900 : 580;
        const quality = highQuality ? 0.82 : 0.72;
        const res = await apiFetchRaw(`api/frame?udid=${encodeURIComponent(udid)}&maxWidth=${maxWidth}&quality=${quality}&t=${Date.now()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const w = Number(res.headers.get("X-Frame-Width") || 600);
        const h = Number(res.headers.get("X-Frame-Height") || 1304);
        const blob = await res.blob();
        await drawBitmap(blob, w, h, "HTTP");
      } catch (err) {
        if (canvas.width === 0) {
          setLoading(true, "Display unavailable", err.message, true);
        }
      }
      if (attachedUdid === udid && transportMode === "http") {
        httpPollTimer = setTimeout(loop, 110);
      }
    };
    loop();
  }

  async function drawBitmap(blob, w, h, modeTag) {
    const bitmap = await createImageBitmap(blob);
    const bw = w || bitmap.width;
    const bh = h || bitmap.height;
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
      frameWidth = bw;
      frameHeight = bh;
      applyZoomLayout();
    }
    ctx.drawImage(bitmap, 0, 0, bw, bh);
    bitmap.close();

    setLoading(false);

    const now = performance.now();
    frameTimestamps.push(now);
    while (frameTimestamps.length && now - frameTimestamps[0] > 1000) frameTimestamps.shift();
    streamBadge.textContent = `${bw}×${bh} · ${frameTimestamps.length}fps · ${modeTag}`;
  }

  async function drainFrameQueue() {
    if (decodingFrame || !pendingFrameBuf) return;
    decodingFrame = true;
    try {
      while (pendingFrameBuf) {
        const buf = pendingFrameBuf;
        pendingFrameBuf = null;
        if (buf.byteLength <= 8) continue;
        const view = new DataView(buf);
        const w = view.getUint32(0, false);
        const h = view.getUint32(4, false);
        const blob = new Blob([new Uint8Array(buf, 8)], { type: "image/jpeg" });
        await drawBitmap(blob, w, h, "LIVE");
      }
    } catch {
    } finally {
      decodingFrame = false;
    }
  }

  loadingRetryBtn.addEventListener("click", () => {
    if (attachedUdid) attachSimulator(attachedUdid);
  });

  async function dispatchHid(cmdObj) {
    if (mirrorWs && mirrorWs.readyState === WebSocket.OPEN) {
      mirrorWs.send(JSON.stringify(cmdObj));
      return;
    }
    if (!attachedUdid) return;
    try {
      await apiFetch("api/hid", {
        method: "POST",
        body: JSON.stringify({ udid: attachedUdid, ...cmdObj }),
      });
    } catch {}
  }

  // MARK: - Pointer -> Touch, Drag, Wheel Scroll

  function coordsFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    let nx = (e.clientX - rect.left) / rect.width;
    let ny = (e.clientY - rect.top) / rect.height;
    if (rotated) {
      // Visual -90deg rotation: map screen pointer back to portrait IOSurface coords
      const ox = nx;
      nx = 1 - ny;
      ny = ox;
    }
    const x = Math.max(0, Math.min(1, nx));
    const y = Math.max(0, Math.min(1, ny));
    const clipRect = screenClip.getBoundingClientRect();
    return { x, y, lx: e.clientX - clipRect.left, ly: e.clientY - clipRect.top };
  }

  function setIndicator(lx, ly, active) {
    touchIndicator.style.left = `${lx}px`;
    touchIndicator.style.top = `${ly}px`;
    touchIndicator.classList.toggle("active", active);
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !attachedUdid) return;
    hardwareShell.focus();
    canvas.setPointerCapture(e.pointerId);
    isDragging = true;
    const c = coordsFromEvent(e);
    dragStart = { x: c.x, y: c.y, t: performance.now() };
    setIndicator(c.lx, c.ly, true);
    if (mirrorWs && mirrorWs.readyState === WebSocket.OPEN) {
      mirrorWs.send(JSON.stringify({ cmd: "touch", phase: "down", x: c.x, y: c.y }));
    }
  });

  let lastMoveTs = 0;
  canvas.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const c = coordsFromEvent(e);
    setIndicator(c.lx, c.ly, true);
    const now = performance.now();
    if (now - lastMoveTs < 14) return;
    lastMoveTs = now;
    if (mirrorWs && mirrorWs.readyState === WebSocket.OPEN) {
      mirrorWs.send(JSON.stringify({ cmd: "touch", phase: "move", x: c.x, y: c.y }));
    }
  });

  function finishPointer(e) {
    if (!isDragging) return;
    isDragging = false;
    const c = coordsFromEvent(e);
    setIndicator(c.lx, c.ly, false);
    if (mirrorWs && mirrorWs.readyState === WebSocket.OPEN) {
      mirrorWs.send(JSON.stringify({ cmd: "touch", phase: "up", x: c.x, y: c.y }));
    } else if (dragStart) {
      const dist = Math.hypot(c.x - dragStart.x, c.y - dragStart.y);
      if (dist < 0.02) {
        dispatchHid({ cmd: "tap", x: c.x, y: c.y });
      } else {
        dispatchHid({
          cmd: "swipe",
          x1: dragStart.x,
          y1: dragStart.y,
          x2: c.x,
          y2: c.y,
          durationMs: Math.min(600, Math.max(120, Math.round(performance.now() - dragStart.t))),
        });
      }
    }
    dragStart = null;
  }
  canvas.addEventListener("pointerup", finishPointer);
  canvas.addEventListener("pointercancel", finishPointer);

  let lastWheelTs = 0;
  canvas.addEventListener("wheel", (e) => {
    if (!attachedUdid) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheelTs < 120) return;
    lastWheelTs = now;
    const c = coordsFromEvent(e);
    const dy = Math.max(-0.28, Math.min(0.28, -e.deltaY / 500));
    const dx = Math.max(-0.28, Math.min(0.28, -e.deltaX / 500));
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    dispatchHid({
      cmd: "swipe",
      x1: c.x,
      y1: c.y,
      x2: Math.max(0.05, Math.min(0.95, c.x + dx)),
      y2: Math.max(0.05, Math.min(0.95, c.y + dy)),
      durationMs: 140,
      steps: 8,
    });
  }, { passive: false });

  // Keyboard forwarding & Claude Code Desktop shortcuts
  const SPECIAL_HID = {
    Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, " ": 0x2c,
    ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52, Delete: 0x4c,
  };

  hardwareShell.addEventListener("keydown", (e) => {
    if (!attachedUdid) return;
    const lower = e.key.toLowerCase();

    if (e.metaKey && e.shiftKey && lower === "h") { e.preventDefault(); dispatchHid({ cmd: "button", name: "home" }); return; }
    if (e.metaKey && !e.shiftKey && !e.ctrlKey && lower === "l") { e.preventDefault(); dispatchHid({ cmd: "button", name: "lock" }); return; }
    if (e.metaKey && e.key === "ArrowUp") { e.preventDefault(); dispatchHid({ cmd: "button", name: "volume_up" }); return; }
    if (e.metaKey && e.key === "ArrowDown") { e.preventDefault(); dispatchHid({ cmd: "button", name: "volume_down" }); return; }
    if (e.metaKey && e.ctrlKey && lower === "z") { e.preventDefault(); triggerShakeUI(); return; }
    if (e.metaKey && lower === "0") { e.preventDefault(); setZoom("fit"); return; }
    if (e.metaKey && lower === "1") { e.preventDefault(); setZoom("actual"); return; }
    if (e.metaKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom("in"); return; }
    if (e.metaKey && e.key === "-") { e.preventDefault(); setZoom("out"); return; }

    if (e.metaKey && !e.ctrlKey && !e.altKey && e.key.length === 1) {
      const code = lower.charCodeAt(0);
      if (code >= 97 && code <= 122) {
        e.preventDefault();
        dispatchHid({ cmd: "key", usage: 0x04 + (code - 97), phase: "press", modifiers: [0xe3] });
        return;
      }
    }
    if (SPECIAL_HID[e.key] !== undefined) {
      e.preventDefault();
      dispatchHid({ cmd: "key", usage: SPECIAL_HID[e.key], phase: "press" });
      return;
    }
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      dispatchHid({ cmd: "text", text: e.key });
    }
  });

  // MARK: - Side Frame Hardware Buttons & Floating Bottom 5-Icon Pill

  hwActionBtn.addEventListener("click", () => dispatchHid({ cmd: "button", name: "ringer" }));
  hwVolUpBtn.addEventListener("click", () => dispatchHid({ cmd: "button", name: "volume_up" }));
  hwVolDownBtn.addEventListener("click", () => dispatchHid({ cmd: "button", name: "volume_down" }));
  hwPowerBtn.addEventListener("click", () => dispatchHid({ cmd: "button", name: "lock" }));

  pillHomeBtn.addEventListener("click", () => dispatchHid({ cmd: "button", name: "home" }));
  pillRotateBtn.addEventListener("click", () => {
    rotated = !rotated;
    pillRotateBtn.classList.toggle("active", rotated);
    applyZoomLayout();
  });

  async function saveScreenshotPng() {
    if (!attachedUdid) return showToast("Attach a simulator first");
    try {
      const res = await apiFetchRaw(`api/screenshot?udid=${encodeURIComponent(attachedUdid)}&t=${Date.now()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ios-simulator-${attachedUdid.slice(0, 8)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast("Saved PNG screenshot");
    } catch (err) {
      showToast(`Screenshot failed: ${err.message}`);
    }
  }
  pillShotBtn.addEventListener("click", saveScreenshotPng);

  function toggleRecordVideo() {
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
      pillRecordBtn.classList.remove("recording");
      footerCaption.textContent = "Click screen to interact · Use Device or ✏️ for logs, deep links, and Xcode build.";
      return;
    }
    if (!attachedUdid || !canvas.captureStream) {
      showToast("Recording unavailable");
      return;
    }
    try {
      recordedChunks = [];
      const stream = canvas.captureStream(30);
      mediaRecorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) recordedChunks.push(ev.data); };
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `ios-simulator-${Date.now()}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast("Saved screen recording (.webm)");
      };
      mediaRecorder.start();
      pillRecordBtn.classList.add("recording");
      footerCaption.textContent = "Recording screen… Click the video icon again to stop and save.";
      showToast("Recording started");
    } catch (err) {
      showToast(`Recording error: ${err.message}`);
    }
  }
  pillRecordBtn.addEventListener("click", toggleRecordVideo);

  function openDevSheet(tabName) {
    const isClosed = devSheet.classList.contains("collapsed");
    if (tabName) {
      devSheet.classList.remove("collapsed");
      pillToolsBtn.classList.add("active");
      selectSheetTab(tabName);
      return;
    }
    devSheet.classList.toggle("collapsed", !isClosed);
    pillToolsBtn.classList.toggle("active", isClosed);
  }

  function selectSheetTab(id) {
    document.querySelectorAll(".sheet-tab").forEach((b) => b.classList.toggle("active", b.getAttribute("data-tab") === id));
    document.querySelectorAll(".sheet-pane").forEach((p) => p.classList.toggle("active", p.getAttribute("data-pane") === id));
    if (id === "apps" && attachedUdid) loadApps();
  }

  pillToolsBtn.addEventListener("click", () => openDevSheet());
  sheetCloseBtn.addEventListener("click", () => {
    devSheet.classList.add("collapsed");
    pillToolsBtn.classList.remove("active");
  });

  document.querySelectorAll(".sheet-tab").forEach((tab) => {
    tab.addEventListener("click", () => selectSheetTab(tab.getAttribute("data-tab")));
  });

  // MARK: - Appearance / Shake / Quality / Menu Actions

  async function refreshAppearance(udid) {
    try {
      const res = await apiFetch(`api/appearance?udid=${encodeURIComponent(udid)}`);
      currentAppearance = res.appearance === "dark" ? "dark" : "light";
      ddAppearanceLabel.textContent = `Switch to ${currentAppearance === "dark" ? "Light" : "Dark"} Appearance`;
    } catch {}
  }

  async function toggleAppearanceUI() {
    if (!attachedUdid) return showToast("Attach a simulator first");
    const next = currentAppearance === "dark" ? "light" : "dark";
    try {
      await apiFetch("api/appearance", { method: "POST", body: JSON.stringify({ udid: attachedUdid, mode: next }) });
      currentAppearance = next;
      ddAppearanceLabel.textContent = `Switch to ${next === "dark" ? "Light" : "Dark"} Appearance`;
      showToast(`Simulator set to ${next} mode`);
    } catch (err) { showToast(err.message); }
  }

  async function triggerShakeUI() {
    if (!attachedUdid) return;
    try {
      await apiFetch("api/shake", { method: "POST", body: JSON.stringify({ udid: attachedUdid }) });
      showToast("Sent shake gesture");
    } catch (err) { showToast(err.message); }
  }

  function toggleQualityUI() {
    highQuality = !highQuality;
    const label = highQuality ? "High" : "Standard";
    ddQualityLabel.textContent = `Stream Quality: ${label}`;
    qualityQuickBtn.textContent = `Quality: ${label}`;
    if (mirrorWs && mirrorWs.readyState === WebSocket.OPEN) {
      mirrorWs.send(JSON.stringify({
        cmd: "quality",
        maxWidth: highQuality ? 960 : 620,
        quality: highQuality ? 0.85 : 0.74,
        fps: 30,
      }));
    }
    showToast(`Stream quality: ${label}`);
  }

  async function eraseSimulatorUI() {
    const dev = currentDevice();
    if (!dev) return;
    if (!confirm(`Erase all content and settings from ${dev.name}?`)) return;
    try {
      disconnectMirror();
      await apiFetch("api/erase", { method: "POST", body: JSON.stringify({ udid: dev.udid }) });
      attachedUdid = "";
      await refreshDevices({ autoAttachBooted: false });
      showEmptyState();
      showToast(`Erased ${dev.name}`);
    } catch (err) { showToast(err.message); }
  }

  document.querySelectorAll("[data-action]").forEach((el) => {
    el.addEventListener("click", async () => {
      const act = el.getAttribute("data-action");
      closeAllMenus();
      switch (act) {
        case "copy-screen": saveScreenshotPng(); break;
        case "open-text": openDevSheet("input"); sendTextInput.focus(); break;
        case "paste-to-sim":
          try {
            const text = await navigator.clipboard.readText();
            if (text) {
              await apiFetch("api/pasteboard", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", text }) });
              dispatchHid({ cmd: "key", usage: 0x19, phase: "press", modifiers: [0xe3] });
              showToast("Pasted clipboard to simulator");
            }
          } catch { openDevSheet("input"); showToast("Use Pasteboard Sync below"); }
          break;
        case "pull-clipboard": openDevSheet("input"); pbPullBtn.click(); break;
        case "home": dispatchHid({ cmd: "button", name: "home" }); break;
        case "lock": dispatchHid({ cmd: "button", name: "lock" }); break;
        case "shake": triggerShakeUI(); break;
        case "vol-up": dispatchHid({ cmd: "button", name: "volume_up" }); break;
        case "vol-down": dispatchHid({ cmd: "button", name: "volume_down" }); break;
        case "siri": dispatchHid({ cmd: "button", name: "siri" }); break;
        case "toggle-appearance": toggleAppearanceUI(); break;
        case "status-bar-941":
          apiFetch("api/status-bar", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted" }) })
            .then(() => showToast("Status bar set to 9:41")).catch((e) => showToast(e.message));
          break;
        case "status-bar-reset":
          apiFetch("api/status-bar", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", clear: true }) })
            .then(() => showToast("Status bar restored")).catch((e) => showToast(e.message));
          break;
        case "open-url-tab": openDevSheet("input"); deepLinkInput.focus(); break;
        case "open-apps-tab": openDevSheet("apps"); break;
        case "open-logs-tab": openDevSheet("logs"); break;
        case "open-controls-tab": openDevSheet("controls"); break;
        case "detach": detachSimulator(); break;
        case "shutdown": shutdownSimulatorUI(); break;
        case "erase": eraseSimulatorUI(); break;
        case "zoom-fit": setZoom("fit"); break;
        case "zoom-actual": setZoom("actual"); break;
        case "zoom-in": setZoom("in"); break;
        case "zoom-out": setZoom("out"); break;
        case "toggle-bezel": showBezel = !showBezel; applyZoomLayout(); break;
        case "toggle-quality": toggleQualityUI(); break;
        case "toggle-dev-sheet": openDevSheet(); break;
      }
    });
  });

  // MARK: - Dev Drawer Controls

  function disconnectLogs() {
    if (logWs) { try { logWs.close(); } catch {} logWs = null; }
    logStreamBtn.textContent = "Stream";
  }

  function renderLogs() {
    const q = logFilterInput.value.trim().toLowerCase();
    const visible = q ? logLines.filter((l) => l.toLowerCase().includes(q)) : logLines;
    logOutput.textContent = visible.slice(-300).join("\n") || "(no matching logs)";
    logOutput.scrollTop = logOutput.scrollHeight;
  }

  logStreamBtn.addEventListener("click", async () => {
    if (logWs) { disconnectLogs(); return; }
    if (!attachedUdid) return showToast("Attach a simulator first");
    logLines = [];
    logOutput.textContent = "Connecting log stream…";
    logStreamBtn.textContent = "Stop";
    const candidates = await buildWsCandidates(`/ws/logs?udid=${encodeURIComponent(attachedUdid)}`);
    if (!candidates.length) { logStreamBtn.textContent = "Stream"; return; }
    const ws = new WebSocket(candidates[0]);
    logWs = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "lines" && Array.isArray(msg.lines)) {
          logLines.push(...msg.lines);
          if (logLines.length > 1200) logLines = logLines.slice(-800);
          renderLogs();
        }
      } catch {}
    };
    ws.onclose = () => {
      if (logWs === ws) { logWs = null; logStreamBtn.textContent = "Stream"; }
    };
  });

  logFilterInput.addEventListener("input", renderLogs);
  logClearBtn.addEventListener("click", () => { logLines = []; renderLogs(); });

  async function loadApps() {
    if (!attachedUdid) return;
    appsList.innerHTML = `<div class="muted-center">Loading apps…</div>`;
    try {
      const res = await apiFetch(`api/apps?udid=${encodeURIComponent(attachedUdid)}`);
      const apps = res.apps || [];
      if (!apps.length) { appsList.innerHTML = `<div class="muted-center">No user-installed apps</div>`; return; }
      appsList.innerHTML = "";
      for (const app of apps) {
        const row = document.createElement("div");
        row.className = "app-row";
        row.innerHTML = `
          <div class="app-meta"><div class="app-title"></div><div class="app-sub"></div></div>
          <div class="row"><button class="btn sm" data-act="launch" type="button">Launch</button><button class="btn sm" data-act="stop" type="button">Stop</button></div>
        `;
        row.querySelector(".app-title").textContent = app.name;
        row.querySelector(".app-sub").textContent = app.bundleId;
        row.querySelector('[data-act="launch"]').onclick = () =>
          apiFetch("api/app/launch", { method: "POST", body: JSON.stringify({ udid: attachedUdid, bundleId: app.bundleId }) })
            .then(() => showToast(`Launched ${app.name}`)).catch((e) => showToast(e.message));
        row.querySelector('[data-act="stop"]').onclick = () =>
          apiFetch("api/app/terminate", { method: "POST", body: JSON.stringify({ udid: attachedUdid, bundleId: app.bundleId }) })
            .then(() => showToast(`Stopped ${app.name}`)).catch((e) => showToast(e.message));
        appsList.appendChild(row);
      }
    } catch (err) { appsList.innerHTML = `<div class="muted-center">${err.message}</div>`; }
  }

  refreshAppsBtn.addEventListener("click", loadApps);

  buildRunBtn.addEventListener("click", async () => {
    const projectPath = buildPathInput.value.trim();
    const scheme = buildSchemeInput.value.trim();
    if (!projectPath) return showToast("Enter an Xcode project path");
    buildRunBtn.disabled = true;
    buildRunBtn.textContent = "Building…";
    try {
      const res = await apiFetch("api/build-run", {
        method: "POST",
        body: JSON.stringify({ projectPath, scheme: scheme || undefined, udid: attachedUdid || "booted" }),
      });
      showToast(`Running ${res.bundleId}`, 3200);
      loadApps();
    } catch (err) {
      showToast(err.message, 4200);
    } finally {
      buildRunBtn.disabled = false;
      buildRunBtn.textContent = "Build & Run";
    }
  });

  openUrlBtn.addEventListener("click", async () => {
    const url = deepLinkInput.value.trim();
    if (!url) return;
    try {
      await apiFetch("api/open-url", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", url }) });
      showToast(`Opened ${url}`);
    } catch (err) { showToast(err.message); }
  });

  sendTextBtn.addEventListener("click", async () => {
    const text = sendTextInput.value;
    if (!text) return;
    await dispatchHid({ cmd: "text", text });
    sendTextInput.value = "";
    showToast("Text sent");
  });

  pbPushBtn.addEventListener("click", () =>
    apiFetch("api/pasteboard", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", text: clipboardInput.value }) })
      .then(() => showToast("Copied to simulator")).catch((e) => showToast(e.message))
  );
  pbPullBtn.addEventListener("click", () =>
    apiFetch(`api/pasteboard?udid=${encodeURIComponent(attachedUdid || "booted")}`)
      .then((res) => { clipboardInput.value = res.text || ""; showToast("Pulled from simulator"); })
      .catch((e) => showToast(e.message))
  );

  appearanceQuickBtn.addEventListener("click", toggleAppearanceUI);
  shakeQuickBtn.addEventListener("click", triggerShakeUI);
  qualityQuickBtn.addEventListener("click", toggleQualityUI);
  cleanStatusBarBtn.addEventListener("click", () =>
    apiFetch("api/status-bar", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted" }) })
      .then(() => showToast("Status bar set to 9:41")).catch((e) => showToast(e.message))
  );
  resetStatusBarBtn.addEventListener("click", () =>
    apiFetch("api/status-bar", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", clear: true }) })
      .then(() => showToast("Status bar restored")).catch((e) => showToast(e.message))
  );

  document.querySelectorAll("[data-loc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [lat, lon] = btn.getAttribute("data-loc").split(",");
      latInput.value = lat;
      lonInput.value = lon;
      apiFetch("api/location", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", lat, lon }) })
        .then(() => showToast(`Location set to ${btn.textContent}`)).catch((e) => showToast(e.message));
    });
  });

  setLocBtn.addEventListener("click", () => {
    if (!latInput.value.trim() || !lonInput.value.trim()) return;
    apiFetch("api/location", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", lat: latInput.value.trim(), lon: lonInput.value.trim() }) })
      .then(() => showToast("Location updated")).catch((e) => showToast(e.message));
  });

  clearLocBtn.addEventListener("click", () =>
    apiFetch("api/location", { method: "POST", body: JSON.stringify({ udid: attachedUdid || "booted", clear: true }) })
      .then(() => showToast("Location cleared")).catch((e) => showToast(e.message))
  );

  // Add Simulator Modal
  menuAddBtn.addEventListener("click", async () => {
    closeAllMenus();
    createModal.classList.remove("hidden");
    createNameInput.value = "";
    createTypeSelect.innerHTML = `<option>Loading…</option>`;
    createRuntimeSelect.innerHTML = `<option>Loading…</option>`;
    try {
      const opts = await apiFetch("api/create-options");
      createTypeSelect.innerHTML = "";
      for (const dt of (opts.deviceTypes || []).slice().reverse()) {
        const o = document.createElement("option");
        o.value = dt.identifier;
        o.textContent = dt.name;
        createTypeSelect.appendChild(o);
      }
      createRuntimeSelect.innerHTML = "";
      for (const rt of (opts.runtimes || []).slice().reverse()) {
        const o = document.createElement("option");
        o.value = rt.identifier;
        o.textContent = rt.name;
        createRuntimeSelect.appendChild(o);
      }
      if (createTypeSelect.options[0]) createNameInput.placeholder = createTypeSelect.options[0].textContent;
    } catch (err) {
      showToast(err.message);
      createModal.classList.add("hidden");
    }
  });

  createCancelBtn.addEventListener("click", () => createModal.classList.add("hidden"));
  createModal.addEventListener("click", (e) => { if (e.target === createModal) createModal.classList.add("hidden"); });

  createConfirmBtn.addEventListener("click", async () => {
    const deviceTypeId = createTypeSelect.value;
    const runtimeId = createRuntimeSelect.value;
    const fallbackName = createTypeSelect.selectedOptions[0]?.textContent || "iPhone";
    const name = createNameInput.value.trim() || fallbackName;
    createConfirmBtn.disabled = true;
    createConfirmBtn.textContent = "Creating…";
    try {
      const res = await apiFetch("api/create", { method: "POST", body: JSON.stringify({ name, deviceTypeId, runtimeId }) });
      createModal.classList.add("hidden");
      await refreshDevices({ autoAttachBooted: false });
      await attachSimulator(res.udid);
      showToast(`Created ${name}`);
    } catch (err) {
      showToast(err.message, 4000);
    } finally {
      createConfirmBtn.disabled = false;
      createConfirmBtn.textContent = "Create & Boot";
    }
  });

  // Bootstrapping
  refreshDevices({ autoAttachBooted: true });
})();
