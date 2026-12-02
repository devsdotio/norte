import { cn } from "@/lib/utils";

/** Raised white card — soft-3D bevel (`shadow-card`) and top-lit sheen, like the mobile Card. */
export function Card({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-3xl bg-surface-card bg-sheen-light p-5 shadow-card", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2 className={cn("text-sm font-semibold text-ink", className)} {...props}>
      {children}
    </h2>
  );
}
