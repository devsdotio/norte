import { storeCategoryLabel } from "@norte/shared";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NorteArt } from "@/components/art";
import {
  AppScreen,
  BottomBar,
  Card,
  EmptyState,
  HeaderCorners,
  Icon,
  KitButton,
  ListRow,
  TOUCH,
  color,
  font,
  radius,
  space,
  type,
  usePressDepth,
  type IconName,
} from "@/components/kit";
import { useHeaderCollapse } from "@/components/kit/AppScreen";
import { NorteMap } from "@/features/map/NorteMap";
import { storeLook } from "@/features/stores/categories";
import { StoreBanner } from "@/features/stores/StoreBanner";
import { fetchStore, type DirectoryStore } from "@/lib/stores";
import { deliveryFromLabel, fetchDeliveryFromCentavos } from "@/lib/zone-fare";

const BANNER = 200;
const LOGO = 84;
/** The bar left at the top on scroll (below the status bar): the Back button and its margins. */
const PINNED = TOUCH + space.md * 2;
/** How far the header scrolls before only the bar is left. */
const COLLAPSE = BANNER + LOGO / 2 - PINNED;

/**
 * Store page (F2.7): what ops listed about the store, where it is, and "Order from here", which opens the Pabili
 * with this store picked. No menu or prices: the rider buys what the customer describes (merchants are Phase 2).
 */
export default function StoreScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // undefined while loading, null when it isn't there (hidden, merged or never existed).
  const [store, setStore] = useState<DirectoryStore | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [fromCentavos, setFromCentavos] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    setError(null);
    void fetchStore(id).then((result) => {
      if (!live) return;
      if (result.error) setError(result.error);
      else setStore(result.store ?? null);
    });
    return () => {
      live = false;
    };
  }, [id, tick]);

  useEffect(() => {
    let live = true;
    void fetchDeliveryFromCentavos().then((centavos) => {
      if (live) setFromCentavos(centavos);
    });
    return () => {
      live = false;
    };
  }, []);

  const back = () => (router.canGoBack() ? router.back() : router.navigate("/"));

  if (error && store === undefined) {
    return (
      <AppScreen>
        <Card key="error">
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
            title="This store didn't load"
            body={error}
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => setTick((t) => t + 1)} />}
          />
        </Card>
      </AppScreen>
    );
  }
  if (store === undefined) {
    return (
      <AppScreen>
        <Card key="loading">
          <EmptyState icon="storefront-outline" title="Loading the store…" body="One moment." />
        </Card>
      </AppScreen>
    );
  }
  if (!store) {
    return (
      <AppScreen>
        <Card key="missing">
          <EmptyState
            icon="storefront-outline"
            art={<NorteArt name="empty" size={180} label="" />}
            title="Store not found"
            body="It may have been removed from the directory."
            action={<KitButton label="Back to Home" onPress={() => router.navigate("/")} />}
          />
        </Card>
      </AppScreen>
    );
  }

  const look = storeLook(store.category);
  const fromLabel = deliveryFromLabel(fromCentavos);
  const order = () => router.push(`/request?storeId=${encodeURIComponent(store.id)}` as Href);

  return (
    <AppScreen
      header={
        <StoreHeader name={store.name} icon={look.icon} onBack={back} />
      }
      headerPinnedHeight={PINNED}
      bottomBar={
        <BottomBar>
          <KitButton variant="accent" icon="basket-outline" label="Order from here" onPress={order} />
        </BottomBar>
      }
    >
      <View key="identity" style={styles.identity}>
        <Text accessibilityRole="header" style={styles.name}>
          {store.name}
        </Text>
        <Text style={styles.tagline}>{storeCategoryLabel(store.category)}</Text>
      </View>

      <Card key="details" flush style={{ overflow: "hidden" }}>
        {store.note ? <ListRow icon="location-outline" label={store.note} detail="Landmark" /> : null}
        {store.hours ? <ListRow icon="time-outline" label={store.hours} detail="Usually open" /> : null}
        {store.status === "pending" ? (
          <ListRow icon="hourglass-outline" label="Added by you" detail="Only you see it until Norte lists it" divider={false} />
        ) : null}
        <NorteMap
          initialCenter={store.location}
          initialZoom={16}
          interactive={false}
          pins={[{ id: "store", kind: "pickup", ...store.location }]}
          style={styles.map}
          accessibilityLabel={`Map of ${store.name}`}
        />
      </Card>

      <Card key="how" style={styles.how}>
        <View style={styles.howIcon}>
          <Icon name="bicycle" size={22} color={color.graphite} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.howTitle}>A rider buys it for you</Text>
          <Text style={styles.howBody}>
            {`${fromLabel ? `${fromLabel}. ` : ""}Tell us what to buy; you pay the receipt total at the door.`}
          </Text>
        </View>
      </Card>
    </AppScreen>
  );
}

/** Banner and logo; on scroll it shrinks to a blue bar with Back and the store's name. */
function StoreHeader({
  name,
  icon,
  onBack,
}: {
  name: string;
  icon: IconName;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const collapse = useHeaderCollapse();
  const stay = collapse ? { transform: [{ translateY: collapse }] } : null;
  const barIn = collapse
    ? { opacity: collapse.interpolate({ inputRange: [COLLAPSE - 70, COLLAPSE - 10], outputRange: [0, 1], extrapolate: "clamp" as const }) }
    : styles.barHidden;
  return (
    <View>
      <View>
        <StoreBanner icon={icon} height={BANNER + insets.top} />
        <HeaderCorners />
      </View>
      <View style={styles.logoWrap}>
        <View style={styles.logo}>
          <Text style={styles.logoText}>{name.charAt(0)}</Text>
        </View>
      </View>
      {/* The page's own heading already says the name. */}
      <Animated.View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        // Taller than the bar by its corners: Android clips a fading view to its own box.
        style={[styles.bar, { height: PINNED + insets.top + radius.xl }, stay, barIn]}
      >
        <View style={[styles.barFill, { height: PINNED + insets.top, paddingTop: insets.top }]}>
          <Text style={styles.barTitle} numberOfLines={1} maxFontSizeMultiplier={1.4}>
            {name}
          </Text>
          <HeaderCorners />
        </View>
      </Animated.View>
      <Animated.View style={[styles.topActions, { top: insets.top + space.md }, stay]}>
        <GlassButton icon="arrow-back" label="Back" onPress={onBack} />
      </Animated.View>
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
  const press = usePressDepth({ sink: 0.88 });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
    >
      <Animated.View style={[styles.glass, press.style]}>
        <Icon name={icon} size={20} color={active ? color.coral : color.white} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 3,
  },
  barFill: {
    justifyContent: "center",
    paddingLeft: space.xl + TOUCH + space.md,
    paddingRight: space.xl,
    backgroundColor: color.blue,
  },
  barHidden: {
    opacity: 0,
  },
  barTitle: {
    ...type.title,
    color: color.white,
  },
  topActions: {
    position: "absolute",
    zIndex: 4,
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
  map: {
    height: 160,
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
});
