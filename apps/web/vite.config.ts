import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tailscale-issued cert for this machine's own MagicDNS name (see
// TAILSCALE_APP_HOST in apps/server/.env) — PWA install only works over a
// secure origin (HTTPS or localhost), so plain HTTP over the Tailscale IP was
// never going to show an install prompt on the phone.
// Generated via `tailscale cert`; falls back to plain HTTP if the files aren't
// there yet (e.g. on a machine where the cert hasn't been issued).
const certPath = path.resolve(__dirname, "../../launcher/tls-cert.pem");
const keyPath = path.resolve(__dirname, "../../launcher/tls-key.pem");
const hasCert = fs.existsSync(certPath) && fs.existsSync(keyPath);

// Dev-instance overrides (see launcher/dev-instance.js) — WEB_PORT/API_PORT/
// BUILD_OUT_DIR default to production's values so running `vite`/`vite
// build`/`vite preview` with no env vars set behaves exactly as before.
// The dev instance sets all three so it builds into a separate output
// directory and serves/proxies on separate ports, never touching prod's.
const WEB_PORT = Number(process.env.WEB_PORT ?? 5173);
const API_PORT = Number(process.env.API_PORT ?? 4000);
const OUT_DIR = process.env.BUILD_OUT_DIR ?? "dist";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: OUT_DIR,
    // Normally a build wipes outDir first — but a tab that already loaded
    // the PREVIOUS index.html references the previous build's hashed chunk
    // filenames, and once those are deleted, that tab's next lazy-loaded
    // route 404s and the app visibly breaks until a hard refresh. Keeping
    // old chunks around (pruned separately by launcher/prune-dist-assets.js)
    // means an already-open tab keeps working through a deploy instead of
    // crashing the moment it navigates somewhere new.
    emptyOutDir: false,
    rollupOptions: {
      output: {
        // Day view and Sheet view statically import from each other
        // (PowerSplitSheet pulls AccessorySettingsSheet from PowerSplitBlock)
        // and the in-app switcher bounces between them constantly — force
        // them into one chunk so switching never waits on a second lazy
        // fetch (that race was the remaining cause of the blank-flash on
        // slower connections, e.g. over the Tailscale Funnel).
        manualChunks(id) {
          if (id.includes("/pages/PowerSplitBlock") || id.includes("/pages/PowerSplitSheet")) {
            return "power-split-view";
          }
        },
      },
    },
  },
  server: {
    port: WEB_PORT,
    // Fail loudly if the port's taken instead of silently moving elsewhere —
    // the control server's /status check and your phone's bookmarked URL are
    // both hardcoded to a specific port, so a silent port bump would leave a
    // stale server answering there while the real (new) one sits unreachable
    // on a different port, making every restart look like it worked when it didn't.
    strictPort: true,
    host: true, // bind on 0.0.0.0 so phones/tablets on the same network can reach it
    https: hasCert ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) } : undefined,
    proxy: {
      "/api": `http://localhost:${API_PORT}`,
    },
  },
  // `vite preview` serves the prebuilt `dist/` (minified, bundled, no per-file
  // dev-transform overhead) instead of transforming every module on the fly —
  // this is the actual fix for dev-server sluggishness, not "make it an app".
  // Vite doesn't inherit `server.*` here automatically, so it's repeated
  // explicitly (same port/host/https/proxy, so the phone's bookmarked/
  // installed PWA URL doesn't need to change between dev and preview).
  preview: {
    port: WEB_PORT,
    strictPort: true,
    host: true,
    https: hasCert ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) } : undefined,
    proxy: {
      "/api": `http://localhost:${API_PORT}`,
    },
  },
});
