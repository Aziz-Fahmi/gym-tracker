// Shared by Account Settings' invite list and Find Friends' "Invite a
// friend" row — both need the exact same "turn a code into a link, then
// hand it off" behavior, so it lives here once instead of twice.

export function buildInviteLink(code: string): string {
  return `${window.location.origin}${window.location.pathname}#/?code=${encodeURIComponent(code)}`;
}

// Prefers the native share sheet (lets you pick WhatsApp/Messages/etc.
// directly) and falls back to copying the link to the clipboard wherever
// the Web Share API isn't available (most desktop browsers). Returns
// whether it fell back to a clipboard copy, so callers can show a
// "Copied!" confirmation only when that's actually what happened (the
// share sheet already gives its own system-level feedback).
export async function shareInviteLink(code: string, title: string): Promise<{ copied: boolean }> {
  const link = buildInviteLink(code);
  if (navigator.share) {
    try {
      await navigator.share({ title, url: link });
      return { copied: false };
    } catch {
      // Cancelled, or share failed (e.g. non-HTTPS origin) — fall through
      // to the clipboard copy below instead of leaving the tap looking
      // like it did nothing.
    }
  }
  await navigator.clipboard.writeText(link);
  return { copied: true };
}
