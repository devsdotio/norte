import { Check, ExternalLink, History, X, type LucideIcon } from "lucide-react";

import { cn, formatPhone } from "@/lib/utils";

/** One label and value line; a null value leaves the line out. */
export type DetailItem = [label: string, value: React.ReactNode, icon?: LucideIcon];

/** Label and value lines, in a sheet, a confirmation or a settings card. */
export function Details({ items, className }: { items: DetailItem[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line text-sm", className)}>
      {items.map(([label, value, Icon]) =>
        value == null ? null : (
          <div key={label} className="flex items-start justify-between gap-6 py-2.5 first:pt-0 last:pb-0">
            <dt className="flex shrink-0 items-center gap-2 text-ink-muted">
              {Icon ? <Icon aria-hidden className="h-4 w-4 shrink-0 text-ink-subtle" /> : null}
              {label}
            </dt>
            <dd className="min-w-0 break-words text-right font-medium tabular-nums text-ink">{value}</dd>
          </div>
        ),
      )}
    </dl>
  );
}

const FACT: Record<"default" | "success" | "warning" | "danger", { box: string; label: string; icon: string }> = {
  default: { box: "bg-surface", label: "text-ink-muted", icon: "text-info" },
  success: { box: "bg-success-soft", label: "text-success", icon: "text-success" },
  warning: { box: "bg-warning-soft", label: "text-warning", icon: "text-warning" },
  danger: { box: "bg-danger-soft", label: "text-danger", icon: "text-danger" },
};

export type KeyFact = {
  icon: LucideIcon;
  label: string;
  value: React.ReactNode;
  note?: React.ReactNode;
  /** Colour only what needs a second look, so the eye goes there first. */
  tone?: keyof typeof FACT;
};

/** The two or three numbers to read first, large, above everything else. */
export function KeyFacts({ items, className }: { items: KeyFact[]; className?: string }) {
  return (
    <dl
      className={cn(
        "grid gap-2",
        items.length > 1 && "grid-cols-2",
        items.length === 3 && "max-sm:[&>div:first-child]:col-span-2 sm:grid-cols-3",
        className,
      )}
    >
      {items.map(({ icon: Icon, label, value, note, tone = "default" }) => {
        const t = FACT[tone];
        return (
          <div key={label} className={cn("min-w-0 rounded-2xl p-3.5", t.box)}>
            <dt className={cn("flex items-center gap-1.5 text-xs font-semibold", t.label)}>
              <Icon aria-hidden className={cn("h-4 w-4 shrink-0", t.icon)} />
              {label}
            </dt>
            <dd className="mt-1.5 break-words text-title tabular-nums text-ink">{value}</dd>
            {note ? <dd className="mt-0.5 text-xs text-ink-muted">{note}</dd> : null}
          </div>
        );
      })}
    </dl>
  );
}

export function SheetSection({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line py-5 first:border-0 first:pt-0 last:pb-0">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink">
        {Icon ? <Icon aria-hidden className="h-4 w-4 shrink-0 text-info" /> : null}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** What happened, newest first. */
export function Timeline({
  items,
}: {
  items: { id: string; title: React.ReactNode; bad?: boolean; when: string; note?: string | null }[];
}) {
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-surface px-3.5 py-3 text-sm text-ink-muted">
        <History aria-hidden className="h-4 w-4 shrink-0" />
        Nothing recorded yet.
      </p>
    );
  }
  return (
    <ol>
      {items.map((item) => (
        // The line joins each icon to the next one.
        <li
          key={item.id}
          className="relative flex gap-3 pb-5 last:pb-0 before:absolute before:bottom-0 before:left-3.5 before:top-7 before:w-px before:bg-line last:before:hidden"
        >
          <span
            aria-hidden
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
              item.bad ? "bg-danger-soft text-danger" : "bg-info-soft text-info-ink",
            )}
          >
            {item.bad ? <X className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <p className={cn("font-semibold", item.bad ? "text-danger" : "text-ink")}>{item.title}</p>
            <p className="mt-0.5 text-xs text-ink-muted">{item.when}</p>
            {item.note ? <p className="mt-1.5 break-words rounded-xl bg-surface px-3 py-2 text-ink-muted">“{item.note}”</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** A private photo (its link lasts an hour); opens in full in a new tab. */
export function PhotoLink({ url, label }: { url: string; label: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" className="group block">
      {/* next/image would keep a copy. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="" className="h-40 w-full rounded-xl bg-surface-muted object-cover" />
      <span className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-info-ink group-hover:underline">
        {label}
        <ExternalLink aria-hidden className="h-3 w-3" />
      </span>
    </a>
  );
}

/** The number under a name that is a link. */
export function Phone({ value }: { value: string | null }) {
  return value ? <span className="block whitespace-nowrap text-xs tabular-nums text-ink-muted">{formatPhone(value)}</span> : null;
}

/** Initials, to scan a list by. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-info-soft text-xs font-bold text-info-ink",
        className,
      )}
    >
      {name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word.charAt(0).toUpperCase())
        .join("")}
    </span>
  );
}

/** Name over phone. */
export function Person({ name, phone, avatar = false }: { name: string; phone?: string | null; avatar?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      {avatar ? <Avatar name={name} /> : null}
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{name}</span>
        <Phone value={phone ?? null} />
      </span>
    </span>
  );
}

/** A small link out of a table cell (map, photo, chat), with an icon to find it by. */
export const cellLink =
  "inline-flex items-center gap-1 text-xs font-semibold text-info-ink underline-offset-2 hover:underline [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0";
