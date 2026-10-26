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

const ROOT = path.join(__dirname, "..");
const SERVER_PORT = 4001;
const WEB_PORT = 5174;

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

function killPort(port) {
  return new Promise((resolve) => {
    exec(`netstat -ano | findstr :${port}`, (err, stdout) => {
      if (!stdout) return resolve();
      const pids = new Set(
        stdout
          .split("\n")
          .filter((line) => line.includes("LISTENING"))
          .map((line) => line.trim().split(/\s+/).pop())
          .filter((pid) => pid && pid !== "0")
      );
      if (pids.size === 0) return resolve();
      Promise.all([...pids].map((pid) => new Promise((r) => exec(`taskkill /PID ${pid} /T /F`, r)))).then(() => resolve());
    });
  });
}

function spawnDetached(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, detached: true, stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  child.on("error", (err) => console.error(`Failed to start "${command} ${args.join(" ")}":`, err.message));
  child.unref();
  return child;
}

async function start() {
  console.log(`Building dev instance (separate from production's dist/) ...`);
  // Builds synchronously (waits for completion) so the app never starts
  // against a half-built dist-dev — unlike production's reduced-downtime
  // deploy, there's no live traffic on these ports to protect from a
  // multi-second build window.
  await new Promise((resolve, reject) => {
    exec(`npm run build --workspace=packages/shared`, { cwd: ROOT }, (err, stdout, stderr) => {
      process.stdout.write(stdout);
      process.stderr.write(stderr);
      if (err) return reject(err);
      resolve();
    });
  });
  await new Promise((resolve, reject) => {
    // --outDir is resolved relative to cwd when passed on the CLI, so this
    // must run from apps/server (not the repo root) for "dist-dev" to land
    // at apps/server/dist-dev rather than a stray dist-dev at the repo root.
    exec(`npx tsc --outDir dist-dev`, { cwd: path.join(ROOT, "apps", "server") }, (err, stdout, stderr) => {
      process.stdout.write(stdout);
      process.stderr.write(stderr);
      if (err) return reject(err);
      resolve();
    });
  });
  await new Promise((resolve, reject) => {
    exec(`npx vite build`, { cwd: path.join(ROOT, "apps", "web"), env: { ...process.env, BUILD_OUT_DIR: "dist-dev" } }, (err, stdout, stderr) => {
      process.stdout.write(stdout);
      process.stderr.write(stderr);
      if (err) return reject(err);
      resolve();
    });
  });

  console.log(`Starting dev instance — server on :${SERVER_PORT}, web on :${WEB_PORT} ...`);
  spawnDetached("node", ["dist-dev/index.js"], path.join(ROOT, "apps", "server"), { APP_ENV: "development" });
  spawnDetached("npx", ["vite", "preview"], path.join(ROOT, "apps", "web"), {
    WEB_PORT: String(WEB_PORT),
    API_PORT: String(SERVER_PORT),
    BUILD_OUT_DIR: "dist-dev",
  });
  console.log(`\nDev instance starting. Give it a few seconds, then check: npm run devinstance:status`);
}

async function stop() {
  await Promise.all([killPort(SERVER_PORT), killPort(WEB_PORT)]);
  console.log("Dev instance stopped.");
}

async function status() {
  const [backendUp, frontendUp] = await Promise.all([isPortOpen(SERVER_PORT), isPortOpen(WEB_PORT)]);
  console.log(JSON.stringify({ backendUp, frontendUp }, null, 2));
}

const command = process.argv[2];
if (command === "start") start().catch((e) => { console.error(e); process.exit(1); });
else if (command === "stop") stop();
else if (command === "status") status();
else {
  console.error("Usage: node launcher/dev-instance.js <start|stop|status>");
  process.exit(1);
}

