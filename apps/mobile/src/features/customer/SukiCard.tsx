import { SUKI, errandsTogetherLabel, sukiUnlockHint } from "@norte/shared";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Card, FadeIn, Icon, KitButton, Notice, color, font, space, type } from "@/components/kit";
import type { SukiState } from "@/lib/suki";

type SukiCardProps = {
  state: SukiState;
  /** Saves the rider as suki; resolves with an error sentence, or null when it went through. */
  onAdd: () => Promise<string | null>;
  /** Opens the suki list. */
  onManage: () => void;
};

/**
 * F9.5 — under a delivered errand: the rider's name, and once 3 errands together are delivered, a choice to
 * save them as suki (ADR-045). Before that, one quiet line counts down. Nothing is saved without a tap.
 */
export function SukiCard({ state, onAdd, onManage }: SukiCardProps) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = state.shortName;

  if (state.isSuki) {
    return (
      <FadeIn>
        <Card style={styles.row} accessibilityLabel={`${name} is your suki. Book them again from Home.`}>
          <View style={styles.badge}>
            <Icon name="heart" size={18} color={color.coral} />
          </View>
          <View style={styles.text}>
            <Text style={styles.title}>{name} is your suki</Text>
            <Text style={styles.detail}>Book them again in one tap from Home.</Text>
          </View>
          <KitButton variant="quiet" label="Manage" onPress={onManage} />
        </Card>
      </FadeIn>
    );
  }

  const hint = sukiUnlockHint({ errandsTogether: state.errandsTogether, isSuki: false, name });
  if (hint) {
    return (
      <View style={styles.hintRow} accessible accessibilityLabel={`Your rider was ${name}. ${hint}.`}>
        <Icon name="heart-outline" size={16} color={color.textMuted} />
        <Text style={styles.hint}>
          Your rider was <Text style={styles.hintName}>{name}</Text>. {hint}.
        </Text>
      </View>
    );
  }

  if (state.errandsTogether < SUKI.minErrandsTogether) return null;

  if (!state.canAdd) {
    // 3+ errands but the server says no: the list is full.
    return (
      <Card style={styles.row}>
        <View style={styles.badge}>
          <Icon name="heart-outline" size={18} color={color.coral} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>Your suki list is full</Text>
          <Text style={styles.detail}>
            Remove one of your {SUKI.maxPerCustomer} suki riders to save {name}.
          </Text>
        </View>
        <KitButton variant="quiet" label="Manage" onPress={onManage} />
      </Card>
    );
  }

  async function add() {
    setSending(true);
    setError(null);
    const failed = await onAdd();
    setSending(false);
    if (failed) setError(failed);
  }

  return (
    <Card>
      <View style={styles.head}>
        <View style={styles.badge}>
          <Icon name="heart" size={18} color={color.coral} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>Make {name} your suki?</Text>
          <Text style={styles.detail}>
            {errandsTogetherLabel(state.errandsTogether)}. Save {name} to book them again in one tap from Home.
          </Text>
        </View>
      </View>
      {error ? <Notice>{error}</Notice> : null}
      <View style={{ marginTop: space.md }}>
        <KitButton
          variant="outline"
          icon="heart-outline"
          label={`Make ${name} your suki`}
          onPress={() => void add()}
          loading={sending}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  head: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
  },
  badge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    ...type.label,
    fontFamily: font.semibold,
    color: color.text,
  },
  detail: {
    ...type.caption,
    color: color.textMuted,
  },
  hintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.xs,
  },
  hint: {
    ...type.caption,
    color: color.textMuted,
    flex: 1,
  },
  hintName: {
    fontFamily: font.semibold,
    color: color.text,
  },
});
