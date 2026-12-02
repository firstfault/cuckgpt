import Image from "next/image";
import { cn } from "@/lib/cn";

export function Avatar({ src, size = 32, className }: { src: string; size?: number; className?: string }) {
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      className={cn("shrink-0 rounded-full bg-sunken", className)}
    />
  );
}
