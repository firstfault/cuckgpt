import { LIMITS, type ImageRef } from "./schema";

const JPEG_QUALITY = 0.85;

/**
 * Turns a picked or pasted image into a compact JPEG `data:` URL, scaled so the longest
 * edge is at most `LIMITS.imageMaxEdge`. Keeps photos small enough for local storage,
 * upload, and the model, which downsizes anything larger anyway.
 */
export async function toImageRef(file: File): Promise<ImageRef> {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} isn't an image.`);

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`Couldn't read ${file.name || "that image"}.`);
  });
  const scale = Math.min(1, LIMITS.imageMaxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser can't process images here.");
  // JPEG has no transparency: put transparent PNGs on white instead of black.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const name = file.name ? file.name.replace(/\.[^.]+$/, "") + ".jpg" : "photo.jpg";
  return { src: canvas.toDataURL("image/jpeg", JPEG_QUALITY), width, height, name };
}
