import http from 'node:http';
import type { Duplex } from 'node:stream';
import type express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

export type FrogServerId =
  | 'default'
  | 'nyc'
  | 'sv'
  | 'stockholm'
  | 'tokyo'
  | 'montreal'
  | 'singapore'
  | 'telaviv';

export type FrogTargetId = 'nowggfun' | 'nowgg';

export interface FrogServerConfig {
  id: FrogServerId;
  label: string;
  relayPath: string;
  directFunUrl?: string;
}

export const FROG_WISP_SERVERS: Record<FrogServerId, FrogServerConfig> = {
  default: { id: 'default', label: 'Dallas, TX (Default)', relayPath: '/tvv4up/' },
  nyc: {
    id: 'nyc',
    label: 'NYC, New York',
    relayPath: '/c0vsgo/',
    directFunUrl: 'https://72.ip.nowgg.fun/apps/a/19900/b.html',
  },
  sv: {
    id: 'sv',
    label: 'Silicon Valley, CA',
    relayPath: '/0t425w/',
    directFunUrl: 'https://50.ip.nowgg.fun/apps/a/19900/b.html',
  },
  stockholm: { id: 'stockholm', label: 'Stockholm, Sweden', relayPath: '/9dyy9e/' },
  tokyo: {
    id: 'tokyo',
    label: 'Tokyo, Japan',
    relayPath: '/fjmrut/',
    directFunUrl: 'https://194.ip.nowgg.fun/apps/a/19900/b.html',
  },
  montreal: { id: 'montreal', label: 'Montreal, Canada', relayPath: '/v1bmez/' },
  singapore: {
    id: 'singapore',
    label: 'Singapore',
    relayPath: '/tt198v/',
    directFunUrl: 'https://185.ip.nowgg.fun/apps/a/19900/b.html',
  },
  telaviv: { id: 'telaviv', label: 'Tel Aviv, Israel', relayPath: '/29pdos/' },
};

export const FROG_TARGETS: Record<FrogTargetId, { id: FrogTargetId; label: string; url: string }> = {
  nowggfun: {
    id: 'nowggfun',
    label: 'nowgg.fun',
    url: 'https://nowgg.fun/apps/a/19900/b.html',
  },
  nowgg: {
    id: 'nowgg',
    label: 'now.gg',
    url: 'https://now.gg/apps/a/19900/b.html',
  },
};

const FROG_ORIGIN = 'https://frogiesarcade.net';
const FROG_WS_ORIGIN = 'wss://frogiesarcade.net';
const FROG_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface RuntimeAssetSpec {
  upstreamPath: string;
  contentType: string;
  swAllowedScope?: string;
}

const RUNTIME_ASSET_SPECS: Record<string, RuntimeAssetSpec> = {
  '/toj9sr/xlsdptsb8u.js': {
    upstreamPath: '/toj9sr/xlsdptsb8u.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/6curt/6g43bmqi.js': {
    upstreamPath: '/6curt/6g43bmqi.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/rxcb2/ma9gw3zy.js': {
    upstreamPath: '/rxcb2/ma9gw3zy.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/m3fhr/gtaaf7kh.mjs': {
    upstreamPath: '/m3fhr/gtaaf7kh.mjs',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/za9eu/9jq8ere3.js': {
    upstreamPath: '/za9eu/9jq8ere3.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/0d69cd/8uo1ah31aj.js': {
    upstreamPath: '/0d69cd/8uo1ah31aj.js',
    contentType: 'application/javascript; charset=utf-8',
  },
  '/gz1yfh/6la4t8nblm.wasm': {
    upstreamPath: '/gz1yfh/6la4t8nblm.wasm',
    contentType: 'application/wasm',
  },
  '/7f5m14/sw.js': {
    upstreamPath: '/l6xsg4.js',
    contentType: 'application/javascript; charset=utf-8',
    swAllowedScope: '/7f5m14/',
  },
};

export function resolveFrogServer(raw: unknown): FrogServerConfig | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(FROG_WISP_SERVERS, key)) return null;
  return FROG_WISP_SERVERS[key as FrogServerId];
}

export function resolveFrogTarget(raw: unknown): { id: FrogTargetId; label: string; url: string } | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(FROG_TARGETS, key)) return null;
  return FROG_TARGETS[key as FrogTargetId];
}

