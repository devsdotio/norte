"use client";

import { useSearchParams } from "next/navigation";
import { useId, useRef } from "react";

import { cn } from "@/lib/utils";

export type Tab = {
  id: string;
  label: string;
  /** An `<Icon />` element. */
  icon: React.ReactNode;
  /** Rows waiting for ops: shown in coral when there are any. */
  waiting?: number;
  content: React.ReactNode;
};

/**
 * Parts of one page. The open one is in the URL (`?tab=`), so a reload or a shared link keeps it; switching asks
 * the server for nothing, because the page has already read every part.
 */
export function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const asked = useSearchParams().get("tab");
  const active = tabs.find((tab) => tab.id === asked) ?? tabs[0]!;

  function open(tab: Tab) {
    const url = new URL(window.location.href);
    if (tab === tabs[0]) url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab.id);
    window.history.replaceState(null, "", url);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const from = tabs.indexOf(active);
    const to = { ArrowRight: from + 1, ArrowLeft: from - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const index = (to + tabs.length) % tabs.length;
    open(tabs[index]!);
    listRef.current?.querySelectorAll<HTMLElement>("[role=tab]")[index]?.focus();
  }

  return (
    <>
      <div
        ref={listRef}
        role="tablist"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="mb-4 flex gap-1 overflow-x-auto rounded-2xl bg-surface-card p-1 shadow-rim [scrollbar-width:none]"
      >
        {tabs.map((tab) => {
          const selected = tab === active;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${id}-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${id}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => open(tab)}
              className={cn(
                "flex h-10 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition-colors duration-fast focus-visible:-outline-offset-2 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0",
                selected ? "bg-info-soft text-info-ink" : "text-ink-muted hover:bg-surface-muted hover:text-ink",
              )}
            >
              {tab.icon}
              {tab.label}
              {tab.waiting ? (
                <span className="min-w-5 rounded-full bg-accent px-1.5 py-0.5 text-center text-[11px] font-bold leading-none tabular-nums text-accent-fg">
                  {tab.waiting}
                  <span className="sr-only"> waiting</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <div key={active.id} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active.id}`} className="animate-fade-in">
        {active.content}
      </div>
    </>
  );
}
