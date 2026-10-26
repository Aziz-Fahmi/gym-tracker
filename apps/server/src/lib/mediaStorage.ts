// Uploaded photos/videos arrive from the client as base64 data URLs (see
// api.ts's saveMedia) — fine for one person, but a feed showing *other
// people's* photos multiplies the payload-size pain we already hit once
// (see sessions.ts's GET / comment). This writes them to disk instead and
// hands back a servable path, so DB rows stay small strings.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import sharp from "sharp";

// Dev instance overrides this to "uploads-dev" (see .env.development) so a
// photo uploaded while testing never lands in the same folder prod reads
// from — the two instances share a database schema's worth of code but
// never actual files.
export const UPLOADS_ROOT = path.resolve(__dirname, "../../media", process.env.UPLOADS_DIR_NAME || "uploads");

const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

// Most upload paths already downscale client-side (imageCompress.ts, max
// 1600px/quality 0.82), but the finish-workout/activity gallery sends
// whatever resolution the camera produced — a single photo there can be
// several MB raw, which is exactly what made the feed/gallery slow in the
// first place. Recompressing every image through sharp on write (not just
// the ones from that one path) means the stored file is bounded regardless
// of which upload route it came through, with no per-caller logic needed.
const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 82;
const IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

// If `value` is a data: URL, writes it to disk under media/uploads/<userId>/
// and returns a servable path instead. Anything else (already a path, an
// http(s) url, null, or undefined) passes through unchanged, so a PATCH that
// doesn't touch the image can call this unconditionally.
export async function persistDataUrl(userId: string, value: string | null | undefined): Promise<string | null | undefined> {
  if (value === null || value === undefined) return value;
  const match = /^data:([^;]+);base64,(.+)$/.exec(value);
  if (!match) return value;

  const [, mime, base64] = match;
  const buffer = Buffer.from(base64, "base64");
  const dir = path.join(UPLOADS_ROOT, userId);
  fs.mkdirSync(dir, { recursive: true });

  // Animated GIFs and videos pass through untouched — sharp would flatten a
  // GIF to its first frame, and transcoding video is out of scope here.
  if (IMAGE_MIMES.has(mime)) {
    const filename = `${crypto.randomUUID()}.jpg`;
    const resized = await sharp(buffer)
      .rotate() // apply EXIF orientation before stripping it, so phone photos don't end up sideways
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer();
    fs.writeFileSync(path.join(dir, filename), resized);
    return `/api/media/uploads/${userId}/${filename}`;
  }

  const ext = MIME_EXT[mime] ?? "bin";
  const filename = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), buffer);
  return `/api/media/uploads/${userId}/${filename}`;
}
