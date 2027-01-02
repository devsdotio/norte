import { STORE_RULES, orderByPopularity } from "@norte/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  FadeIn,
  KitButton,
  Section,
  color,
  space,
  staggerDelay,
} from "@/components/kit";
import { LiveErrandCard } from "@/features/customer/ActivityCards";
import {
  HomeMapLayer,
  HomeMapLive,
  HomeMapReady,
  HomeMapRecenter,
  HomeMapWindow,
  useHomeMapCenter,
  useHomeMapRecenter,
} from "@/features/customer/HomeHeaderMap";
import { DescribeErrandCard } from "@/features/customer/DescribeErrandCard";
import { ideasFor } from "@/features/customer/home-ideas";
import { IdeaStrip } from "@/features/customer/IdeaStrip";
import { OnHoldNotice } from "@/features/customer/OnHold";
import { SukiStrip } from "@/features/customer/SukiStrip";
import { useOpenErrands } from "@/features/customer/use-open-errands";
import { categoryRequestPath } from "@/features/stores/category-link";
import { CategoryCircles } from "@/features/stores/CategoryCircles";
import { STORE_CATEGORIES } from "@/features/stores/categories";
import { useStoreDirectory } from "@/features/stores/use-store-directory";
import { STORE_CARD_WIDTH, StoreCard } from "@/features/stores/StoreCard";
import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import type { PabiliCategory } from "@/lib/errands";
import { useNearbyRiders } from "@/lib/nearby-riders";
import { fetchMySukis, type Suki } from "@/lib/suki";

/**
 * Customer Home: live map of riders ready now (header), categories, and the stores ops listed in the zone (F2.7).
 * A category filters the stores; any errand can still be described from scratch.
 */