export function getFrogRuntimeAssetSpec(pathname: string): RuntimeAssetSpec | null {
  if (!Object.prototype.hasOwnProperty.call(RUNTIME_ASSET_SPECS, pathname)) return null;
  return RUNTIME_ASSET_SPECS[pathname];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isAllowedSameOriginUpgrade(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || origin.length === 0) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const candidates = new Set<string>();
    const addCsv = (val: unknown) => {
      if (typeof val !== 'string') return;
      for (const part of val.split(',')) {
        const cleaned = part.trim().toLowerCase();
        if (cleaned) candidates.add(cleaned);
      }
    };
    addCsv(req.headers['x-forwarded-host']);
    addCsv(req.headers.host);
    const forwarded = req.headers.forwarded;
    if (typeof forwarded === 'string') {
      const m = forwarded.match(/host="?([^";,\s]+)"?/i);
      if (m && m[1]) candidates.add(m[1].toLowerCase());
    }
    if (candidates.has(originHost)) return true;
    // Allow reverse-proxy/CDN setups (e.g., Bunny.net) that rewrite Host when the browser proves same-origin
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    if (secFetchSite === 'same-origin') return true;
    return false;
  } catch {
    return false;
  }
}

function renderRunnerHtml(server: FrogServerConfig, target: { id: FrogTargetId; label: string; url: string }): string {
  const effectiveTargetUrl =
    target.id === 'nowggfun' && server.directFunUrl ? server.directFunUrl : target.url;
  const fallbackTargetUrl = target.url;
  const serverList = Object.values(FROG_WISP_SERVERS).map((s) => ({ id: s.id, label: s.label }));
  const targetList = Object.values(FROG_TARGETS).map((t) => ({ id: t.id, label: t.label, url: t.url }));

  const configJson = JSON.stringify({
    serverId: server.id,
    serverLabel: server.label,
    relayPath: server.relayPath,
    directRelayOrigin: FROG_WS_ORIGIN,
    targetId: target.id,
    targetUrl: effectiveTargetUrl,
    fallbackTargetUrl,
    servers: serverList,
    targets: targetList,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Roblox · ${escapeHtml(server.label)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #05070b;
      color: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #stage {
      position: fixed;
      inset: 0;
      z-index: 1;
      width: 100%;
      height: 100%;
      background: #000;
      pointer-events: auto;
      touch-action: auto;
    }
    #proxyframe {
      position: relative;
      z-index: 1;
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
      background: #000;
      pointer-events: auto;
      touch-action: auto;
    }
    #loader {
      position: fixed;
      inset: 0;
      z-index: 20;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      padding: 24px;
      background: radial-gradient(circle at top, #11192e 0%, #05070b 70%);
      transition: opacity 0.25s ease;
    }
    #loader.hidden {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }
    .spinner {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      border: 3px solid rgba(99, 102, 241, 0.25);
      border-top-color: #818cf8;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    .title {
      font-size: 15px;
      font-weight: 700;
      color: #fff;
      text-align: center;
    }
    .subtitle {
      font-size: 12px;
      color: #94a3b8;
      text-align: center;
      max-width: 420px;
      line-height: 1.45;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-top: 6px;
    }
    .controls select,
    .controls button {
      height: 34px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(15, 23, 42, 0.85);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .controls button.primary {
      background: #4f46e5;
      border-color: #6366f1;
    }
    .controls button:hover {
      filter: brightness(1.1);
    }
    #error-box {
      display: none;
      margin-top: 6px;
      padding: 10px 14px;
      border-radius: 10px;
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #fca5a5;
      font-size: 12px;
      max-width: 440px;
      text-align: center;
    }
  </style>
</head>
<body>
  <div id="stage">
    <iframe
      id="proxyframe"
      allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write; microphone; xr-spatial-tracking; cross-origin-isolated"
      allowfullscreen
    ></iframe>
  </div>

  <div id="loader">
    <div class="spinner"></div>
    <div class="title" id="status-title">Connecting to ${escapeHtml(server.label)}...</div>
    <div class="subtitle" id="status-sub">
      Initializing Wisp tunnel (${escapeHtml(target.label)} · server: ${escapeHtml(server.id)})
    </div>
    <div class="controls">
      <select id="loader-server" aria-label="Choose relay server"></select>
      <select id="loader-target" aria-label="Choose endpoint"></select>
      <button type="button" id="loader-retry" class="primary">Reconnect</button>
    </div>
    <div id="error-box"></div>
  </div>

  <script>
    (function () {
      var CFG = ${configJson};
      var SW_URL = "/7f5m14/sw.js";
      var SW_SCOPE = "/7f5m14/";
      var LUMENJET_JS = "/toj9sr/xlsdptsb8u.js";
      var CONDUCTOR_JS = "/6curt/6g43bmqi.js";
      var UTILS_JS = "/rxcb2/ma9gw3zy.js";
      var FLUX_MJS = "/m3fhr/gtaaf7kh.mjs";

      var loader = document.getElementById("loader");
      var statusTitle = document.getElementById("status-title");
      var statusSub = document.getElementById("status-sub");
      var errorBox = document.getElementById("error-box");
      var frameEl = document.getElementById("proxyframe");

      function populateSelect(sel, items, selectedId) {
        if (!sel) return;
        sel.innerHTML = "";
        for (var i = 0; i < items.length; i++) {
          var opt = document.createElement("option");
          opt.value = items[i].id;
          opt.textContent = items[i].label;
          if (items[i].id === selectedId) opt.selected = true;
          sel.appendChild(opt);
        }
      }

      populateSelect(document.getElementById("loader-server"), CFG.servers, CFG.serverId);
      populateSelect(document.getElementById("loader-target"), CFG.targets, CFG.targetId);

      function navigateConfig(serverId, targetId) {
        var next = "/7f5m14/play/" + encodeURIComponent(serverId) + "/" + encodeURIComponent(targetId);
        window.location.replace(next);
      }

      document.getElementById("loader-server").addEventListener("change", function (e) {
        navigateConfig(e.target.value, CFG.targetId);
      });
      document.getElementById("loader-target").addEventListener("change", function (e) {
        navigateConfig(CFG.serverId, e.target.value);
      });
      document.getElementById("loader-retry").addEventListener("click", function () {
        navigateConfig(CFG.serverId, CFG.targetId);
      });

      function loadScript(src) {
        return new Promise(function (resolve, reject) {
          var el = document.createElement("script");
          el.src = src;
          el.async = false;
          el.onload = function () { resolve(); };
          el.onerror = function () { reject(new Error("Failed to load " + src)); };
          (document.head || document.documentElement).appendChild(el);
        });
      }

      async function registerSw() {
        if (!navigator.serviceWorker) {
          throw new Error("Service Workers are unavailable in this browser.");
        }
        var reg = await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
        await navigator.serviceWorker.ready;
        if (!navigator.serviceWorker.controller) {
          await new Promise(function (resolve) {
            var timer = setTimeout(resolve, 4000);
            navigator.serviceWorker.addEventListener("controllerchange", function () {
              clearTimeout(timer);
              resolve();
            }, { once: true });
          });
        }
        setInterval(function () {
          var w = navigator.serviceWorker && navigator.serviceWorker.controller;
          if (w) w.postMessage("$keepalive$");
        }, 10000);
        return reg;
      }

      function showError(msg) {
        loader.style.display = "flex";
        loader.classList.remove("hidden");
        statusTitle.textContent = "Server connection failed";
        statusSub.textContent = "Try switching to another server below or reload.";
        errorBox.textContent = msg;
        errorBox.style.display = "block";
      }

      var settled = false;
      var slowTimer = null;
      var hideTimer = null;
      function focusGameFrame() {
        try {
          frameEl.focus();
          if (frameEl.contentWindow) frameEl.contentWindow.focus();
        } catch (e) {}
      }
      function markLoaded() {
        if (settled) return;
        settled = true;
        if (slowTimer) clearTimeout(slowTimer);
        loader.classList.add("hidden");
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(function () {
          if (loader.classList.contains("hidden")) {
            loader.style.display = "none";
          }
        }, 280);
        focusGameFrame();
      }

      function probeWs(url, timeoutMs) {
        return new Promise(function (resolve) {
          var done = false;
          var ws = null;
          function finish(ok) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            try { if (ws) ws.close(); } catch (e) {}
            resolve(ok);
          }
          var timer = setTimeout(function () { finish(false); }, timeoutMs || 2500);
          try {
            ws = new WebSocket(url);
            ws.onopen = function () { finish(true); };
            ws.onerror = function () { finish(false); };
            ws.onclose = function () { finish(false); };
          } catch (e) {
            finish(false);
          }
        });
      }

      async function pickWorkingRelayUrl() {
        var wsProto = location.protocol === "https:" ? "wss" : "ws";
        var sameOriginUrl = wsProto + "://" + location.host + "/api/wisp/" + CFG.serverId + "/";
        var directUrl = CFG.directRelayOrigin + CFG.relayPath;
        var ok = await probeWs(sameOriginUrl, 2500);
        if (ok) return sameOriginUrl;
        return directUrl;
      }

      (async function boot() {
        try {
          await loadScript(LUMENJET_JS);
          await loadScript(CONDUCTOR_JS);
          await loadScript(UTILS_JS);

          var reg = await registerSw();
          var fluxMod = await import(FLUX_MJS);
          var FluxClient = fluxMod.default;
          var relayUrl = await pickWorkingRelayUrl();

          var conductor = new globalThis.$lumenjetConductor.Conductor({
            serviceworker: navigator.serviceWorker.controller || reg.active,
            transport: new FluxClient({ websocket: relayUrl }),
            lumenjetConfig: globalThis.$lumenjet.defaultConfig,
          });
          await conductor.wait();

          var utils = globalThis.$lumenjetUtils;
          var quietAlertsPlugin = new utils.ManagedPlugin("studymath-quiet-alerts", []);
          quietAlertsPlugin.install = function (frame) {
            quietAlertsPlugin.tap(frame.hooks.init.post, function (ctx) {
              try {
                if (ctx && ctx.window) {
                  ctx.window.alert = function (msg) {
                    console.warn("[proxy alert suppressed]", msg);
                  };
                  var passiveFocus = function () {
                    try {
                      ctx.window.focus();
                    } catch (e) {}
                  };
                  ctx.window.addEventListener("pointerdown", passiveFocus, { capture: true, passive: true });
                  ctx.window.addEventListener("touchstart", passiveFocus, { capture: true, passive: true });
                }
              } catch (e) {}
            });
          };

          var plugins = [
            new utils.HttpCachePlugin(),
            new utils.UrlWatcherPlugin(function () {
              markLoaded();
            }),
            quietAlertsPlugin,
          ];

          var frame = conductor.createFrame(frameEl, { plugins: plugins });
          frameEl.addEventListener("load", function () {
            markLoaded();
          });
          slowTimer = setTimeout(function () {
            if (!settled) {
              statusTitle.textContent = "Still connecting to " + CFG.serverLabel + "...";
              statusSub.textContent = "If this server is busy, pick another server above.";
            }
          }, 9000);

          var retriedFallback = false;
          var healthTimer = setInterval(function () {
            try {
              var doc = frameEl.contentDocument;
              if (!doc || !doc.body) return;
              var txt = (doc.body.innerText || "").replace(/\s+/g, " ").trim();
              var isConnectErr =
                txt.indexOf("couldn't get file from target") !== -1 ||
                txt.indexOf("proxy refused CONNECT") !== -1 ||
                txt.indexOf("Internal Service Worker Error:") !== -1;
              var isSessionErr =
                txt.indexOf("An unexpected error has occurred") !== -1 ||
                txt.indexOf("No sweat, try out these top-performing games instead") !== -1;

              if (isConnectErr && !retriedFallback && CFG.fallbackTargetUrl && CFG.fallbackTargetUrl !== CFG.targetUrl) {
                retriedFallback = true;
                settled = false;
                loader.style.display = "flex";
                loader.classList.remove("hidden");
                errorBox.style.display = "none";
                statusTitle.textContent = "Retrying " + CFG.serverLabel + "...";
                statusSub.textContent = "Direct node refused connection; falling back to " + CFG.targetId + "...";
                frame.go(CFG.fallbackTargetUrl);
                return;
              }

              if (isConnectErr || isSessionErr) {
                clearInterval(healthTimer);
                var snippet = txt.slice(0, 140);
                showError(
                  "The upstream cloud server (" +
                    CFG.targetId +
                    " via " +
                    CFG.serverLabel +
                    ") returned a session error" +
                    (snippet ? ": " + snippet : ".") +
                    " Try switching servers above or reconnecting."
                );
              }
            } catch (e) {}
          }, 1500);

          frame.go(CFG.targetUrl);
        } catch (err) {
          showError(err && err.message ? err.message : String(err));
        }
      })();
    })();
  </script>
</body>
</html>`;
}

export function attachFrogRuntimeRoutes(app: express.Application): void {
  const assetCache = new Map<string, { buf: Buffer; contentType: string; swAllowedScope?: string }>();
  const inflight = new Map<string, Promise<{ buf: Buffer; contentType: string; swAllowedScope?: string }>>();

  async function loadRuntimeAsset(
    pathname: string,
    spec: RuntimeAssetSpec
  ): Promise<{ buf: Buffer; contentType: string; swAllowedScope?: string }> {
    const hit = assetCache.get(pathname);
    if (hit) return hit;

    const existing = inflight.get(pathname);
    if (existing) return existing;

    const promise = (async () => {
      const upstreamUrl = `${FROG_ORIGIN}${spec.upstreamPath}`;
      const res = await fetch(upstreamUrl, {
        headers: {
          'User-Agent': FROG_UA,
          Referer: `${FROG_ORIGIN}/embed.html`,
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        throw new Error(`Upstream asset ${spec.upstreamPath} returned ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const entry = {
        buf,
        contentType: spec.contentType,
        swAllowedScope: spec.swAllowedScope,
      };
      assetCache.set(pathname, entry);
      return entry;
    })().finally(() => {
      inflight.delete(pathname);
    });

    inflight.set(pathname, promise);
    return promise;
  }

  const sendRunnerHtml = (req: express.Request, res: express.Response) => {
    const rawServer = req.params.server ?? req.query.server ?? 'default';
    const rawTarget = req.params.target ?? req.query.target ?? 'nowggfun';
    const server = resolveFrogServer(rawServer);
    const target = resolveFrogTarget(rawTarget);
    if (!server || !target) {
      res.status(400).json({ error: 'Invalid server or target parameter' });
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(renderRunnerHtml(server, target));
  };

  app.get('/7f5m14/play', sendRunnerHtml);
  app.get('/7f5m14/play/:server', sendRunnerHtml);
  app.get('/7f5m14/play/:server/:target', sendRunnerHtml);

  const handleRuntimeAsset = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const spec = getFrogRuntimeAssetSpec(req.path);
    if (!spec) {
      next();
      return;
    }
    try {
      const asset = await loadRuntimeAsset(req.path, spec);
      res.setHeader('Content-Type', asset.contentType);
      res.setHeader('Cache-Control', asset.swAllowedScope ? 'no-cache, must-revalidate' : 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      if (asset.swAllowedScope) {
        res.setHeader('Service-Worker-Allowed', asset.swAllowedScope);
      }
      res.send(asset.buf);
    } catch {
      res.status(502).send('Failed to load proxy runtime asset');
    }
  };

  for (const routePath of Object.keys(RUNTIME_ASSET_SPECS)) {
    app.get(routePath, handleRuntimeAsset);
  }
}

