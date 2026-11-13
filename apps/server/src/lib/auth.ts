// Real per-user auth: scrypt password hashing + a stateless signed session
// cookie carrying the user's id. No session table — the cookie is its own
// source of truth (expiry + userId, HMAC-signed), so it survives server
// restarts for free, same as the old single-password design did.

import crypto from "crypto";

// Suffixed per environment: dev and prod are reached through the same
// Tailscale/Funnel hostname (just different ports), and cookies are never
// port-scoped — without this, impersonating a client on prod (or just being
// logged in at all) would also silently log you in as them on dev in the
// same browser, since both would read/write the identical cookie name and
// verify it with the identical SESSION_SECRET. Giving each environment its
// own cookie name keeps their sessions fully independent, same as their
// separate ports/DB/uploads.
const ENV_SUFFIX = process.env.APP_ENV === "development" ? "_dev" : "";
export const SESSION_COOKIE_NAME = `gym_session${ENV_SUFFIX}`;
// Set alongside (never instead of) the main session cookie while an admin
// is impersonating another account — holds the ADMIN's own still-valid
// session token, so "Return to admin" just swaps the main cookie back
// without a real re-login. See routes/admin.ts's /impersonate and
// routes/auth.ts's /return-to-admin.
export const IMPERSONATOR_COOKIE_NAME = `gym_impersonator${ENV_SUFFIX}`;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days — personal device, avoid re-login constantly

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET must be set in apps/server/.env to use login.");
  }
  return secret;
}

function sign(value: string): string {
  const hmac = crypto.createHmac("sha256", getSessionSecret()).update(value).digest("hex");
  return `${value}.${hmac}`;
}

// Constant-time-safe verify: recomputes the HMAC and compares with
// timingSafeEqual rather than `===`, so a mismatch doesn't leak how many
// leading bytes were correct via response-time differences.
function verify(signed: string): string | null {
  const idx = signed.lastIndexOf(".");
  if (idx === -1) return null;
  const value = signed.slice(0, idx);
  const providedHmac = signed.slice(idx + 1);
  const expectedHmac = crypto.createHmac("sha256", getSessionSecret()).update(value).digest("hex");
  const a = Buffer.from(providedHmac);
  const b = Buffer.from(expectedHmac);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return value;
}

export function createSessionToken(userId: string): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  // userId can't contain ":" (cuids are alphanumeric), so a plain split is safe.
  return sign(`${userId}:${expiresAt}`);
}

export function resolveSessionUserId(token: string | undefined): string | null {
  if (!token) return null;
  const value = verify(token);
  if (!value) return null;
  const idx = value.lastIndexOf(":");
  if (idx === -1) return null;
  const userId = value.slice(0, idx);
  const expiresAt = Number(value.slice(idx + 1));
  if (!userId || !Number.isFinite(expiresAt) || Date.now() >= expiresAt) return null;
  return userId;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nStr, rStr, pStr, saltHex, hashHex] = parts;
  const n = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, salt, expected.length, { N: n, r, p });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function generateInviteCode(): string {
  // base64url, no padding — short, URL-safe, unambiguous to read aloud.
  return crypto.randomBytes(9).toString("base64url");
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  const match = header
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : undefined;
}
