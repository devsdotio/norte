import { CenterAction } from "@/components/kit";

import { useRiderWork } from "./rider-work";

/** The rider's online switch, in the middle of the tab bar. If going online is blocked, it says why (rider-work). */
export function OnlineButton() {
  const { online, busy, toggleOnline } = useRiderWork();
  const working = busy === "online";
  const label = working ? (online ? "Going offline…" : "Going online…") : online ? "Online" : "Offline";
  return (
    <CenterAction
      icon="power"
      label={label}
      accessibilityLabel="Online"
      on={online === true}
      busy={working || online === null}
      onPress={() => void toggleOnline()}
    />
  );
}
