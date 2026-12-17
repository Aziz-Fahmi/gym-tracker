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
const https = require("https");
const fs = require("fs");
const net = require("net");
const { exec, spawn } = require("child_process");
const path = require("path");
const devInstance = require("./dev-instance");

const PORT = 4999;
const ROOT = path.join(__dirname, ".."); // this file lives in launcher/, project root is one level up
// This machine's own Tailscale MagicDNS name — read from apps/server/.env
// (TAILSCALE_APP_HOST) rather than hardcoded, so a clone of this repo isn't
// shipped pointing at this specific machine's private network address.
const TAILSCALE_APP_HOST = readEnvVar(path.join(ROOT, "apps", "server", ".env"), "TAILSCALE_APP_HOST") || "localhost";
const PROD_APP_URL = `https://${TAILSCALE_APP_HOST}:5173/`;
const DEV_APP_URL = `https://${TAILSCALE_APP_HOST}:5174/`; // same host, dev's own port — vite preview binds 0.0.0.0 same as prod (vite.config.ts), reachable the same way over Tailscale
// Second public entrance to the SAME prod instance (port 5173) — not a third
// environment. Added after Tailscale Funnel's relay had a multi-hour fault on
// 2 of its 3 edge nodes, leaving the app unreachable for non-Tailscale
// visitors (bok, etc.) with no way to tell from this dashboard. Runs via
// launcher/start-cloudflared-hidden.vbs, the same hidden-Startup pattern as
// this control server itself — explicitly NOT the cloudflared Windows
// service, which kept silently resetting its own config.yml to an empty stub
// on every service start and is unsafe to rely on here.
// This machine's own Cloudflare Tunnel domain — read from apps/server/.env
// (CLOUDFLARE_APP_URL) for the same reason as TAILSCALE_APP_HOST above.
const CLOUDFLARE_APP_URL = readEnvVar(path.join(ROOT, "apps", "server", ".env"), "CLOUDFLARE_APP_URL") || "";
const CLOUDFLARE_VBS = path.join(__dirname, "start-cloudflared-hidden.vbs");
const DEPLOY_STATE_PATH = path.join(__dirname, ".deploy-state.json");
const DEV_BUILD_STATE_PATH = path.join(__dirname, ".dev-build-state.json");
const MAX_BUILD_OUTPUT = 20000; // chars kept per instance — a tail, not a full log
const METRICS_REFRESH_MS = 60000; // DB size / uploads folder size / active users are too expensive to recompute on every ~4s dashboard poll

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

