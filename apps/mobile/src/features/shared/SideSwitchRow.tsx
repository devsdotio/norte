import type { AppSide } from "@norte/shared";

import { Card, ListRow, type IconName } from "@/components/kit";
import { useSide } from "@/lib/side-context";
import { canRide } from "@/lib/side-state";
import { useSwitchSide } from "@/lib/use-switch-side";

type Row = { to: AppSide; icon: IconName; label: string; detail: string };

/**
 * Which switch row to show (F1.13): "Switch to ordering" on the rider side, "Switch to riding" for a rider on the
 * customer side, "Become a rider" for an account with no rider row. Null while the side or standing isn't known.
 */
function useSideSwitchRow(): Row | null {
  const { side, standing } = useSide();
  if (side === "rider") {
    return { to: "customer", icon: "bag-handle-outline", label: "Switch to ordering", detail: "Order a pabili or padeliver." };
  }
  if (side !== "customer" || standing === "loading" || standing === "unknown") return null;
  return canRide(standing)
    ? { to: "rider", icon: "bicycle", label: "Switch to riding", detail: "See your jobs and go online." }
    : { to: "rider", icon: "bicycle", label: "Become a rider", detail: "Earn by running errands for people nearby." };
}

/** The Account row that moves between ordering and riding; every switch goes through `useSwitchSide`. */
export function SideSwitchRow({ divider = true }: { divider?: boolean }) {
  const row = useSideSwitchRow();
  const switchTo = useSwitchSide();
  if (!row) return null;
  return (
    <ListRow
      icon={row.icon}
      label={row.label}
      detail={row.detail}
      divider={divider}
      onPress={() => void switchTo(row.to, "account")}
    />
  );
}

/**
 * The same row as a card of its own, for the foot of rider screens without an Account area (registration steps and
 * review), so a rider who isn't approved yet can still go and order.
 */
export function SideSwitchFooter() {
  const row = useSideSwitchRow();
  if (!row) return null;
  return (
    <Card flush>
      <SideSwitchRow divider={false} />
    </Card>
  );
}
