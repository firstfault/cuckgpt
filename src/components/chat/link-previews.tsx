"use client";

import Image from "next/image";
import { Fragment, useState } from "react";
import type { GifPick, LinkPreview } from "@/lib/schema";

const URL_PATTERN = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g;

/** Message text with URLs turned into links that open in a new tab. */
export function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function LinkCard({ link }: { link: LinkPreview }) {
  const [imageFailed, setImageFailed] = useState(false);
  const site = link.site ?? hostOf(link.url);
  const showImage = link.image && !imageFailed;

  const body = (
    <>
      {showImage && (
        <Image
          src={link.image!.src}
          alt=""
          width={72}
          height={72}
          unoptimized
          onError={() => setImageFailed(true)}
          className="size-18 shrink-0 rounded-lg bg-sunken object-cover"
        />
      )}
      <span className="min-w-0 py-0.5">
        {site && <span className="block truncate text-xs text-muted">{site}</span>}
        {link.title && <span className="line-clamp-2 text-sm font-semibold leading-snug">{link.title}</span>}
        {link.description && (
          <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted">{link.description}</span>
        )}
      </span>
    </>
  );

  const className = "flex w-72 max-w-full gap-2.5 rounded-xl border border-line bg-surface p-2 text-left";
  return link.url ? (
    <a href={link.url} target="_blank" rel="noreferrer" className={`${className} hover:border-ink/40`}>
      {body}
    </a>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** A GIF a suggested reply would send: its preview frame, or its name when there's no preview. */
export function GifThumb({ gif, dimmed = false }: { gif: GifPick; dimmed?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`flex items-center gap-2 ${dimmed ? "opacity-70" : ""}`}>
      {gif.previewSrc && !failed ? (
        <Image
          src={gif.previewSrc}
          alt={`GIF: ${gif.description}`}
          width={96}
          height={96}
          unoptimized
          onError={() => setFailed(true)}
          className="h-24 w-auto max-w-40 rounded-xl bg-sunken object-cover"
        />
      ) : (
        <span className="rounded-2xl border border-line bg-paper px-3 py-1.5 text-sm">{gif.description}</span>
      )}
      <span className="rounded bg-ink px-1 text-[10px] font-bold text-paper" aria-hidden>
        GIF
      </span>
    </span>
  );
}

export function LinkPreviews({ links }: { links: LinkPreview[] }) {
  return (
    <div className="flex flex-col gap-1">
      {links.map((link, i) => (
        <LinkCard key={`${link.url}-${i}`} link={link} />
      ))}
    </div>
  );
}
