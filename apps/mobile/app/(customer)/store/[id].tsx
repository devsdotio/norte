import { router, useLocalSearchParams, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AppScreen,
  BottomBar,
  Card,
  Chip,
  EmptyState,
  Icon,
  KitButton,
  TOUCH,
  color,
  depth,
  sheen,
  font,
  space,
  type,
  usePressDepth,
  type IconName,
} from "@/components/kit";
import { peso } from "@/features/shared/money";
import { findStore } from "@/features/stores/data";
import { usePabiliList } from "@/features/stores/pabili-list";
import { PickCard } from "@/features/stores/PickCard";
import { StoreBanner } from "@/features/stores/StoreBanner";
import { deliveryFromLabel, fetchDeliveryFromCentavos } from "@/lib/zone-fare";

const BANNER = 200;
const LOGO = 84;

/** Store page: banner, logo, stats, how Pabili works here, and suggested picks. */
export default function StoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = findStore(id);
  const list = usePabiliList();
  const insets = useSafeAreaInsets();
  const [section, setSection] = useState<string>("All");
  const [saved, setSaved] = useState(false);
  const [fromCentavos, setFromCentavos] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void fetchDeliveryFromCentavos().then((centavos) => {
      if (live) setFromCentavos(centavos);
    });
    return () => {
      live = false;
    };
  }, []);

  const sections = useMemo(
    () => (store ? ["All", ...Array.from(new Set(store.picks.map((p) => p.section)))] : []),
    [store],
  );

  if (!store) {
    return (
      <AppScreen>
        <Card key="missing">
          <EmptyState
            icon="storefront-outline"
            title="Store not found"
            body="It may have been removed from the directory."
            action={<KitButton label="Back to Home" onPress={() => router.navigate("/")} />}
          />
        </Card>
      </AppScreen>
    );
  }

  const picks = section === "All" ? store.picks : store.picks.filter((p) => p.section === section);
  const listHere = list.store?.id === store.id && list.count > 0;
  const back = () => (router.canGoBack() ? router.back() : router.navigate("/"));
  const fromLabel = deliveryFromLabel(fromCentavos);

  return (
    <AppScreen
      header={
        <View>
          <StoreBanner tone={store.tone} icon={store.icon} height={BANNER + insets.top} />
          <View style={[styles.topActions, { top: insets.top + space.md }]}>
            <GlassButton icon="arrow-back" label="Back" onPress={back} />
            <GlassButton
              icon={saved ? "heart" : "heart-outline"}
              label={saved ? "Remove from saved" : "Save store"}
              onPress={() => setSaved((v) => !v)}
              active={saved}
            />
          </View>
          <View style={styles.logoWrap}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>{store.name.charAt(0)}</Text>
            </View>
          </View>
        </View>
      }
      bottomBar={
        listHere ? (
          <BottomBar>
            <KitButton
              variant="accent"
              icon="basket"
              label={`Pabili list · ${list.count} item${list.count === 1 ? "" : "s"}`}
              trailing={`~${peso(list.approxTotalPhp)}`}
              onPress={() => router.push("/request" as Href)}
            />
          </BottomBar>
        ) : undefined
      }
    >
      <View key="identity" style={styles.identity}>
        <Text accessibilityRole="header" style={styles.name}>
          {store.name}
        </Text>
        <Text style={styles.tagline}>{store.tagline}</Text>

        <View style={styles.stats}>
          <Stat value={store.rating.toFixed(1)} label="Rating" icon="star" />
          <View style={styles.statDivider} />
          <Stat value={String(store.picks.length)} label="Popular picks" />
          <View style={styles.statDivider} />
          <Stat value={`${store.etaMin[0]}–${store.etaMin[1]}`} label="Minutes" />
        </View>

        <View style={styles.actions}>
          <KitButton
            flex
            variant="accent"
            icon="basket-outline"
            label="Pabili here"
            onPress={() => router.push(`/request?store=${encodeURIComponent(store.name)}` as Href)}
          />
        </View>
      </View>

      <Card key="how" style={styles.how}>
        <View style={styles.howIcon}>
          <Icon name="bicycle" size={22} color={color.graphite} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.howTitle}>A rider buys it for you</Text>
          <Text style={styles.howBody}>
            {`${fromLabel ? `${fromLabel}. ` : ""}Prices are approximate: you pay the receipt total at the door.`}
          </Text>
        </View>
      </Card>

      <View key="picks">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.xl, paddingVertical: space.xs }}
          style={{ marginHorizontal: -space.xl, marginBottom: space.md }}
          accessibilityRole="radiogroup"
        >
          {sections.map((s) => (
            <Chip key={s} label={s} selected={section === s} onPress={() => setSection(s)} />
          ))}
        </ScrollView>
        <View style={styles.grid}>
          {picks.map((p) => (
            <View key={p.id} style={styles.cell}>
              <PickCard
                pick={p}
                qty={list.store?.id === store.id ? list.qtyOf(p.id) : 0}
                onAdd={() => list.add(store, p)}
                onRemove={() => list.remove(p.id)}
              />
            </View>
          ))}
        </View>
      </View>
    </AppScreen>
  );
}

function Stat({ value, label, icon }: { value: string; label: string; icon?: IconName }) {
  return (
    <View style={styles.stat}>
      <View style={styles.statValueRow}>
        {icon ? <Icon name={icon} size={16} color={color.coral} /> : null}
        <Text style={styles.statValue}>{value}</Text>
      </View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function GlassButton({
  icon,
  label,
  onPress,
  active,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  const press = usePressDepth({ maxTilt: 0, sink: 0.88 });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      onLayout={press.onLayout}
    >
      <Animated.View style={[styles.glass, press.style]}>
        <Icon name={icon} size={20} color={active ? color.coral : color.white} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  topActions: {
    position: "absolute",
    left: space.xl,
    right: space.xl,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  glass: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.graphiteRaised,
    borderWidth: 1,
    borderColor: color.graphiteBorder,
    boxShadow: depth.tile,
    backgroundImage: sheen.dark,
  },
  logoWrap: {
    alignItems: "center",
    marginTop: -LOGO / 2,
    zIndex: 2,
  },
  logo: {
    width: LOGO,
    height: LOGO,
    borderRadius: LOGO / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
    borderWidth: 4,
    borderColor: color.background,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  logoText: {
    fontSize: 36,
    fontFamily: font.extrabold,
    color: color.graphite,
  },
  identity: {
    alignItems: "center",
    marginTop: -space.sm,
  },
  name: {
    ...type.title,
    color: color.text,
    textAlign: "center",
  },
  tagline: {
    ...type.caption,
    color: color.textMuted,
    textAlign: "center",
    marginTop: space.xs,
  },
  stats: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    marginTop: space.xl,
  },
  stat: {
    flex: 1,
    alignItems: "center",
  },
  statValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
  },
  statValue: {
    ...type.title,
    color: color.text,
  },
  statLabel: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 32,
    backgroundColor: color.border,
  },
  actions: {
    flexDirection: "row",
    alignSelf: "stretch",
    gap: space.sm,
    marginTop: space.xl,
  },
  how: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  howIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
  },
  howTitle: {
    ...type.label,
    color: color.text,
  },
  howBody: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginHorizontal: -space.xs - 2,
  },
  cell: {
    width: "50%",
    padding: space.xs + 2,
  },
});
