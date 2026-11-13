// Gym Tracker control center — a tiny, always-on server separate from the
// app itself, so your phone/desktop has something to talk to even when the
// app's own servers are stopped. Meant to auto-start at Windows login (see
// launcher/start-control-server-hidden.vbs + the Startup shortcut) so it's
// always reachable over Tailscale, independent of whether you've
// double-clicked "Gym Tracker.exe" or not.
//
// Covers BOTH instances from one dashboard: production (ports 4000/5173,
// built from dist/, real users) and dev (ports 4001/5174, dist-dev/, your
// own testing — see launcher/dev-instance.js, whose start/stop/status this
// file reuses directly instead of re-implementing).
//
// Protected by HTTP Basic Auth using the same APP_PASSWORD as the app itself
// (apps/server/.env) — this page can start/stop your servers, so it gets the
// same gate. Only devices signed into your own Tailscale account can even
// reach it at all, since nothing here is exposed to the public internet;
// the password is a second layer on top of that. Currently disabled, see
// PASSWORD_PROTECTED below.
//
// Run manually with: npm run control-server (from the project root)

const http = require("http");
const fs = require("fs");
const { exec, spawn } = require("child_process");
const path = require("path");
const devInstance = require("./dev-instance");

const PORT = 4999;
const APP_URL = "https://bratan.taila30b39.ts.net:5173/";
const ROOT = path.join(__dirname, ".."); // this file lives in launcher/, project root is one level up
const DEPLOY_STATE_PATH = path.join(__dirname, ".deploy-state.json");
const MAX_BUILD_OUTPUT = 20000; // chars kept per instance — a tail, not a full log

// Tiny hand-rolled .env reader — avoids depending on the `dotenv` package
// resolving correctly from this folder (launcher/ isn't its own npm
// workspace), and this only ever needs one value.
function readAppPassword() {
  try {
    const envPath = path.join(ROOT, "apps", "server", ".env");
    const contents = fs.readFileSync(envPath, "utf-8");
    for (const line of contents.split("\n")) {
      const match = line.match(/^\s*APP_PASSWORD\s*=\s*(.*)\s*$/);
      if (match) return match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch (e) {
    console.error("Could not read APP_PASSWORD from apps/server/.env:", e.message);
  }
  return null;
}

function checkBasicAuth(req) {
  const password = readAppPassword();
  if (!password) return false; // fail closed if misconfigured, not open
  const header = req.headers["authorization"];
  if (!header || !header.startsWith("Basic ")) return false;
  const decoded = Buffer.from(header.slice(6), "base64").toString("utf-8");
  const separatorIndex = decoded.indexOf(":");
  const providedPassword = separatorIndex === -1 ? decoded : decoded.slice(separatorIndex + 1);
  return providedPassword === password;
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const net = require("net");
    const socket = new net.Socket();
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => resolve(false));
    socket.connect(port, "127.0.0.1");
  });
}

// Kills whatever is actually listening on a port, rather than tracking PIDs
// ourselves — robust across this control server itself restarting (e.g. a
// laptop reboot) without losing track of what it started earlier.
//
// Two bugs bit an actual deploy before this was rewritten: (1) this used to
// be fire-and-forget (no returned Promise), so a caller doing
// `killPort(x); await somethingElse()` had no way to actually wait for the
// kill — it just raced on; (2) netstat's own PID column sometimes comes
// back as "0" (unresolvable, seen in this exact environment) instead of the
// real owning PID, which silently excluded it from the taskkill loop below
// with no error — the build would succeed and the "deploy" would report
// success while the old process just kept running untouched. Now this
// actually awaits the taskkill attempt, then double-checks the port is
// free; if it's still occupied (either cause above), it falls back to
// PowerShell's process table, which has resolved real PIDs here even when
// netstat couldn't.
function killPort(port) {
  return new Promise((resolve) => {
    exec(`netstat -ano | findstr :${port}`, (err, stdout) => {
      const pids = new Set(
        (stdout || "")
          .split("\n")
          .map((line) => line.trim().split(/\s+/))
          .filter((cols) => cols[0] === "TCP" && cols[1]?.endsWith(`:${port}`))
          .map((cols) => cols[cols.length - 1])
          .filter((pid) => pid && pid !== "0" && /^\d+$/.test(pid))
      );
      const killByPid = pids.size
        ? Promise.all([...pids].map((pid) => new Promise((r) => exec(`taskkill /PID ${pid} /T /F`, r))))
        : Promise.resolve();
      killByPid.then(async () => {
        await new Promise((r) => setTimeout(r, 300));
        if (await isPortOpen(port)) {
          await new Promise((r) =>
            exec(
              `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }"`,
              r
            )
          );
          await new Promise((r) => setTimeout(r, 300));
          if (await isPortOpen(port)) {
            console.error(`killPort(${port}): port still occupied after both taskkill and PowerShell fallback.`);
          }
        }
        resolve();
      });
    });
  });
}

