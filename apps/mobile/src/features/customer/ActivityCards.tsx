import { ErrandStatus, RequestKind, centavosToPhp } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Card, Icon, IconTile, KitButton, ListRow, StatusPill, StepProgress, color, space, type } from "@/components/kit";
import type { ActivityErrand, ErrandRow } from "@/lib/errands";

import { peso, statusLabel, trackStepFor, trackStepsFor } from "./catalog";

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function nameOf(e: ErrandRow): string {
  return e.description ?? (e.kind === RequestKind.Padeliver ? "Delivery" : "Shop");
}

/** An errand in progress: the same blue status card as its tracker, which a tap opens. */
export function LiveErrandCard({
  errand,
  compact,
  onOpen,
}: {
  errand: ErrandRow;
  /** Status and name only, without the steps (Home). */
  compact?: boolean;
  onOpen: () => void;
}) {
  const status = statusLabel(errand.status);
  return (
    <Card tone="blue" onPress={onOpen} accessibilityLabel={`${status}, ${nameOf(errand)}. Open to follow it`}>
      <View style={styles.liveHead}>
        {compact ? (
          <IconTile tone="white" icon={errand.kind === RequestKind.Padeliver ? "cube-outline" : "basket-outline"} />
        ) : null}
        <View style={styles.liveText}>
          <Text style={compact ? styles.liveStatusCompact : styles.liveStatus}>{status}</Text>
          <Text style={styles.liveName} numberOfLines={compact ? 1 : 2}>
            {nameOf(errand)}
          </Text>
        </View>
        <Icon name="chevron-forward" size={20} color={color.white} />
      </View>
      {compact ? null : (
        <View style={styles.liveSteps}>
          <StepProgress tone="blue" steps={trackStepsFor(errand.kind)} current={trackStepFor(errand.status)} />
        </View>
      )}
    </Card>
  );
}

/** A finished errand, with what can still be done about it under it: rate the rider, order the same again. */
export function PastErrandCard({
  errand,
  onOpen,
  onRate,
  onAgain,
}: {
  errand: ActivityErrand;
  onOpen: () => void;
  onRate?: () => void;
  onAgain?: () => void;
}) {
  const status = statusLabel(errand.status);
  const detail = `${whenLabel(errand.createdAt)} · ${peso(centavosToPhp(errand.deliveryFeeCentavos))} delivery`;
  const delivered = errand.status === ErrandStatus.Delivered;
  return (
    <Card flush style={styles.past}>
      <ListRow
        icon={errand.kind === RequestKind.Padeliver ? "cube-outline" : "basket-outline"}
        label={nameOf(errand)}
        detail={detail}
        right={
          <StatusPill
            tone={delivered ? "success" : errand.status === ErrandStatus.Disputed ? "danger" : "muted"}
            label={status}
          />
        }
        accessibilityLabel={`${nameOf(errand)}, ${status}, ${detail}`}
        divider={false}
        onPress={onOpen}
      />
      {onRate || onAgain ? (
        <View style={styles.actions}>
          {onAgain ? <KitButton flex variant="outline" icon="refresh" label="Order again" onPress={onAgain} /> : null}
          {onRate ? <KitButton flex variant="accent" icon="star" label="Rate rider" onPress={onRate} /> : null}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  liveHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  liveSteps: {
    marginTop: space.xl,
  },
  liveText: {
    flex: 1,
    minWidth: 0,
  },
  liveStatus: {
    ...type.title,
    color: color.white,
  },
  liveStatusCompact: {
    ...type.section,
    color: color.white,
  },
  liveName: {
    ...type.caption,
    color: color.white,
    marginTop: space.xs,
  },
  past: {
    overflow: "hidden",
  },
  actions: {
    flexDirection: "row",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
  },
});
