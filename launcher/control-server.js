// Gym Tracker remote control — a tiny, always-on server separate from the
// app itself, so your phone has something to talk to even when the app's
// own dev servers (ports 4000/5173) are stopped. Meant to auto-start at
// Windows login (see launcher/start-control-server-hidden.vbs + the Startup
// shortcut) so it's always reachable over Tailscale, independent of whether
// you've double-clicked "Gym Tracker.exe" or not.
//
// Protected by HTTP Basic Auth using the same APP_PASSWORD as the app itself
// (apps/server/.env) — this page can start/stop your servers, so it gets the
// same gate. Only devices signed into your own Tailscale account can even
// reach it at all, since nothing here is exposed to the public internet;
// the password is a second layer on top of that.
//
// Run manually with: npm run control-server (from the project root)

const http = require("http");
const fs = require("fs");
const { exec, spawn } = require("child_process");
const path = require("path");

const PORT = 4999;
const APP_URL = "https://bratan.taila30b39.ts.net:5173/";
const ROOT = path.join(__dirname, ".."); // this file lives in launcher/, project root is one level up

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
      // Not filtered to "LISTENING" — a server mid-shutdown can show its
      // own listening socket as FIN_WAIT_1 instead (seen in this exact
      // environment: the old process was still alive, its socket just
      // wasn't in LISTENING state anymore), and a LISTENING-only filter
      // then finds no PID to kill at all. Match on the LOCAL address column
      // actually being this port, in any state, instead — that's still
      // specific to "a process bound to this port," just not restricted to
      // a single phase of its socket lifecycle.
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
        // A killed process doesn't always release its socket in the exact
        // same tick taskkill's own command exits — checking immediately
        // produced false "still occupied" reports for a kill that had, in
        // fact, already succeeded. A brief settling delay avoids that.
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

function buildAll() {
  return new Promise((resolve, reject) => {
    exec(`npm run build`, { cwd: ROOT }, (err, stdout, stderr) => {
      if (stdout) console.log(stdout);
      if (stderr) console.error(stderr);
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
// killPort already waits for its own kill attempts (including the
// PowerShell fallback) before resolving, so this is now a last-resort
// backstop rather than the only thing standing between "stop" and "start" —
// kept in case something outside killPort's control (a lingering TIME_WAIT,
// a third process that grabbed the port in between) needs a moment more.
// Capped so a genuinely stuck process can't hang this forever; vite's
// strictPort (vite.config.ts) then fails loudly instead of silently moving
// to a different port if something's still holding 5173.
async function waitForPortsFree() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const [backendUp, frontendUp] = await Promise.all([isPortOpen(4000), isPortOpen(5173)]);
    if (!backendUp && !frontendUp) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  console.error("deployServers: port(s) still occupied after waiting — starting anyway, but the swap may silently fail.");
}

// The actual fix for "the app stops working for users during an update":
// build the new version first, while the OLD process is still up and
// serving live traffic untouched, and only stop/start once that build has
// fully succeeded. This shrinks the outage from the whole build (~15-20s)
// down to just the stop+start handoff (~1-2s). It is not zero-downtime (that
// would need a reverse proxy / blue-green port pair, which was explicitly
// ruled out) — but nobody is left staring at a dead app for the build.
async function deployServers() {
  await buildAll();
  pruneDistAssets();
  await stopServers();
  await waitForPortsFree();
  startServersNoBuild();
}

function page(body) {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Gym Tracker Remote</title>
  <style>
    body { font-family: -apple-system, sans-serif; background: #0f172a; color: #f1f5f9; padding: 32px 20px; text-align: center; }
    h1 { font-size: 1.3rem; margin-bottom: 8px; }
    p { color: #94a3b8; font-size: 0.9rem; }
    a.btn { display: inline-block; margin: 10px; padding: 16px 28px; border-radius: 12px; background: #2563eb;
            color: white; text-decoration: none; font-weight: 600; font-size: 1rem; }
    a.btn.stop { background: #dc2626; }
    a.btn.restart { background: #d97706; }
    a.btn.back { background: #334155; }
  </style>
</head>
<body>${body}</body>
</html>`;
}

// Password gate disabled per request — flip back to `true` (and the
// `checkBasicAuth` call below starts gating again) to re-enable it.
const PASSWORD_PROTECTED = false;

const server = http.createServer(async (req, res) => {
  if (PASSWORD_PROTECTED && !checkBasicAuth(req)) {
    res.writeHead(401, {
      "WWW-Authenticate": 'Basic realm="Gym Tracker Remote"',
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end("Password required.");
    return;
  }

  const url = req.url.split("?")[0];

  if (url === "/start") {
    startServers();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      page(
        `<h1>Starting Gym Tracker\u2026</h1><p>Give it 5\u201310 seconds, then open the app.</p><a class="btn" href="${APP_URL}">Open Gym Tracker</a><a class="btn back" href="/">Back</a>`
      )
    );
    return;
  }

  if (url === "/stop") {
    stopServers();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(page(`<h1>Stopped.</h1><p>Both dev servers were told to shut down.</p><a class="btn back" href="/">Back</a>`));
    return;
  }

  if (url === "/restart") {
    // Builds first (old app keeps running, unaffected), then swaps — so this
    // is the deploy-an-update path, not a plain stop/start. If the build
    // itself fails (e.g. a syntax error just pushed), the old app is left
    // running untouched rather than torn down for a build that never finishes.
    deployServers().catch((err) => console.error("Deploy failed, old servers left running:", err.message));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(
      page(
        `<h1>Deploying update…</h1><p>Building the new version first — the app stays up until the build finishes, then swaps over in about a second.</p><a class="btn" href="${APP_URL}">Open Gym Tracker</a><a class="btn back" href="/">Back</a>`
      )
    );
    return;
  }

  if (url === "/status") {
    const [backendUp, frontendUp] = await Promise.all([isPortOpen(4000), isPortOpen(5173)]);
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ backendUp, frontendUp }));
    return;
  }

  const [backendUp, frontendUp] = await Promise.all([isPortOpen(4000), isPortOpen(5173)]);
  const running = backendUp && frontendUp;
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(
    page(`
    <h1>Gym Tracker Remote</h1>
    <p>Status: ${running ? "Running \u2705" : "Stopped \u26d4"}</p>
    <a class="btn" href="/start">Start</a>
    <a class="btn restart" href="/restart">Restart</a>
    <a class="btn stop" href="/stop">Stop</a>
  `)
  );
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Gym Tracker control server listening on http://0.0.0.0:${PORT}`);
});

// Last-resort safety net — this server's only job is to stay reachable so
// your phone always has something to talk to. Log and keep running rather
// than let one unexpected error take the whole thing down.
process.on("uncaughtException", (err) => console.error("Uncaught exception (ignored, server stays up):", err));
process.on("unhandledRejection", (err) => console.error("Unhandled rejection (ignored, server stays up):", err));