function startTailscale() {
  const tray = "C:\\Program Files\\Tailscale\\tailscale-ipn.exe";
  exec('tasklist /FI "IMAGENAME eq tailscale-ipn.exe"', (err, stdout) => {
    if (!stdout || !stdout.includes("tailscale-ipn.exe")) {
      const child = spawn(tray, [], { detached: true, stdio: "ignore" });
      child.on("error", (e) => console.error("Failed to start Tailscale:", e.message));
      child.unref();
    }
  });
}

// A spawned child's "error" event (e.g. the command couldn't be found/run)
// throws and kills the whole process if nothing is listening for it — fatal
// for a server whose entire job is to stay reachable. Always attach a
// no-op-but-present handler.
function spawnDetached(command, args) {
  const child = spawn(command, args, { cwd: ROOT, detached: true, stdio: "ignore", shell: true });
  child.on("error", (err) => console.error(`Failed to start "${command} ${args.join(" ")}":`, err.message));
  child.unref();
}

function startServers() {
  startTailscale();
  // Production build + start/preview, not the dev servers — the dev server
  // transforms every file on the fly and has zero minification, which is the
  // actual cause of everyday sluggishness (not "browser vs. app"). This
  // rebuilds from source every start, so editing the code and restarting from
  // the remote/exe always picks up the latest changes.
  spawnDetached("npm.cmd", ["run", "prod:server"]);
  spawnDetached("npm.cmd", ["run", "prod:web"]);
}

// Starts from the already-built dist/ without rebuilding — used only after
// deployServers() has confirmed a fresh build is on disk, so the handoff
// itself is just "kill old process, start new one" instead of also paying
// for a multi-second build with the app offline.
function startServersNoBuild() {
  startTailscale();
  spawnDetached("npm.cmd", ["run", "start:server"]);
  spawnDetached("npm.cmd", ["run", "start:web"]);
}

function stopServers() {
  return Promise.all([killPort(4000), killPort(5173)]);
}

function buildAll(onOutput) {
  return new Promise((resolve, reject) => {
    exec(`npm run build`, { cwd: ROOT }, (err, stdout, stderr) => {
      if (stdout) { console.log(stdout); onOutput?.(stdout); }
      if (stderr) { console.error(stderr); onOutput?.(stderr); }
      if (err) return reject(err);
      resolve();
    });
  });
}

function pruneDistAssets() {
  exec(`node launcher/prune-dist-assets.js`, { cwd: ROOT }, (err, stdout, stderr) => {
    if (stdout) console.log(stdout);
    if (err) console.error("Asset pruning failed (non-fatal):", err.message);
  });
}

// killPort's taskkill runs async (shelled out via exec), so starting again
// already waits for its own kill attempts (including the PowerShell
// fallback) before resolving, so this is now a last-resort backstop rather
// than the only thing standing between "stop" and "start" — kept in case
// something outside killPort's control (a lingering TIME_WAIT, a third
// process that grabbed the port in between) needs a moment more. Capped so
// a genuinely stuck process can't hang this forever; vite's strictPort
// (vite.config.ts) then fails loudly instead of silently moving to a
// different port if something's still holding 5173.
async function waitForPortsFree() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const [backendUp, frontendUp] = await Promise.all([isPortOpen(4000), isPortOpen(5173)]);
    if (!backendUp && !frontendUp) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  console.error("deployServers: port(s) still occupied after waiting — starting anyway, but the swap may silently fail.");
}

