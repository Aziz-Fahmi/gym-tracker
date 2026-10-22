// Workout/activity photos get appended to the gallery straight from the
// phone's camera roll with no crop step (unlike the avatar/bodyweight-photo
// flows, which already route through ImageCropper's canvas resize) — so
// whatever resolution the camera produced is exactly what gets base64-
// encoded into Postgres and later decoded by every single tile that ever
// renders it. Downscaling once here, at upload time, is what actually fixes
// that: every surface that reads it back (gallery grid, calendar peek,
// swipe viewer) inherits the smaller size for free, instead of needing its
// own workaround.
const MAX_DIMENSION = 1600;
const JPEG_QUALITY = 0.82;

export function compressImageFile(file: File, options?: { maxDimension?: number; quality?: number }): Promise<string> {
  const maxDimension = options?.maxDimension ?? MAX_DIMENSION;
  const quality = options?.quality ?? JPEG_QUALITY;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not read image"));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          // No canvas support — fall back to the original, uncompressed.
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
