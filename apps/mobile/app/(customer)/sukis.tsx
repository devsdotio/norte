import { SUKI, errandsTogetherLabel, sortSukis, sukiAvailabilityLabel, sukiFirstName } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  FadeIn,
  Icon,
  KitButton,
  Notice,
  StatusPill,
  color,
  font,
  radius,
  space,
  type,
} from "@/components/kit";
import { TIER } from "@/features/customer/catalog";
import { haptics } from "@/lib/haptics";
import { fetchMySukis, setSuki, type Suki } from "@/lib/suki";

/**
 * F9.5 — the customer's suki riders (ADR-045): who's available now and book one directly. Removing is kept out
 * of the way: press and hold a card to show Remove. Riders get here only after 3 errands together, and only by
 * the customer's choice.
 */
export default function SukisScreen() {
  const [sukis, setSukis] = useState<Suki[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The one card showing Remove (press and hold); another hold or Keep closes it.
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async (quiet: boolean) => {
    if (!quiet) setRefreshing(true);
    const result = await fetchMySukis();
    if (!quiet) setRefreshing(false);
    if (result.error) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setSukis(sortSukis(result.sukis ?? []));
  }, []);

  useEffect(() => {
    let live = true;
    void fetchMySukis().then((result) => {
      if (!live) return;
      if (result.error) setLoadError(result.error);
      else setSukis(sortSukis(result.sukis ?? []));
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <AppScreen
      stickyColor={color.blue}
      refreshing={refreshing}
      onRefresh={() => void load(false)}
      header={
        <AppHeader
          tone="blue"
          eyebrow={sukis ? `${sukis.length} of ${SUKI.maxPerCustomer}` : "Your riders"}
          title="Your suki"
          onBack={() => router.back()}
        />
      }
    >
      {loadError && sukis == null ? (
        <Card key="error">
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn't load your suki riders"
            body={loadError}
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => void load(false)} />}
          />
        </Card>
      ) : sukis == null ? (
        <Card key="loading">
          <EmptyState icon="heart-outline" loading title="Loading your suki riders…" />
        </Card>
      ) : sukis.length === 0 ? (
        <Card key="empty">
          <EmptyState
            icon="heart-outline"
            title="No suki yet"
            body={`After ${SUKI.minErrandsTogether} errands with the same rider, you can save them as your suki and book them again in one tap.`}
          />
        </Card>
      ) : (
        <View key="list" style={{ gap: space.md }}>
          {sukis.map((suki) => (
            <SukiRow
              key={suki.riderId}
              suki={suki}
              showRemove={removingId === suki.riderId}
              onToggleRemove={() => setRemovingId((id) => (id === suki.riderId ? null : suki.riderId))}
              onRemoved={() => {
                setRemovingId(null);
                setSukis((current) => (current ?? []).filter((s) => s.riderId !== suki.riderId));
              }}
            />
          ))}
          <View style={styles.tip}>
            <Icon name="hand-left-outline" size={14} color={color.textMuted} />
            <Text style={styles.tipText}>Press and hold a card to remove a suki.</Text>
          </View>
        </View>
      )}
    </AppScreen>
  );
}

function SukiRow({
  suki,
  showRemove,
  onToggleRemove,
  onRemoved,
}: {
  suki: Suki;
  showRemove: boolean;
  onToggleRemove: () => void;
  onRemoved: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tier = TIER[suki.vehicleTier] ?? { label: `Tier ${suki.vehicleTier}`, icon: "bicycle" as const };
  const name = suki.shortName;
  const first = sukiFirstName(name);
  const available = suki.availability === "available";

  async function remove() {
    setRemoving(true);
    setError(null);
    const result = await setSuki(suki.riderId, false);
    setRemoving(false);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
    onRemoved();
  }

  return (
    <Pressable
      onLongPress={onToggleRemove}
      delayLongPress={400}
      accessibilityHint="Press and hold to remove from your suki"
      accessibilityActions={[{ name: "longpress", label: showRemove ? "Hide remove" : "Remove from suki" }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "longpress") onToggleRemove();
      }}
      style={({ pressed }) => [pressed && !showRemove && styles.holding]}
    >
      <Card style={showRemove ? styles.cardRemoving : undefined}>
        <View style={styles.top}>
          <View style={styles.avatar}>
            <Icon name={tier.icon} size={22} color={color.graphite} />
          </View>
          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.detail}>
              {tier.label} · {errandsTogetherLabel(suki.errandsTogether)}
            </Text>
          </View>
          <StatusPill
            label={sukiAvailabilityLabel(suki.availability)}
            tone={available ? "blue" : "muted"}
            icon={available ? "ellipse" : undefined}
          />
        </View>

        {error ? <Notice>{error}</Notice> : null}

        {showRemove ? (
          <FadeIn>
            <View style={styles.removeBox}>
              <Text style={styles.removeText}>
                {`Remove ${name} from your suki? They won't be told. You can save them again from any errand they deliver to you.`}
              </Text>
              <View style={styles.removeActions}>
                <KitButton variant="quiet" label="Keep" onPress={onToggleRemove} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${name}`}
                  disabled={removing}
                  onPress={() => void remove()}
                  style={({ pressed }) => [styles.removeButton, pressed && { opacity: 0.85 }]}
                >
                  <Icon name="trash-outline" size={16} color={color.white} />
                  <Text style={styles.removeButtonText}>{removing ? "Removing…" : "Remove"}</Text>
                </Pressable>
              </View>
            </View>
          </FadeIn>
        ) : (
          <View style={styles.book}>
            {available ? (
              <KitButton
                variant="accent"
                icon="heart"
                label={`Book ${first}`}
                onPress={() => router.push(`/request?suki=${suki.riderId}` as Href)}
              />
            ) : (
              <Text style={styles.wait}>
                {suki.availability === "busy"
                  ? `${first} is on a job right now. You can book them once they're free.`
                  : `${first} is offline right now. They show as available when they're back.`}
              </Text>
            )}
          </View>
        )}
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  holding: {
    transform: [{ scale: 0.99 }],
  },
  cardRemoving: {
    borderWidth: 1.5,
    borderColor: color.danger,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  name: {
    ...type.label,
    fontFamily: font.bold,
    color: color.text,
  },
  detail: {
    ...type.caption,
    color: color.textMuted,
  },
  book: {
    marginTop: space.md,
  },
  wait: {
    ...type.caption,
    color: color.textMuted,
    textAlign: "center",
    paddingVertical: space.sm,
  },
  removeBox: {
    marginTop: space.md,
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
  },
  removeText: {
    ...type.caption,
    color: color.text,
  },
  removeActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: space.sm,
  },
  removeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    backgroundColor: color.danger,
  },
  removeButtonText: {
    fontFamily: font.bold,
    fontSize: 15,
    color: color.white,
  },
  tip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: space.lg,
  },
  tipText: {
    ...type.caption,
    color: color.textMuted,
  },
});
