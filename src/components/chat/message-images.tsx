"use client";

import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/cn";
import type { ImageRef } from "@/lib/schema";

const TILE_WIDTH = 240;

/** Keeps very tall or very wide photos from taking over the chat. */
function tileSize(image: Pick<ImageRef, "width" | "height">): { width: number; height: number } {
  const ratio = image.width && image.height ? image.width / image.height : 1;
  const clamped = Math.min(Math.max(ratio, 0.6), 1.8);
  return { width: TILE_WIDTH, height: Math.round(TILE_WIDTH / clamped) };
}

function ChatImage({ image, dimmed }: { image: ImageRef; dimmed?: boolean }) {
  const [failed, setFailed] = useState(false);
  const size = tileSize(image);
  const label = image.name ? `Photo: ${image.name}` : "Photo";

  if (failed) {
    // Discord attachment links expire after about a day.
    return (
      <span
        role="img"
        aria-label={`${label} (no longer available)`}
        style={size}
        className="grid place-items-center rounded-2xl border border-line bg-sunken px-4 text-center text-xs text-muted"
      >
        Photo no longer available
      </span>
    );
  }

  const img = (
    <Image
      src={image.src}
      alt={label}
      unoptimized
      {...size}
      onError={() => setFailed(true)}
      style={size}
      className={cn("rounded-2xl bg-sunken object-cover", dimmed && "opacity-50")}
    />
  );
  return image.src.startsWith("https://") ? (
    <a href={image.src} target="_blank" rel="noreferrer" className="block rounded-2xl">
      {img}
    </a>
  ) : (
    img
  );
}

export function MessageImages({ images, dimmed }: { images: ImageRef[]; dimmed?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      {images.map((image, i) => (
        <ChatImage key={`${image.src.slice(0, 64)}-${i}`} image={image} dimmed={dimmed} />
      ))}
    </div>
  );
}