// Same shape as readAppPassword, generalized to any .env key — used to grab
// each environment's own DATABASE_URL so the metrics below talk to the
// right database (gymtracker vs gymtracker_dev) regardless of which one
// this process itself happens to be configured for.
function readEnvVar(envPath, varName) {
  try {
    const contents = fs.readFileSync(envPath, "utf-8");
    const pattern = new RegExp(`^\\s*${varName}\\s*=\\s*(.*)\\s*$`);
    for (const line of contents.split("\n")) {
      const match = line.match(pattern);
      if (match) return match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch (e) {
    console.error(`Could not read ${varName} from ${envPath}:`, e.message);
  }
  return null;
}

const PROD_DB_URL = readEnvVar(path.join(ROOT, "apps", "server", ".env"), "DATABASE_URL");
const DEV_DB_URL = readEnvVar(path.join(ROOT, "apps", "server", ".env.development"), "DATABASE_URL");
const PROD_UPLOADS_DIR = path.join(ROOT, "apps", "server", "media", "uploads");
const DEV_UPLOADS_DIR = path.join(ROOT, "apps", "server", "media", "uploads-dev");

// Each environment gets its own PrismaClient pointed at its own database —
// this reads directly from Postgres rather than going through either app's
// own API, so these metrics still work even when an instance's own server
// is stopped (only the database itself needs to be up, which it always is).
function makePrismaClient(url) {
  if (!url) return null;
  try {
    const { PrismaClient } = require("@prisma/client");
    return new PrismaClient({ datasources: { db: { url } } });
  } catch (e) {
    console.error("Could not construct PrismaClient:", e.message);
    return null;
  }
}
const prodPrisma = makePrismaClient(PROD_DB_URL);
const devPrisma = makePrismaClient(DEV_DB_URL);

async function getDbSizeBytes(prisma) {
  if (!prisma) return null;
  try {
    const rows = await prisma.$queryRawUnsafe("SELECT pg_database_size(current_database()) AS size");
    return Number(rows[0].size);
  } catch (e) {
    console.error("getDbSizeBytes failed:", e.message);
    return null;
  }
}

async function getFolderSizeBytes(dirPath) {
  let total = 0;
  async function walk(p) {
    let entries;
    try {
      entries = await fs.promises.readdir(p, { withFileTypes: true });
    } catch {
      return; // folder doesn't exist yet — 0 bytes, not an error
    }
    await Promise.all(
      entries.map(async (entry) => {
        const full = path.join(p, entry.name);
        if (entry.isDirectory()) return walk(full);
        try {
          const stat = await fs.promises.stat(full);
          total += stat.size;
        } catch {
          // file disappeared mid-walk — ignore, not worth failing the whole scan over
        }
      })
    );
  }
  await walk(dirPath);
  return total;
}

// "Active" = logged a completed workout or activity in the last 24h — same
// signal admin.ts's user list already uses for "last active", just rolled
// up into a count instead of a per-user timestamp. There's no session
// table (logins are stateless signed cookies), so this is the closest real
// proxy to "who's actually using it right now" available without adding
// new instrumentation.
async function getActiveUsers24h(prisma) {
  if (!prisma) return null;
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [sessions, activities] = await Promise.all([
      prisma.workoutSession.findMany({ where: { status: "completed", deletedAt: null, date: { gte: since } }, select: { userId: true }, distinct: ["userId"] }),
      prisma.activityLog.findMany({ where: { status: "completed", deletedAt: null, sessionId: null, date: { gte: since } }, select: { userId: true }, distinct: ["userId"] }),
    ]);
    return new Set([...sessions.map((s) => s.userId), ...activities.map((a) => a.userId)]).size;
  } catch (e) {
    console.error("getActiveUsers24h failed:", e.message);
    return null;
  }
}

// TCP connect time to a local port — "network" in the sense that's actually
// meaningful here: is the service responsive, and how fast. Real bandwidth/
// traffic-volume tracking doesn't exist anywhere in this app (would mean
// instrumenting every request) and isn't part of this pass.
function measureLatencyMs(port) {
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    socket.setTimeout(800);
    socket.once("connect", () => {
      const ms = Date.now() - start;
      socket.destroy();
      resolve(ms);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(null);
    });
    socket.once("error", () => resolve(null));
    socket.connect(port, "127.0.0.1");
  });
}

// Refreshed on a slow timer, not on every dashboard poll (~4s) — a DB size
// query and a full uploads-folder walk are too expensive to run that often.
const metricsCache = {
  prod: { dbSizeBytes: null, uploadsSizeBytes: null, activeUsers24h: null, updatedAt: null },
  dev: { dbSizeBytes: null, uploadsSizeBytes: null, activeUsers24h: null, updatedAt: null },
};

async function refreshMetrics(key, prisma, uploadsDir) {
  try {
    const [dbSizeBytes, uploadsSizeBytes, activeUsers24h] = await Promise.all([
      getDbSizeBytes(prisma),
      getFolderSizeBytes(uploadsDir),
      getActiveUsers24h(prisma),
    ]);
    metricsCache[key] = { dbSizeBytes, uploadsSizeBytes, activeUsers24h, updatedAt: Date.now() };
  } catch (e) {
    console.error(`refreshMetrics(${key}) failed:`, e.message);
  }
}

function startMetricsRefreshLoop() {
  const run = () => {
    refreshMetrics("prod", prodPrisma, PROD_UPLOADS_DIR);
    refreshMetrics("dev", devPrisma, DEV_UPLOADS_DIR);
  };
  run();
  setInterval(run, METRICS_REFRESH_MS);
}

function readDevBuildState() {
  try {
    return JSON.parse(fs.readFileSync(DEV_BUILD_STATE_PATH, "utf-8"));
  } catch {
    return null;
  }
}

function writeDevBuildState(state) {
  try {
    fs.writeFileSync(DEV_BUILD_STATE_PATH, JSON.stringify(state, null, 2));
  } catch (e) {
    console.error("Could not write dev build state:", e.message);
  }
}

