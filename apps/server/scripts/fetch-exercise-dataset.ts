// Fetches hasaneyldrm/exercises-dataset into a local cache dir so
// import-exercises.ts has something to read. Not committed (the cache dir is
// gitignored) — run via `npm run setup:exercises`, which chains this + the
// import script, so a fresh checkout can rebuild everything from scratch.
//
// Tries `git clone --depth 1` first; this dev machine doesn't have git
// installed, so on win32 it falls back to downloading the GitHub branch zip
// and extracting it with PowerShell's Expand-Archive (no native zip library
// in Node, and no guarantee of a `tar`/`unzip` binary on Windows).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const REPO_URL = "https://github.com/hasaneyldrm/exercises-dataset.git";
const ZIP_URL = "https://github.com/hasaneyldrm/exercises-dataset/archive/refs/heads/main.zip";
export const DATASET_CACHE_DIR = path.resolve(__dirname, "../.cache/exercises-dataset");

function hasGit(): boolean {
  const result = spawnSync("git", ["--version"], { stdio: "ignore" });
  return !result.error;
}

async function fetchViaZip(destination: string) {
  if (process.platform !== "win32") {
    throw new Error(
      "git is not installed and the zip-fallback path is only implemented for Windows (PowerShell's Expand-Archive). " +
        "Install git, or extend this script's fallback for your platform."
    );
  }

  console.log("git not found — downloading the GitHub zip archive instead...");
  const tmpZip = path.join(os.tmpdir(), `exercises-dataset-${Date.now()}.zip`);
  const tmpExtractDir = path.join(os.tmpdir(), `exercises-dataset-extract-${Date.now()}`);

  const res = await fetch(ZIP_URL);
  if (!res.ok) throw new Error(`Failed to download dataset zip: ${res.status} ${res.statusText}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(tmpZip, buf);
  console.log(`Downloaded ${(buf.length / 1024 / 1024).toFixed(1)} MB, extracting...`);

  const extract = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-Command", `Expand-Archive -Path "${tmpZip}" -DestinationPath "${tmpExtractDir}" -Force`],
    { stdio: "inherit" }
  );
  if (extract.status !== 0) throw new Error("Expand-Archive failed to extract the dataset zip.");

  const extractedRoot = path.join(tmpExtractDir, "exercises-dataset-main");
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.rmSync(destination, { recursive: true, force: true });
  fs.renameSync(extractedRoot, destination);

  fs.rmSync(tmpZip, { force: true });
  fs.rmSync(tmpExtractDir, { recursive: true, force: true });
}

async function main() {
  const marker = path.join(DATASET_CACHE_DIR, "data", "exercises.json");
  if (fs.existsSync(marker) && !process.argv.includes("--force")) {
    console.log(`Dataset already cached at ${DATASET_CACHE_DIR} (pass --force to re-fetch).`);
    return;
  }

  if (hasGit()) {
    console.log(`Cloning ${REPO_URL} into ${DATASET_CACHE_DIR}...`);
    fs.rmSync(DATASET_CACHE_DIR, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(DATASET_CACHE_DIR), { recursive: true });
    const clone = spawnSync("git", ["clone", "--depth", "1", REPO_URL, DATASET_CACHE_DIR], { stdio: "inherit" });
    if (clone.status !== 0) throw new Error("git clone failed.");
  } else {
    await fetchViaZip(DATASET_CACHE_DIR);
  }

  if (!fs.existsSync(marker)) {
    throw new Error(`Fetched the dataset but ${marker} is missing — did the repo layout change?`);
  }
  console.log("Dataset ready at", DATASET_CACHE_DIR);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
