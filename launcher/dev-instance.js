// Local-only CLI for the dev instance — no phone/remote control for this one
// (unlike launcher/control-server.js, which handles production). Same app,
// separate everything: port 4001/5174 instead of 4000/5173, database
// gymtracker_dev instead of gymtracker, uploads-dev folder instead of
// uploads, and its own dist-dev build output so building dev never
// overwrites whatever's currently deployed to production.
//
// Run via: npm run devinstance:start / npm run devinstance:stop / npm run devinstance:status

const { exec, spawn } = require("child_process");
const net = require("net");
const path = require("path");
const fs = require("fs");

const ROOT = path.join(__dirname, "..");
const SERVER_PORT = 4001;
const WEB_PORT = 5174;

// Same helper as control-server.js's own readEnvVar — reads a value
// straight off disk instead of trusting process.env, which is exactly the
// thing that's unsafe to trust here (see the DATABASE_URL comment below).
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

// netstat's PID column can come back as "0" (unresolvable) for a socket
// this process doesn't have the rights to inspect — seen in this exact
// environment, and it silently drops that PID from the taskkill loop below
// with no error, leaving the old process running untouched while the
// caller thinks the kill succeeded. If the port's still open after the
// taskkill attempt, fall back to PowerShell's process table, which has
// resolved real PIDs here even when netstat couldn't (same fix as
// control-server.js's killPort — see its longer comment for the full story).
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

function spawnDetached(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, detached: true, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  child.on("error", (err) => console.error(`Failed to start "${command} ${args.join(" ")}":`, err.message));
  child.unref();
  return child;
}

// `onOutput(text)` is optional — called with every chunk of build stdout/
// stderr as it happens, so a caller (control-server.js's dashboard) can
// stream/capture it instead of only seeing it after the fact via the
// returned promise's rejection. The CLI path below just logs to its own
// stdout, same as before this was extracted for reuse.
async function start(onOutput) {
  const log = (text) => {
    process.stdout.write(text);
    onOutput?.(text);
  };

  // A prior dev instance left running on these ports would otherwise keep
  // answering requests with its OLD code while the new build's server
  // silently fails to bind (EADDRINUSE) and dies — the caller sees a
  // "successful" start (the port is open) but is actually still talking to
  // the stale process. Always clear the ports first, same as prod's deploy.
  const [backendUp, frontendUp] = await Promise.all([isPortOpen(SERVER_PORT), isPortOpen(WEB_PORT)]);
  if (backendUp || frontendUp) {
    log(`Stopping existing dev instance before rebuilding ...\n`);
    await Promise.all([killPort(SERVER_PORT), killPort(WEB_PORT)]);
  }

  log(`Building dev instance (separate from production's dist/) ...\n`);
  // Builds synchronously (waits for completion) so the app never starts
  // against a half-built dist-dev — unlike production's reduced-downtime
  // deploy, there's no live traffic on these ports to protect from a
  // multi-second build window.
  await new Promise((resolve, reject) => {
    exec(`npm run build --workspace=packages/shared`, { cwd: ROOT }, (err, stdout, stderr) => {
      if (stdout) log(stdout);
      if (stderr) log(stderr);
      if (err) return reject(err);
      resolve();
    });
  });
  await new Promise((resolve, reject) => {
    // --outDir is resolved relative to cwd when passed on the CLI, so this
    // must run from apps/server (not the repo root) for "dist-dev" to land
    // at apps/server/dist-dev rather than a stray dist-dev at the repo root.
    exec(`npx tsc --outDir dist-dev`, { cwd: path.join(ROOT, "apps", "server") }, (err, stdout, stderr) => {
      if (stdout) log(stdout);
      if (stderr) log(stderr);
      if (err) return reject(err);
      resolve();
    });
  });
  await new Promise((resolve, reject) => {
    exec(`npx vite build`, { cwd: path.join(ROOT, "apps", "web"), env: { ...process.env, BUILD_OUT_DIR: "dist-dev" } }, (err, stdout, stderr) => {
      if (stdout) log(stdout);
      if (stderr) log(stderr);
      if (err) return reject(err);
      resolve();
    });
  });

  log(`Starting dev instance — server on :${SERVER_PORT}, web on :${WEB_PORT} ...\n`);
  // PORT and DATABASE_URL are both pinned explicitly here, not left to
  // .env.development alone — spawnDetached merges this process's own full
  // env into the child's, and dotenv.config() (called inside
  // dist-dev/index.js) never overrides an already-set env var. PORT=4000
  // leaking through once already caused the dev backend to crash with
  // EADDRINUSE trying to bind prod's port. The same leak silently pointed
  // the dev backend at *prod's* DATABASE_URL instead of gymtracker_dev for
  // an unknown stretch — no crash, since both are valid Postgres URLs, just
  // every admin action in "dev" was actually reading/writing production's
  // database the whole time. Reading dev's own value straight from
  // .env.development here and forcing it into the child's env closes off
  // that inheritance path the same way PORT's fix already did.
  spawnDetached("node", ["dist-dev/index.js"], path.join(ROOT, "apps", "server"), {
    APP_ENV: "development",
    PORT: String(SERVER_PORT),
    DATABASE_URL: readEnvVar(path.join(ROOT, "apps", "server", ".env.development"), "DATABASE_URL"),
  });
  spawnDetached("npx", ["vite", "preview"], path.join(ROOT, "apps", "web"), {
    WEB_PORT: String(WEB_PORT),
    API_PORT: String(SERVER_PORT),
    BUILD_OUT_DIR: "dist-dev",
  });
  log(`\nDev instance starting. Give it a few seconds, then check status.\n`);
}

async function stop() {
  await Promise.all([killPort(SERVER_PORT), killPort(WEB_PORT)]);
  console.log("Dev instance stopped.");
}

async function status() {
  const [backendUp, frontendUp] = await Promise.all([isPortOpen(SERVER_PORT), isPortOpen(WEB_PORT)]);
  return { backendUp, frontendUp };
}

module.exports = { start, stop, status, SERVER_PORT, WEB_PORT };

// Only run as a CLI when invoked directly (`node launcher/dev-instance.js
// ...`) — not when control-server.js requires() this file to reuse the
// same start/stop/status logic for the dashboard.
if (require.main === module) {
  const command = process.argv[2];
  if (command === "start") start().catch((e) => { console.error(e); process.exit(1); });
  else if (command === "stop") stop();
  else if (command === "status") status().then((s) => console.log(JSON.stringify(s, null, 2)));
  else {
    console.error("Usage: node launcher/dev-instance.js <start|stop|status>");
    process.exit(1);
  }
}