function isPortOpen(port) {
  return new Promise((resolve) => {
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
  // shell: true on Windows just joins argv into one command-line string with
  // no quoting of its own, so any arg containing a space (every path in this
  // project, since it lives under "Desktop\App Test Cloud") gets split into
  // multiple tokens by cmd.exe. Quote anything with whitespace ourselves.
  const quote = (s) => (/\s/.test(s) ? `"${s}"` : s);
  const child = spawn(quote(command), args.map(quote), { cwd: ROOT, detached: true, stdio: "ignore", shell: true });
  child.on("error", (err) => console.error(`Failed to start "${command} ${args.join(" ")}":`, err.message));
  child.unref();
}

// Real reachability, not just "is the process alive" — a stuck/half-dead
// cloudflared process (see tonight's incident, where the Windows service
// kept running but the tunnel itself wasn't registering) would still show
// as "running" to tasklist. Hits the actual public health endpoint, same
// as a real outside visitor would, with a short timeout since this is
// polled every ~4s by the dashboard.
function checkCloudflareTunnel() {
  if (!CLOUDFLARE_APP_URL) return Promise.resolve({ up: false, latencyMs: null });
  return new Promise((resolve) => {
    const start = Date.now();
    const req = https.get(CLOUDFLARE_APP_URL + "api/health", { timeout: 4000 }, (res) => {
      res.resume(); // drain so the socket can close
      resolve({ up: res.statusCode === 200, latencyMs: Date.now() - start });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve({ up: false, latencyMs: null });
    });
    req.on("error", () => resolve({ up: false, latencyMs: null }));
  });
}

function isCloudflaredProcessRunning() {
  return new Promise((resolve) => {
    exec('tasklist /FI "IMAGENAME eq cloudflared.exe"', (err, stdout) => {
      resolve(!!stdout && stdout.toLowerCase().includes("cloudflared.exe"));
    });
  });
}

// Idempotent, same pattern as startTailscale() above — safe to call from
// anywhere (including automatically) without risking a pile of duplicate
// connector processes.
async function startCloudflareTunnel() {
  if (await isCloudflaredProcessRunning()) return;
  spawnDetached("wscript.exe", [CLOUDFLARE_VBS]);
}

function stopCloudflareTunnel() {
  return new Promise((resolve) => {
    exec(`taskkill /IM cloudflared.exe /F`, () => resolve());
  });
}

async function restartCloudflareTunnel() {
  await stopCloudflareTunnel();
  await new Promise((r) => setTimeout(r, 1000));
  startCloudflareTunnel();
}

function startServers() {
  startTailscale();
  startCloudflareTunnel();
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
  startCloudflareTunnel();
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
    writeDevBuildState({ finishedAt: Date.now() });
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
    :root {
      --color-bg: #0a0a0a;
      --color-surface: #161616;
      --color-text: #f4f4f0;
      --color-neutral-500: #8a8a86;
      --color-neutral-800: #2e2e2c;
      --color-neutral-900: #1e1e1d;
      --neon: #e2ff1a;
      --danger: oklch(0.66 0.2 25);
      --amber: #e8b84b;
      --font-display: "Saira", ui-sans-serif, system-ui, sans-serif;
    }
    * { box-sizing: border-box; }
    body { font-family: var(--font-display); background: var(--color-bg); color: var(--color-text); padding: 20px 16px 40px; max-width: 640px; margin: 0 auto; }
    h1 { font-size: 1.4rem; font-weight: 700; margin: 4px 0 20px; letter-spacing: -0.01em; }
    .card { background: var(--color-surface); border: 1px solid var(--color-neutral-800); border-radius: 20px; padding: 16px; margin-bottom: 16px; }
    .card-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--color-neutral-500); flex-shrink: 0; }
    .dot.up { background: var(--neon); box-shadow: 0 0 8px color-mix(in oklab, var(--neon) 60%, transparent); }
    .dot.down { background: var(--danger); }
    .title { font-weight: 700; font-size: 1.08rem; flex: 1; }
    .sub { color: var(--color-neutral-500); font-size: 0.82rem; margin: 2px 0; }
    .stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 12px 0; }
    .stat { background: var(--color-neutral-900); border-radius: 12px; padding: 8px 6px; display: flex; flex-direction: column; align-items: center; gap: 2px; }
    .stat .val { font-size: 0.86rem; font-weight: 700; }
    .stat .lbl { font-size: 0.66rem; color: var(--color-neutral-500); text-transform: uppercase; letter-spacing: 0.02em; }
    .row { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
    button { flex: 1; min-width: 86px; padding: 11px 14px; border-radius: 12px; border: none; font-weight: 700; font-size: 0.88rem; font-family: inherit; color: var(--color-text); background: var(--color-neutral-800); cursor: pointer; }
    button.restart { background: var(--neon); color: #0a0a0a; }
    button.stop { background: color-mix(in oklab, var(--danger) 85%, black); color: white; }
    button:disabled { opacity: 0.5; cursor: default; }
    a.link { color: var(--neon); text-decoration: none; font-size: 0.82rem; font-weight: 600; }
    a.applink { display: inline-flex; align-items: center; gap: 4px; margin-top: 10px; }
    .badge { display: inline-block; font-size: 0.7rem; font-weight: 700; padding: 2px 8px; border-radius: 999px; margin-left: 6px; }
    .badge.ok { background: color-mix(in oklab, var(--neon) 20%, transparent); color: var(--neon); }
    .badge.fail { background: color-mix(in oklab, var(--danger) 25%, transparent); color: var(--danger); }
    .badge.running { background: color-mix(in oklab, var(--amber) 25%, transparent); color: var(--amber); }
    .badge.behind { background: color-mix(in oklab, var(--amber) 25%, transparent); color: var(--amber); }
    pre { background: #000; border: 1px solid var(--color-neutral-800); border-radius: 12px; padding: 10px; font-size: 0.72rem; max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; margin-top: 10px; display: none; color: var(--color-neutral-500); }
    pre.show { display: block; }
    .toggle { font-size: 0.78rem; color: var(--color-neutral-500); background: none; border: none; padding: 0; margin-top: 8px; text-decoration: underline; flex: none; font-family: inherit; }
    .footer-sub { color: var(--color-neutral-500); font-size: 0.8rem; }
  </style>
</head>
<body>
  <h1>Gym Tracker Control Center</h1>
  <div id="app">Loading…</div>
  <script>
    const state = { prodLogOpen: false, devLogOpen: false };

    function fmtAgo(ts) {
      if (!ts) return "";
      const s = Math.round((Date.now() - ts) / 1000);
      if (s < 60) return s + "s ago";
      if (s < 3600) return Math.round(s / 60) + "m ago";
      if (s < 86400) return Math.round(s / 3600) + "h ago";
      return Math.round(s / 86400) + "d ago";
    }
    function fmtBytes(n) {
      if (n == null) return "—";
      if (n < 1024) return n + " B";
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
      if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " MB";
      return (n / (1024 * 1024 * 1024)).toFixed(2) + " GB";
    }
    function fmtMs(n) {
      return n == null ? "—" : n + "ms";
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

      // "Last update" — prod tracks the deployed commit (hash + message);
      // dev has no commit concept of its own (it's just whatever's on disk
      // when you last hit Rebuild), so it only tracks a timestamp.
      let lastUpdateLine = "";
      if (key === "prod") {
        let behindBadge = "";
        if (data.deployedCommit && currentCommit && data.deployedCommit.hash !== currentCommit.hash) {
          behindBadge = '<span class="badge behind">Behind latest commit</span>';
        }
        lastUpdateLine = data.deployedCommit
          ? '<div class="sub">Last update: ' + data.deployedCommit.hash + ' — ' + escapeHtml(data.deployedCommit.message) + ' (' + fmtAgo(data.deployedCommit.deployedAt) + ')' + behindBadge + '</div>'
          : '<div class="sub">Last update unknown (deploy once via this dashboard to start tracking)</div>';
      } else {
        lastUpdateLine = data.lastBuild
          ? '<div class="sub">Last update: ' + fmtAgo(data.lastBuild.finishedAt) + '</div>'
          : '<div class="sub">Last update unknown (rebuild once via this dashboard to start tracking)</div>';
      }

      const totalStorage = (data.dbSizeBytes ?? 0) + (data.uploadsSizeBytes ?? 0);
      const storageVal = data.dbSizeBytes == null && data.uploadsSizeBytes == null ? "—" : fmtBytes(totalStorage);

      const logOpen = key === "prod" ? state.prodLogOpen : state.devLogOpen;
      const logText = build.output || (build.status === "idle" ? "No build run yet this session." : "");

      return '' +
        '<div class="card">' +
          '<div class="card-head"><span class="dot ' + dotClass + '"></span><span class="title">' + label + '</span>' + badge + '</div>' +
          '<div class="sub">Backend :' + (key === "prod" ? 4000 : 4001) + ' ' + (data.backendUp ? "up" : "down") + ' · Frontend :' + (key === "prod" ? 5173 : 5174) + ' ' + (data.frontendUp ? "up" : "down") + '</div>' +
          '<div class="sub">Status: ' + statusText + '</div>' +
          lastUpdateLine +
          '<div class="stat-grid">' +
            '<div class="stat"><span class="val">' + (data.activeUsers24h ?? "—") + '</span><span class="lbl">Active 24h</span></div>' +
            '<div class="stat"><span class="val">' + storageVal + '</span><span class="lbl">Storage</span></div>' +
            '<div class="stat"><span class="val">' + fmtMs(data.latencyMs) + '</span><span class="lbl">Ping</span></div>' +
          '</div>' +
          '<div class="row">' +
            '<button onclick="act(\\'' + key + '\\',\\'start\\')">Start</button>' +
            '<button class="restart" onclick="act(\\'' + key + '\\',\\'restart\\')">' + (key === "prod" ? "Deploy" : "Rebuild") + '</button>' +
            '<button class="stop" onclick="act(\\'' + key + '\\',\\'stop\\')">Stop</button>' +
          '</div>' +
          '<a class="link applink" href="' + data.appUrl + '" target="_blank">Open ' + label.toLowerCase() + ' app (Tailscale) →</a><br/>' +
          (data.tunnelAppUrl ? '<a class="link applink" href="' + data.tunnelAppUrl + '" target="_blank">Open ' + label.toLowerCase() + ' app (public link) →</a><br/>' : "") +
          '<button class="toggle" onclick="toggleLog(\\'' + key + '\\')">' + (logOpen ? "Hide" : "Show") + ' build output</button>' +
          '<pre class="' + (logOpen ? "show" : "") + '">' + escapeHtml(logText) + '</pre>' +
        '</div>';
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
    }

    // The public entrance bok and other non-Tailscale users actually hit —
    // separate from the Production card above because it's a different
    // failure mode: the prod app itself can be perfectly healthy while this
    // is down (exactly what happened the night this was added — Tailscale
    // Funnel's relay silently broke for outside visitors with nothing on
    // this dashboard to show it).
    function tunnelCard(data) {
      const up = data.reachable;
      const dotClass = up ? "up" : data.processUp ? "" : "down";
      const statusText = up ? "Reachable" : data.processUp ? "Process running, but not reachable — check it" : "Not running";
      return '' +
        '<div class="card">' +
          '<div class="card-head"><span class="dot ' + dotClass + '"></span><span class="title">Public Tunnel</span></div>' +
          '<div class="sub">cloudflared process: ' + (data.processUp ? "up" : "down") + '</div>' +
          '<div class="sub">Status: ' + statusText + (data.latencyMs != null ? ' (' + fmtMs(data.latencyMs) + ')' : '') + '</div>' +
          '<div class="row">' +
            '<button onclick="act(\\'tunnel\\',\\'start\\')">Start</button>' +
            '<button class="restart" onclick="act(\\'tunnel\\',\\'restart\\')">Restart</button>' +
            '<button class="stop" onclick="act(\\'tunnel\\',\\'stop\\')">Stop</button>' +
          '</div>' +
          '<a class="link applink" href="' + data.appUrl + '" target="_blank">Open public link →</a>' +
        '</div>';
    }

    async function refresh() {
      let res;
      try {
        res = await fetch("/api/status");
      } catch (e) {
        // fetch() itself rejecting (never got a response at all) means no
        // network path reached the server — DNS failure, timeout, refused
        // connection, offline, wrong network/VPN. Distinct from a response
        // that came back but wasn't what we expected (handled below).
        document.getElementById("app").innerHTML =
          '<p class="sub">Could not reach the control server at all — no response came back (DNS/timeout/offline, or you\\'re on a network that can\\'t route here, e.g. not on Tailscale). Raw error: ' + escapeHtml(e.message) + '</p>';
        return;
      }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        document.getElementById("app").innerHTML =
          '<p class="sub">Control server responded but with an error — HTTP ' + res.status + '. ' + escapeHtml(body.slice(0, 200)) + '</p>';
        return;
      }
      try {
        const data = await res.json();
        const el = document.getElementById("app");
        el.innerHTML =
          tunnelCard(data.tunnel) +
          instanceCard("prod", "Production", data.prod, data.currentCommit) +
          instanceCard("dev", "Dev", data.dev, data.currentCommit) +
          '<p class="footer-sub">Current working-tree commit: ' + (data.currentCommit ? data.currentCommit.hash + ' — ' + escapeHtml(data.currentCommit.message) : "unknown") + '</p>';
      } catch (e) {
        // Got a 200 but the body wasn't valid JSON — most likely this very
        // dashboard's own HTML came back instead (a stale running process
        // with an unmatched/old route set, or the request hit the wrong
        // port/path). Show what actually came back instead of just the
        // parse exception, since that's the actionable part.
        document.getElementById("app").innerHTML =
          '<p class="sub">Control server returned a 200 but the body wasn\\'t JSON (likely a stale/mismatched server process, or the wrong port) — parse error: ' + escapeHtml(e.message) + '</p>';
      }
    }

    function toggleLog(key) {
      if (key === "prod") state.prodLogOpen = !state.prodLogOpen;
      else state.devLogOpen = !state.devLogOpen;
      refresh();
    }

    async function act(key, action) {
      try {
        const res = await fetch("/api/" + key + "/" + action, { method: "POST" });
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          alert("Action failed — HTTP " + res.status + (body ? ": " + body.slice(0, 200) : ""));
        }
      } catch (e) {
        alert("Could not reach the control server to run that action: " + e.message);
      }
      refresh();
    }

    refresh();
    setInterval(refresh, 4000);
  </script>
</body>
</html>`;
}

// Re-enabled — the control center is being exposed publicly (via a new
// cloudflared ingress hostname) so it's reachable off the Tailscale
// network, so it needs real auth again.
const PASSWORD_PROTECTED = true;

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
    const [prodBackend, prodFrontend, dev, currentCommit, prodLatencyMs, devLatencyMs, tunnelProcessUp, tunnelHealth] = await Promise.all([
      isPortOpen(4000),
      isPortOpen(5173),
      devInstance.status(),
      getCurrentCommit(),
      measureLatencyMs(4000),
      measureLatencyMs(4001),
      isCloudflaredProcessRunning(),
      checkCloudflareTunnel(),
    ]);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        prod: {
          backendUp: prodBackend,
          frontendUp: prodFrontend,
          build: buildState.prod,
          deployedCommit: readDeployState(),
          latencyMs: prodLatencyMs,
          appUrl: PROD_APP_URL,
          tunnelAppUrl: CLOUDFLARE_APP_URL,
          ...metricsCache.prod,
        },
        dev: {
          backendUp: dev.backendUp,
          frontendUp: dev.frontendUp,
          build: buildState.dev,
          lastBuild: readDevBuildState(),
          latencyMs: devLatencyMs,
          appUrl: DEV_APP_URL,
          ...metricsCache.dev,
        },
        tunnel: {
          processUp: tunnelProcessUp,
          reachable: tunnelHealth.up,
          latencyMs: tunnelHealth.latencyMs,
          appUrl: CLOUDFLARE_APP_URL,
        },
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
    runTracked("dev", (onOutput) => devInstance.start(onOutput))
      .then(() => writeDevBuildState({ finishedAt: Date.now() }))
      .catch((err) => console.error("Dev start failed:", err.message));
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

  if (url === "/api/tunnel/start") {
    startCloudflareTunnel();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/tunnel/stop") {
    await stopCloudflareTunnel();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  if (url === "/api/tunnel/restart") {
    restartCloudflareTunnel().catch((err) => console.error("Tunnel restart failed:", err.message));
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

  // An unmatched /api/* path (a typo, or a route this *running* process
  // predates — it's started once at login with no supervisor, so a stale
  // process can easily be missing a newer route) used to fall through to
  // the dashboard's own HTML below with a 200, which the dashboard's own
  // fetch() calls would then fail to JSON.parse — producing a confusing
  // "Unexpected token '<'" instead of a clear 404.
  if (url.startsWith("/api/")) {
    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "Unknown route: " + url }));
    return;
  }

  // no-store so a browser can't keep rendering an old cached dashboard page
  // whose route expectations no longer match whatever process is actually
  // running.
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  res.end(dashboardPage());
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Gym Tracker control server listening on http://0.0.0.0:${PORT}`);
});
startMetricsRefreshLoop();

// Last-resort safety net — this server's only job is to stay reachable so
// your phone always has something to talk to. Log and keep running rather
// than let one unexpected error take the whole thing down.
process.on("uncaughtException", (err) => console.error("Uncaught exception (ignored, server stays up):", err));
process.on("unhandledRejection", (err) => console.error("Unhandled rejection (ignored, server stays up):", err));