export default function CustomerHomeScreen() {
  const { place } = useCustomerPlace();
  const { profile } = useAuth();
  const [category, setCategory] = useState<string | null>(null);

  const directory = useStoreDirectory();
  const stores = useMemo(
    // Popular across Bogo first (F2.7), then by name.
    () =>
      orderByPopularity(
        (directory.stores ?? []).filter((s) => s.status === "listed" && (category == null || s.category === category)),
        directory.popularIds,
      ),
    [directory.stores, directory.popularIds, category],
  );
  const popularBadged = useMemo(
    () => new Set(directory.popularIds.slice(0, STORE_RULES.popularBadged)),
    [directory.popularIds],
  );

  // The customer's own position (or saved pin): the map centres on it and riders are counted around it.
  const me = useHomeMapCenter(place);
  const nearby = useNearbyRiders(me.center);
  const mapRecenter = useHomeMapRecenter();
  const openErrands = useOpenErrands();

  // Ready-made lists for this time of day, picked again each time Home shows.
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(useCallback(() => setNow(new Date()), []));
  const moment = useMemo(() => ideasFor(now), [now]);

  // F9.5 — the customer's suki riders, fresh each time Home shows (availability changes by the minute).
  const [sukis, setSukis] = useState<Suki[]>([]);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void fetchMySukis().then((result) => {
        // A failed load keeps the last row; the row is a shortcut, not the only way to book.
        if (live && result.sukis) setSukis(result.sukis);
      });
      return () => {
        live = false;
      };
    }, []),
  );

  return (
    <AppScreen
      stickyColor={color.blue}
      // Only the logo row stays pinned while the page scrolls, as on rider Home.
      headerPinnedHeight={72}
      header={
        <AppHeader
          tone="blue"
          brand
          titleInBrandRow
          brandAside={<HomeMapRecenter onPress={mapRecenter.bump} />}
          // The whole header is the map; everything in it floats above.
          background={<HomeMapLayer place={place} me={me} summary={nearby.summary} recenter={mapRecenter.recenter} />}
          eyebrow={place ? "Your place" : "Set your place"}
          eyebrowIcon="location"
          title={place ? `Brgy. ${place.barangay}` : "Bogo City"}
          onTitlePress={() => router.push("/(auth)/location?edit=1" as Href)}
          titleActionLabel={
            place ? `Your place: Barangay ${place.barangay}. Change your place` : "Add your place"
          }
        >
          <HomeMapWindow>
            <HomeMapLive summary={nearby.summary} error={nearby.error} />
          </HomeMapWindow>
        </AppHeader>
      }
      aboveTabBar
      // Always above the tab bar: riders are ready, book one. Not on hold: the server refuses a new errand (F1.2).
      bottomBar={
        profile?.onHold ? undefined : (
          <HomeMapReady summary={nearby.summary} onBook={(kind) => router.push(`/request?kind=${kind}` as Href)} />
        )
      }
    >
      {profile?.onHold ? <OnHoldNotice key="on-hold" /> : null}
      {openErrands.length > 0 ? (
        <View key="in-progress" style={{ gap: space.md }}>
          {openErrands.map((e) => (
            <LiveErrandCard
              key={e.id}
              compact
              errand={e}
              onOpen={() => router.push(`/request?errand=${e.id}` as Href)}
            />
          ))}
        </View>
      ) : null}
      {sukis.length > 0 ? (
        <Section
          key="sukis"
          title="Your suki"
          action={{ label: "Manage", onPress: () => router.push("/sukis" as Href) }}
        >
          <SukiStrip sukis={sukis} onBook={(suki) => router.push(`/request?suki=${suki.riderId}` as Href)} />
        </Section>
      ) : null}

      {/* Not on hold: the server refuses a new errand (F1.2). */}
      {profile?.onHold ? null : (
        <Section key="ideas" title={moment.title} hint="Tap one to start with the list filled in. Change anything.">
          <IdeaStrip ideas={moment.ideas} onPick={(idea) => router.push(`/request?idea=${idea.id}` as Href)} />
        </Section>
      )}

      <Section key="categories" title="Categories">
        <CategoryCircles categories={STORE_CATEGORIES} selected={category} onSelect={setCategory} />
      </Section>
      <Section key="stores" title="Stores in Bogo" hint="Swipe for more. A rider can also buy from anywhere else in Bogo.">
        {directory.stores == null ? (
          <Card>
            <EmptyState icon="storefront-outline" title="Loading stores…" body="One moment." />
          </Card>
        ) : directory.error && stores.length === 0 ? (
          <Card>
            <EmptyState
              icon="cloud-offline-outline"
              art={<NorteArt name="offline" size={160} label="" />}
              title="Stores didn't load"
              body={directory.error}
              action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={directory.reload} />}
            />
          </Card>
        ) : stores.length === 0 ? (
          <Card>
            <EmptyState
              icon="storefront-outline"
              art={<NorteArt name="empty" size={180} label="" />}
              title={category ? "No stores listed in this category yet" : "No stores listed yet"}
              body="Describe the errand and a rider will find it."
              action={
                <KitButton
                  variant="outline"
                  label="Describe the errand"
                  onPress={() =>
                    router.push(
                      (category ? categoryRequestPath(category as PabiliCategory | "palengke") : "/request") as Href,
                    )
                  }
                />
              }
            />
          </Card>
        ) : (
          // One short row that scrolls sideways, edge to edge; cards snap into place.
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            snapToInterval={STORE_CARD_WIDTH + space.md}
            snapToAlignment="start"
            style={{ marginHorizontal: -space.xl }}
            contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl }}
          >
            {stores.map((s, i) => (
              <FadeIn key={s.id} delay={staggerDelay(i)}>
                <StoreCard
                  store={s}
                  popular={popularBadged.has(s.id)}
                  onPress={() => router.push(`/store/${s.id}` as Href)}
                />
              </FadeIn>
            ))}
          </ScrollView>
        )}
      </Section>

      <DescribeErrandCard key="any" onPress={() => router.push("/request" as Href)} />

      {/* Room so the last row scrolls clear of the floating service card. */}
      <View key="clear-services" style={{ height: 24 }} />
    </AppScreen>
  );
}