function execP(cmd, opts) {
  return new Promise((resolve, reject) => {
    exec(cmd, opts, (err, stdout) => (err ? reject(err) : resolve(stdout.trim())));
  });
}

async function getCurrentCommit() {
  try {
    const [hash, message] = await Promise.all([
      execP(`git rev-parse --short HEAD`, { cwd: ROOT }),
      execP(`git log -1 --format=%s`, { cwd: ROOT }),
    ]);
    return { hash, message };
  } catch {
    return null;
  }
}

function readDeployState() {
  try {
    return JSON.parse(fs.readFileSync(DEPLOY_STATE_PATH, "utf-8"));
  } catch {
    return null;
  }
}

function writeDeployState(state) {
  try {
    fs.writeFileSync(DEPLOY_STATE_PATH, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error("Could not write deploy state:", e.message);
  }
}

// ---- Per-instance build/run tracking, for the dashboard's status panel ----
// `status` is "idle" | "running"; `success` is null while running, then
// true/false once finished — this is what lets the UI show a red "last
// build failed" banner with the actual error output, instead of the old
// behavior of silently leaving the previous version running with zero
// feedback that anything went wrong.
const buildState = {
  prod: { status: "idle", startedAt: null, finishedAt: null, success: null, output: "" },
  dev: { status: "idle", startedAt: null, finishedAt: null, success: null, output: "" },
};

async function runTracked(key, fn) {
  const state = buildState[key];
  state.status = "running";
  state.startedAt = Date.now();
  state.finishedAt = null;
  state.success = null;
  state.output = "";
  const appendOutput = (text) => {
    state.output += text;
    if (state.output.length > MAX_BUILD_OUTPUT) state.output = state.output.slice(-MAX_BUILD_OUTPUT);
  };
  try {
    await fn(appendOutput);
    state.success = true;
  } catch (e) {
    appendOutput(`\nERROR: ${e.message}\n`);
    state.success = false;
  } finally {
    state.status = "idle";
    state.finishedAt = Date.now();
  }
}

// The actual fix for "the app stops working for users during an update":
// build the new version first, while the OLD process is still up and
// serving live traffic untouched, and only stop/start once that build has
// fully succeeded. This shrinks the outage from the whole build (~15-20s)
// down to just the stop+start handoff (~1-2s). It is not zero-downtime (that
// would need a reverse proxy / blue-green port pair, which was explicitly
// ruled out) — but nobody is left staring at a dead app for the build.
async function deployProd() {
  await runTracked("prod", async (onOutput) => {
    await buildAll(onOutput);
    pruneDistAssets();
    await stopServers();
    await waitForPortsFree();
    startServersNoBuild();
    const commit = await getCurrentCommit();
    if (commit) writeDeployState({ ...commit, deployedAt: Date.now() });
  });
}

async function deployDev() {
  await runTracked("dev", async (onOutput) => {
    await devInstance.stop();
    await devInstance.start(onOutput);
  });
}

// ---- Dashboard page ----

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function dashboardPage() {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Gym Tracker Control Center</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, sans-serif; background: #0f172a; color: #f1f5f9; padding: 20px 16px 40px; max-width: 640px; margin: 0 auto; }
    h1 { font-size: 1.3rem; margin: 4px 0 20px; }
    .card { background: #1e293b; border-radius: 16px; padding: 16px; margin-bottom: 16px; }
    .card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: #64748b; flex-shrink: 0; }
    .dot.up { background: #22c55e; }
    .dot.down { background: #ef4444; }
    .title { font-weight: 700; font-size: 1.05rem; flex: 1; }
    .sub { color: #94a3b8; font-size: 0.82rem; margin: 2px 0; }
    .row { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    button { flex: 1; min-width: 86px; padding: 10px 14px; border-radius: 10px; border: none; font-weight: 600; font-size: 0.88rem; color: white; background: #2563eb; cursor: pointer; }
    button.stop { background: #dc2626; }
    button.restart { background: #d97706; }
    button:disabled { opacity: 0.5; cursor: default; }
    a.link { color: #60a5fa; text-decoration: none; font-size: 0.85rem; }
    .badge { display: inline-block; font-size: 0.72rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; margin-left: 6px; }
    .badge.ok { background: #14532d; color: #86efac; }
    .badge.fail { background: #7f1d1d; color: #fca5a5; }
    .badge.running { background: #78350f; color: #fde68a; }
    .badge.behind { background: #78350f; color: #fde68a; }
    pre { background: #0b1220; border-radius: 10px; padding: 10px; font-size: 0.72rem; max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; margin-top: 10px; display: none; }
    pre.show { display: block; }
    .toggle { font-size: 0.78rem; color: #94a3b8; background: none; border: none; padding: 0; margin-top: 8px; text-decoration: underline; flex: none; }
  </style>
</head>
<body>
  <h1>Gym Tracker Control Center</h1>
  <div id="app">Loading…</div>
  <script>
    const state = { prodLogOpen: false, devLogOpen: false };

    function fmtTime(ts) {
      if (!ts) return "never";
      const d = new Date(ts);
      return d.toLocaleString();
    }
    function fmtAgo(ts) {
      if (!ts) return "";
      const s = Math.round((Date.now() - ts) / 1000);
      if (s < 60) return s + "s ago";
      if (s < 3600) return Math.round(s / 60) + "m ago";
      return Math.round(s / 3600) + "h ago";
    }

    function instanceCard(key, label, data, currentCommit) {
      const up = data.backendUp && data.frontendUp;
      const partial = (data.backendUp || data.frontendUp) && !up;
      const dotClass = up ? "up" : partial ? "" : "down";
      const statusText = up ? "Running" : partial ? "Partially up (check logs)" : "Stopped";
      const build = data.build;
      let badge = "";
      if (build.status === "running") badge = '<span class="badge running">Building…</span>';
      else if (build.success === true) badge = '<span class="badge ok">Last build OK</span>';
      else if (build.success === false) badge = '<span class="badge fail">Last build FAILED</span>';

      let behindBadge = "";
      if (key === "prod" && data.deployedCommit && currentCommit && data.deployedCommit.hash !== currentCommit.hash) {
        behindBadge = '<span class="badge behind">Behind latest commit</span>';
      }

      let commitLine = "";
      if (key === "prod") {
        commitLine = data.deployedCommit
          ? '<div class="sub">Deployed: ' + data.deployedCommit.hash + ' — ' + escapeHtml(data.deployedCommit.message) + ' (' + fmtAgo(data.deployedCommit.deployedAt) + ')' + behindBadge + '</div>'
          : '<div class="sub">Deployed commit unknown (deploy once via this dashboard to start tracking)</div>';
      }

      const logOpen = key === "prod" ? state.prodLogOpen : state.devLogOpen;
      const logText = build.output || (build.status === "idle" ? "No build run yet this session." : "");

      return '' +
        '<div class="card">' +
          '<div class="card-head"><span class="dot ' + dotClass + '"></span><span class="title">' + label + '</span>' + badge + '</div>' +
          '<div class="sub">Backend :' + (key === "prod" ? 4000 : 4001) + ' ' + (data.backendUp ? "up" : "down") + ' · Frontend :' + (key === "prod" ? 5173 : 5174) + ' ' + (data.frontendUp ? "up" : "down") + '</div>' +
          '<div class="sub">Status: ' + statusText + '</div>' +
          commitLine +
          (build.finishedAt ? '<div class="sub">Last action finished ' + fmtAgo(build.finishedAt) + '</div>' : '') +
          '<div class="row">' +
            '<button onclick="act(\\'' + key + '\\',\\'start\\')">Start</button>' +
            '<button class="restart" onclick="act(\\'' + key + '\\',\\'restart\\')">' + (key === "prod" ? "Deploy" : "Rebuild") + '</button>' +
            '<button class="stop" onclick="act(\\'' + key + '\\',\\'stop\\')">Stop</button>' +
          '</div>' +
          '<button class="toggle" onclick="toggleLog(\\'' + key + '\\')">' + (logOpen ? "Hide" : "Show") + ' build output</button>' +
          '<pre class="' + (logOpen ? "show" : "") + '">' + escapeHtml(logText) + '</pre>' +
        '</div>';
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    }

    async function refresh() {
      try {
        const res = await fetch("/api/status");
        const data = await res.json();
        const el = document.getElementById("app");
        el.innerHTML =
          instanceCard("prod", "Production", data.prod, data.currentCommit) +
          instanceCard("dev", "Dev", data.dev, data.currentCommit) +
          '<p class="sub">Current working-tree commit: ' + (data.currentCommit ? data.currentCommit.hash + ' — ' + escapeHtml(data.currentCommit.message) : "unknown") + '</p>' +
          '<p><a class="link" href="${APP_URL}">Open production app →</a></p>';
      } catch (e) {
        document.getElementById("app").innerHTML = '<p class="sub">Could not reach control server: ' + e.message + '</p>';
      }
    }

    function toggleLog(key) {
      if (key === "prod") state.prodLogOpen = !state.prodLogOpen;
      else state.devLogOpen = !state.devLogOpen;
      refresh();
    }

    async function act(key, action) {
      await fetch("/api/" + key + "/" + action, { method: "POST" });
      refresh();
    }

    refresh();
    setInterval(refresh, 4000);
  </script>
</body>
</html>`;
}

// Password gate disabled per request — flip back to `true` (and the
// `checkBasicAuth` call below starts gating again) to re-enable it.
const PASSWORD_PROTECTED = false;

const server = http.createServer(async (req, res) => {
  if (PASSWORD_PROTECTED && !checkBasicAuth(req)) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="Gym Tracker Control Center"',
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end("Password required.");
    return;
  }

  const url = req.url.split("?")[0];

  // ---- JSON API used by the dashboard's own JS ----
  if (url === "/api/status") {
    const [prodBackend, prodFrontend, dev, currentCommit] = await Promise.all([
      isPortOpen(4000),
      isPortOpen(5173),
      devInstance.status(),
      getCurrentCommit(),
    ]);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        prod: { backendUp: prodBackend, frontendUp: prodFrontend, build: buildState.prod, deployedCommit: readDeployState() },
        dev: { backendUp: dev.backendUp, frontendUp: dev.frontendUp, build: buildState.dev },
        currentCommit,
      })
    );
    return;
  }

  if (url === "/api/prod/start") {
    startServers();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/prod/stop") {
    await stopServers();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/prod/restart") {
    deployProd().catch((err) => console.error("Prod deploy failed:", err.message));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/dev/start") {
    runTracked("dev", (onOutput) => devInstance.start(onOutput)).catch((err) => console.error("Dev start failed:", err.message));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/dev/stop") {
    await devInstance.stop();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/dev/restart") {
    deployDev().catch((err) => console.error("Dev rebuild failed:", err.message));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // ---- Legacy plain-link routes — kept so any existing bookmark/shortcut
  // to /start, /stop, /restart (production only) still works unchanged. ----
  if (url === "/start") {
    startServers();
    res.writeHead(302, { Location: "/" });
    res.end();
    return;
  }
  if (url === "/stop") {
    stopServers();
    res.writeHead(302, { Location: "/" });
    res.end();
    return;
  }
  if (url === "/restart") {
    deployProd().catch((err) => console.error("Deploy failed, old servers left running:", err.message));
    res.writeHead(302, { Location: "/" });
    res.end();
    return;
  }
  if (url === "/status") {
    const [backendUp, frontendUp] = await Promise.all([isPortOpen(4000), isPortOpen(5173)]);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ backendUp, frontendUp }));
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(dashboardPage());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Gym Tracker control server listening on http://0.0.0.0:${PORT}`);
});

// Last-resort safety net — this server's only job is to stay reachable so
// your phone always has something to talk to. Log and keep running rather
// than let one unexpected error take the whole thing down.
process.on("uncaughtException", (err) => console.error("Uncaught exception (ignored, server stays up):", err));
process.on("unhandledRejection", (err) => console.error("Unhandled rejection (ignored, server stays up):", err));
