// vite.config.ts sets emptyOutDir: false so a tab that loaded the previous
// deploy's index.html can keep fetching its (now-orphaned) hashed chunk
// files instead of 404ing mid-session — but that means apps/web/dist/assets
// grows by one build's worth of files every deploy forever if nothing ever
// cleans it up. This deletes orphaned asset files once they're old enough
// that nobody could plausibly still have that build open (default 2 days),
// run as part of launcher/control-server.js's /deploy flow after each build.
//
// Run manually with: node launcher/prune-dist-assets.js

const fs = require("fs");
const path = require("path");

const ASSETS_DIR = path.join(__dirname, "..", "apps", "web", "dist", "assets");
const MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

function prune() {
  if (!fs.existsSync(ASSETS_DIR)) return;
  const now = Date.now();
  let removed = 0;
  for (const name of fs.readdirSync(ASSETS_DIR)) {
    const filePath = path.join(ASSETS_DIR, name);
    const stat = fs.statSync(filePath);
    if (now - stat.mtimeMs > MAX_AGE_MS) {
      fs.unlinkSync(filePath);
      removed++;
    }
  }
  if (removed > 0) console.log(`Pruned ${removed} old asset file(s) from ${ASSETS_DIR}`);
}

prune();