export function attachFrogWispBridge(httpServer: http.Server): { close: () => void } {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4 * 1024 * 1024,
  });

  const activeUpstream = new Set<WebSocket>();

  httpServer.on('upgrade', (req: http.IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = (req.url || '/').split('?')[0];
    if (!pathname.startsWith('/api/wisp/')) return;

    const rest = pathname.slice('/api/wisp/'.length).replace(/\/+$/, '');
    const server = resolveFrogServer(rest);
    if (!server) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    if (!isAllowedSameOriginUpgrade(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (clientWs) => {
      const upstreamUrl = `${FROG_WS_ORIGIN}${server.relayPath}`;
      const pendingFrames: Array<{ data: Buffer | ArrayBuffer | Buffer[]; isBinary: boolean }> = [];
      let upstreamOpen = false;
      let closed = false;

      const upstreamWs = new WebSocket(upstreamUrl, {
        headers: {
          Origin: FROG_ORIGIN,
          'User-Agent': FROG_UA,
        },
        handshakeTimeout: 15_000,
      });
      activeUpstream.add(upstreamWs);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        pendingFrames.length = 0;
        activeUpstream.delete(upstreamWs);
        try {
          if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
            clientWs.close();
          }
        } catch {
          // ignore
        }
        try {
          if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
            upstreamWs.close();
          }
        } catch {
          // ignore
        }
      };

      upstreamWs.on('open', () => {
        upstreamOpen = true;
        while (pendingFrames.length > 0 && upstreamWs.readyState === WebSocket.OPEN) {
          const item = pendingFrames.shift();
          if (!item) break;
          upstreamWs.send(item.data, { binary: item.isBinary });
        }
      });

      upstreamWs.on('message', (data, isBinary) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data, { binary: isBinary });
        }
      });

      clientWs.on('message', (data, isBinary) => {
        if (upstreamOpen && upstreamWs.readyState === WebSocket.OPEN) {
          upstreamWs.send(data, { binary: isBinary });
        } else if (!closed && pendingFrames.length < 128) {
          pendingFrames.push({ data, isBinary });
        }
      });

      upstreamWs.on('close', cleanup);
      upstreamWs.on('error', cleanup);
      clientWs.on('close', cleanup);
      clientWs.on('error', cleanup);
    });
  });

  return {
    close: () => {
      for (const u of activeUpstream) {
        try {
          u.close();
        } catch {
          // ignore
        }
      }
      activeUpstream.clear();
      try {
        wss.close();
      } catch {
        // ignore
      }
    },
  };
}
