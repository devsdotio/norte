import { cn } from "@/lib/utils";

/** "norte" with the coral dot — the same mark as the mobile sign-in hero. */
export function Wordmark({ className, as: Tag = "p" }: { className?: string; as?: "p" | "span" }) {
  return (
    <Tag className={cn("flex items-end font-display text-2xl font-extrabold tracking-tight", className)}>
      norte
      <span aria-hidden className="mb-1.5 ml-1 h-2 w-2 rounded-full bg-brand-coral" />
    </Tag>
  );
}
