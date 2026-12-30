import { SUKI, errandsTogetherLabel, sortSukis, sukiAvailabilityLabel, sukiFirstName } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { HeaderPigeon, NorteArt } from "@/components/art";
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
  TOUCH,
  color,
  font,
  radius,
  space,
  type,
} from "@/components/kit";
import { TIER } from "@/features/customer/catalog";
import { haptics } from "@/lib/haptics";
import { fetchMySukis, setSuki, type Suki } from "@/lib/suki";
import { goBack } from "@/lib/go-back";

/**
 * F9.5 — the customer's suki riders (ADR-045): who's available now and book one directly. Each card
 * has a small Remove button, which asks first. Riders get here only after 3 errands together, and only by
 * the customer's choice.
 */
export default function SukisScreen() {
  const [sukis, setSukis] = useState<Suki[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // The one card asking "Remove?"; Keep closes it.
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
      pinHeader
      stickyColor={color.blue}
      refreshing={refreshing}
      onRefresh={() => void load(false)}
      header={
        <AppHeader
          tone="blue"
          eyebrow={sukis ? `${sukis.length} of ${SUKI.maxPerCustomer}` : "Your riders"}
          title="Your suki"
          right={<HeaderPigeon name="verified" />}
          onBack={() => goBack("/(customer)/(tabs)/account")}
        />
      }
    >
      {loadError && sukis == null ? (
        <Card key="error">
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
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
            art={<NorteArt name="empty" size={180} label="" />}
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
              <KitButton
                variant="danger"
                icon="trash-outline"
                label={`Remove ${first}`}
                onPress={() => void remove()}
                loading={removing}
              />
              <KitButton variant="quiet" label="Keep" onPress={onToggleRemove} disabled={removing} />
            </View>
          </View>
        </FadeIn>
      ) : (
        <View style={styles.book}>
          {available ? (
            <KitButton
              variant="accent"
              flex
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name} from your suki`}
            onPress={onToggleRemove}
            style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}
          >
            <Icon name="trash-outline" size={20} color={color.textMuted} />
          </Pressable>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  remove: {
    width: TOUCH,
    height: TOUCH,
    alignItems: "center",
    justifyContent: "center",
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
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    marginTop: space.md,
  },
  wait: {
    ...type.caption,
    flex: 1,
    color: color.textMuted,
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
  // Like kit Dialog actions: the chosen action first, the way out below it.
  removeActions: {
    gap: space.sm,
  },
});
