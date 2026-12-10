"use client";

import { ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * A KYC upload from the same-origin proxy. Shows a shimmer until the bytes
 * arrive, fades the photo in, and says so plainly when it can't load (expired
 * session, missing file) instead of a broken-image icon.
 */
export function KycImage({
  src,
  alt,
  className,
  imgClassName,
  draggable = false,
  style,
  eager = false,
}: {
  src: string;
  alt: string;
  /** Box around the image (size it here). */
  className?: string;
  imgClassName?: string;
  draggable?: boolean;
  style?: React.CSSProperties;
  eager?: boolean;
}) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const ref = useRef<HTMLImageElement>(null);

  useEffect(() => {
    // A cached image can finish before React attaches onLoad.
    const img = ref.current;
    setState(img?.complete && img.naturalWidth > 0 ? "ready" : "loading");
  }, [src]);

  return (
    <span className={cn("relative block overflow-hidden", className)}>
      {state === "loading" ? <Skeleton className="absolute inset-0 rounded-none" /> : null}
      {state === "error" ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-surface-muted p-2 text-center text-[11px] text-ink-muted">
          <ImageOff aria-hidden className="h-4 w-4" />
          Couldn&apos;t load
        </span>
      ) : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- admin KYC preview via same-origin proxy */}
      <img
        ref={ref}
        src={src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={draggable}
        onLoad={() => setState("ready")}
        onError={() => setState("error")}
        style={style}
        className={cn(
          "h-full w-full transition-opacity duration-base",
          state === "ready" ? "opacity-100" : "opacity-0",
          imgClassName,
        )}
      />
    </span>
  );
}
