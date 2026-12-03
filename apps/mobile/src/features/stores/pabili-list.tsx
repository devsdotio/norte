import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import type { Store, StorePick } from "./data";

type ListItem = { pick: StorePick; qty: number };

type PabiliListValue = {
  store: Store | null;
  items: ListItem[];
  count: number;
  /** Sum of approximate prices (pesos). */
  approxTotalPhp: number;
  qtyOf: (pickId: string) => number;
  /** Adding from another store starts a new list for that store. */
  add: (store: Store, pick: StorePick) => void;
  remove: (pickId: string) => void;
  clear: () => void;
  /** "2× Eggs (1 dozen), Cooking oil (1 L)" for the request form. */
  describe: () => string;
};

const Ctx = createContext<PabiliListValue | null>(null);

/** One store's shopping list, carried from the store page into the request form. */
export function PabiliListProvider({ children }: { children: ReactNode }) {
  const [store, setStore] = useState<Store | null>(null);
  const [items, setItems] = useState<ListItem[]>([]);

  const add = useCallback(
    (next: Store, pick: StorePick) => {
      const switching = store != null && store.id !== next.id;
      setStore(next);
      setItems((prev) => {
        const base = switching ? [] : prev;
        const found = base.find((i) => i.pick.id === pick.id);
        return found
          ? base.map((i) => (i.pick.id === pick.id ? { ...i, qty: i.qty + 1 } : i))
          : [...base, { pick, qty: 1 }];
      });
    },
    [store],
  );

  const remove = useCallback((pickId: string) => {
    setItems((prev) =>
      prev.flatMap((i) => (i.pick.id !== pickId ? [i] : i.qty > 1 ? [{ ...i, qty: i.qty - 1 }] : [])),
    );
  }, []);

  const clear = useCallback(() => {
    setItems([]);
    setStore(null);
  }, []);

  const value = useMemo<PabiliListValue>(() => {
    const count = items.reduce((n, i) => n + i.qty, 0);
    return {
      store,
      items,
      count,
      approxTotalPhp: items.reduce((sum, i) => sum + i.pick.approxPhp * i.qty, 0),
      qtyOf: (id) => items.find((i) => i.pick.id === id)?.qty ?? 0,
      add,
      remove,
      clear,
      describe: () =>
        items
          .map((i) => `${i.qty > 1 ? `${i.qty}× ` : ""}${i.pick.name}${i.pick.unit ? ` (${i.pick.unit})` : ""}`)
          .join(", "),
    };
  }, [store, items, add, remove, clear]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function usePabiliList(): PabiliListValue {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePabiliList must be used within PabiliListProvider");
  return ctx;
}
