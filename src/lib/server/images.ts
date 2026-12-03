import "server-only";
import { isVisionMediaType, type VisionMediaType } from "@/lib/discord";

/**
 * Loads chat images on the server for Claude (vision) and Discord uploads.
 * Remote images are fetched only from Discord's CDN hosts, so the reply route can't be
 * used to make the server request arbitrary URLs.
 */

export type LoadedImage = { mediaType: VisionMediaType; base64: string; bytes: Uint8Array<ArrayBuffer> };

const ALLOWED_HOSTS = new Set(["cdn.discordapp.com", "media.discordapp.net"]);
/** Discord's proxies for link-preview images, e.g. images-ext-1.discordapp.net. */
const ALLOWED_HOST_PATTERN = /^images-ext-\d+\.discordapp\.net$/;
/** Keeps the base64 form under the API's 5 MB per-image limit. */
const MAX_IMAGE_BYTES = 3_750_000;
const FETCH_TIMEOUT_MS = 8_000;
const CACHE_LIMIT = 64;

/** Recently loaded remote images, so re-cooking the same chat doesn't re-download. */
const cache = new Map<string, LoadedImage>();

function remember(key: string, image: LoadedImage): LoadedImage {
  cache.delete(key);
  cache.set(key, image);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  return image;
}

export function parseImageDataUrl(src: string): LoadedImage | null {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (!match || !isVisionMediaType(match[1])) return null;
  const bytes = Uint8Array.from(Buffer.from(match[2], "base64"));
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  return { mediaType: match[1], base64: match[2], bytes };
}

function allowedRemote(src: string): URL | null {
  try {
    const url = new URL(src);
    const allowed = ALLOWED_HOSTS.has(url.hostname) || ALLOWED_HOST_PATTERN.test(url.hostname);
    return url.protocol === "https:" && allowed ? url : null;
  } catch {
    return null;
  }
}

/** Returns null when the image can't be used (bad source, expired link, too big, wrong type). */
export async function loadImage(src: string): Promise<LoadedImage | null> {
  if (src.startsWith("data:")) return parseImageDataUrl(src);

  const url = allowedRemote(src);
  if (!url) return null;
  const cached = cache.get(src);
  if (cached) return remember(src, cached);

  try {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const type = res.headers.get("content-type");
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (!res.ok || !isVisionMediaType(type) || declared > MAX_IMAGE_BYTES) return null;

    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
    const mediaType = type.split(";")[0].trim() as VisionMediaType;
    return remember(src, { mediaType, base64: Buffer.from(bytes).toString("base64"), bytes });
  } catch {
    return null;
  }
}
