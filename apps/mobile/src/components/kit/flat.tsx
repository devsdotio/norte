import { createContext, useContext, type ReactNode } from "react";

const FlatContext = createContext(false);

/**
 * Draws the kit inside it flat, like the admin (ADR-064): solid fills and one hairline edge, no bevel, sheen, shadow
 * or press tilt. Reaches AppHeader, Card, KitButton, TextField, Segmented, StatTile, Notice and EmptyState.
 */
export function Flat({ children }: { children: ReactNode }) {
  return <FlatContext.Provider value={true}>{children}</FlatContext.Provider>;
}

export function useFlat(): boolean {
  return useContext(FlatContext);
}

/** Last in a style list: takes the depth off a surface. */
export const flatSurface = { boxShadow: "none", backgroundImage: "none" } as const;
