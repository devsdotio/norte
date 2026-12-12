import { canSwitchSide } from "@norte/shared";

import { ListRow } from "@/components/kit";
import { useSide } from "@/lib/side-context";
import { isRiderRow } from "@/lib/side-state";
import { useSwitchSide } from "@/lib/use-switch-side";

/**
 * The Account row that moves between ordering and riding (F1.13): "Switch to ordering" on the rider side,
 * "Switch to riding" for a rider on the customer side, "Become a rider" for an account with no rider row.
 * Hidden while the side or the rider standing isn't known.
 */
export function SideSwitchRow() {
  const { side, standing } = useSide();
  const switchTo = useSwitchSide();

  if (side === "rider") {
    return (
      <ListRow
        icon="bag-handle-outline"
        label="Switch to ordering"
        detail="Order a pabili or padeliver."
        onPress={() => void switchTo("customer", "account")}
      />
    );
  }
  if (side !== "customer" || standing === "loading" || standing === "unknown") return null;
  if (isRiderRow(standing) && canSwitchSide(standing)) {
    return (
      <ListRow
        icon="bicycle"
        label="Switch to riding"
        detail="See your jobs and go online."
        onPress={() => void switchTo("rider", "account")}
      />
    );
  }
  return (
    <ListRow
      icon="bicycle"
      label="Become a rider"
      detail="Earn by running errands for people nearby."
      onPress={() => void switchTo("rider", "account")}
    />
  );
}
