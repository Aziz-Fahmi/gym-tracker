// Refreshes the dev database (gymtracker_dev) with a full copy of the
// production database (gymtracker) — schema + data, database only (no
// uploaded media files, per request). Dev's existing data is fully replaced
// every time this runs; never touches the production database itself
// (dump is read-only against prod).
//
// PushSubscription rows are deliberately excluded from the copy — those are
// real browser/phone push endpoints. Carrying them into dev means dev's
// server (rest-timer-end alerts, etc.) fires real pushes to your actual
// devices, indistinguishable from a production notification even though
// nothing is open there. Dev ends up with an empty PushSubscription table
// (table/schema still restored, just no rows), which is correct — any
// device that wants dev push notifications needs to re-subscribe against
// the dev origin itself, a real (and separate) subscription.
//
// Run via: npm run devinstance:refresh-db

const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const PG_BIN = "C:\\Program Files\\PostgreSQL\\17\\bin";
const PG_DUMP = path.join(PG_BIN, "pg_dump.exe");
const PG_RESTORE = path.join(PG_BIN, "pg_restore.exe");

// Credentials come from the same .env files the app itself reads, rather
// than being duplicated here — avoids a second place where a DB password
// could go stale or get committed to git in plaintext.
function readDatabaseUrl(envFileName) {
  const envPath = path.join(__dirname, "..", "apps", "server", envFileName);
  const contents = fs.readFileSync(envPath, "utf-8");
  for (const line of contents.split("\n")) {
    const match = line.match(/^\s*DATABASE_URL\s*=\s*(.*)\s*$/);
    if (match) return match[1].trim().replace(/^["']|["']$/g, "");
  }
  throw new Error(`DATABASE_URL not found in ${envPath}`);
}

function parseDatabaseUrl(url) {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: parsed.port || "5432",
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    db: parsed.pathname.replace(/^\//, ""),
  };
}

const PROD = parseDatabaseUrl(readDatabaseUrl(".env"));
const DEV = parseDatabaseUrl(readDatabaseUrl(".env.development"));

function run(bin, args, password, label) {
  console.log(`$ ${label}`);
  execFileSync(bin, args, { env: { ...process.env, PGPASSWORD: password }, stdio: "inherit" });
}

function main() {
  if (!fs.existsSync(PG_DUMP) || !fs.existsSync(PG_RESTORE)) {
    console.error(`Postgres tools not found at ${PG_BIN} — update PG_BIN in this script if Postgres is installed elsewhere.`);
    process.exit(1);
  }

  const dumpPath = path.join(os.tmpdir(), `gymtracker-prod-${Date.now()}.dump`);

  console.log(`Dumping production database "${PROD.db}"...`);
  run(
    PG_DUMP,
    [
      "-h", PROD.host, "-p", PROD.port, "-U", PROD.user, "-d", PROD.db, "-Fc", "--no-owner", "--no-privileges",
      "--exclude-table-data=public.\"PushSubscription\"",
      "-f", dumpPath,
    ],
    PROD.password,
    `pg_dump ${PROD.db} -> ${dumpPath}`
  );

  try {
    console.log(`Restoring into dev database "${DEV.db}" (existing dev data will be replaced)...`);
    run(
      PG_RESTORE,
      [
        "-h", DEV.host, "-p", DEV.port, "-U", DEV.user, "-d", DEV.db,
        "--clean", "--if-exists", "--no-owner", "--no-privileges",
        dumpPath,
      ],
      DEV.password,
      `pg_restore -> ${DEV.db}`
    );
  } finally {
    fs.unlinkSync(dumpPath);
  }

  console.log(`\nDone — ${DEV.db} now matches ${PROD.db} as of this run.`);
}

main();
