import { handoffShareText, type CustomerDoorView } from "@norte/shared";
import { useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import { Card, Icon, KitButton, color, font, space, type } from "@/components/kit";

type HandoffCodeCardProps = {
  view: Exclude<CustomerDoorView, "none">;
  /** The customer's code on a high-value order; null on every other order (the door card then shows only what to pay). */
  code: string | null;
  /** What to pay at the door, already formatted ("₱355"). */
  payLabel: string;
  /** "₱300 items + ₱55 delivery", under the amount on the door card. */
  payDetail: string | null;
};

/**
 * ADR-051: once the rider taps "I'm here", a big card with what to pay. On a high-value order (ADR-050) it also shows
 * the code the customer gives the rider, folded away until then (tap Show). Share sends it to whoever will receive it.
 */
export function HandoffCodeCard({ view, code, payLabel, payDetail }: HandoffCodeCardProps) {
  const [shown, setShown] = useState(false);
  const share = () => void (code ? Share.share({ message: handoffShareText(code) }).catch(() => undefined) : undefined);
  const spoken = (code ?? "").split("").join(" ");

  if (view === "at_door") {
    return (
      <Card tone="dark" style={styles.door}>
        <View style={styles.row}>
          <View accessibilityLiveRegion="polite" style={{ flex: 1, gap: space.xs }}>
            <Text style={styles.doorKicker}>Your rider is here</Text>
            <Text style={styles.doorHint}>
              {code ? "Give them this code when you get your items." : "Meet them at the door with the amount below."}
            </Text>
          </View>
          <NorteArt name="pay" size={112} label="" />
        </View>
        {code ? (
          <Text
            style={styles.bigCode}
            accessibilityLabel={`Handoff code ${spoken}`}
            testID="handoff-code-big"
            selectable
          >
            {code}
          </Text>
        ) : null}
        <View style={styles.payRow}>
          <View style={styles.payHead}>
            <Icon name="cash-outline" size={20} color={color.white} />
            <Text style={styles.payLabel}>Pay</Text>
          </View>
          <Text style={styles.payValue}>{payLabel}</Text>
        </View>
        {payDetail ? <Text style={styles.doorHint}>{payDetail}</Text> : null}
        {code ? <KitButton variant="outline" icon="share-outline" label="Share code" onPress={share} /> : null}
      </Card>
    );
  }

  if (!code) return null;

  return (
    <Card>
      <View style={styles.row}>
        <Icon name="key-outline" size={20} color={color.text} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.rowLabel}>Handoff code</Text>
          <Text style={styles.rowHint}>Give it to your rider at the door. Someone else receiving? Share it.</Text>
        </View>
        <Text
          style={styles.smallCode}
          accessibilityLabel={shown ? `Handoff code ${spoken}` : "Handoff code hidden"}
          testID="handoff-code"
        >
          {shown ? code : "••••"}
        </Text>
      </View>
      <View style={styles.actions}>
        <KitButton
          flex
          variant="outline"
          icon={shown ? "eye-off-outline" : "eye-outline"}
          label={shown ? "Hide" : "Show"}
          onPress={() => setShown((s) => !s)}
        />
        <KitButton flex variant="outline" icon="share-outline" label="Share" onPress={share} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  door: {
    padding: space.xl,
    gap: space.md,
  },
  doorKicker: {
    ...type.title,
    color: color.white,
  },
  doorHint: {
    ...type.caption,
    color: color.white,
  },
  bigCode: {
    fontFamily: font.bold,
    fontSize: 56,
    lineHeight: 64,
    letterSpacing: 14,
    color: color.white,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    marginVertical: space.sm,
  },
  payRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  payHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  payLabel: {
    ...type.label,
    color: color.white,
  },
  payValue: {
    ...type.title,
    color: color.white,
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  rowLabel: {
    ...type.label,
    color: color.text,
  },
  rowHint: {
    ...type.caption,
    color: color.textMuted,
  },
  smallCode: {
    fontFamily: font.bold,
    fontSize: 22,
    letterSpacing: 4,
    color: color.text,
    fontVariant: ["tabular-nums"],
  },
  actions: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.md,
  },
});
