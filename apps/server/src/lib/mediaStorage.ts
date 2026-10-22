// Uploaded photos/videos arrive from the client as base64 data URLs (see
// api.ts's saveMedia) — fine for one person, but a feed showing *other
// people's* photos multiplies the payload-size pain we already hit once
// (see sessions.ts's GET / comment). This writes them to disk instead and
// hands back a servable path, so DB rows stay small strings.
import crypto from "crypto";
import fs from "fs";
import path from "path";

export const UPLOADS_ROOT = path.resolve(__dirname, "../../media/uploads");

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

// If `value` is a data: URL, writes it to disk under media/uploads/<userId>/
// and returns a servable path instead. Anything else (already a path, an
// http(s) url, null, or undefined) passes through unchanged, so a PATCH that
// doesn't touch the image can call this unconditionally.
export function persistDataUrl(userId: string, value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined) return value;
  const match = /^data:([^;]+);base64,(.+)$/.exec(value);
  if (!match) return value;

  const [, mime, base64] = match;
  const ext = MIME_EXT[mime] ?? "bin";
  const dir = path.join(UPLOADS_ROOT, userId);
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), Buffer.from(base64, "base64"));
  return `/api/media/uploads/${userId}/${filename}`;
}
