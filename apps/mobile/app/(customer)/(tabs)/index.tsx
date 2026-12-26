import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  BottomBar,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Section,
  color,
  space,
} from "@/components/kit";
import { peso } from "@/features/shared/money";
import {
  HomeMapLayer,
  HomeMapLive,
  HomeMapReady,
  HomeMapRecenter,
  HomeMapWindow,
  useHomeMapCenter,
  useHomeMapRecenter,
} from "@/features/customer/HomeHeaderMap";
import { OnHoldNotice } from "@/features/customer/OnHold";
import { SukiStrip } from "@/features/customer/SukiStrip";
import { categoryRequestPath } from "@/features/stores/category-link";
import { CategoryCircles } from "@/features/stores/CategoryCircles";
import { STORE_CATEGORIES, storesFor } from "@/features/stores/data";
import { usePabiliList } from "@/features/stores/pabili-list";
import { STORE_CARD_WIDTH, StoreCard } from "@/features/stores/StoreCard";
import { useAuth } from "@/lib/auth-context";
import { useCustomerPlace } from "@/lib/customer-place-context";
import type { PabiliCategory } from "@/lib/errands";
import { useNearbyRiders } from "@/lib/nearby-riders";
import { fetchMySukis, type Suki } from "@/lib/suki";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/**
 * Customer Home: live map of riders ready now (header) and categories. The sample stores are for prototype builds;
 * in a live build a category opens the request form (the real store list is F2.7).
 */
export default function CustomerHomeScreen() {
  const list = usePabiliList();
  const { place } = useCustomerPlace();
  const { profile } = useAuth();
  const [category, setCategory] = useState<string | null>(null);

  const stores = useMemo(() => storesFor(category), [category]);

  const openRequest = () => router.push("/request" as Href);
  // The customer's own position (or saved pin): the map centres on it and riders are counted around it.
  const me = useHomeMapCenter(place);
  const nearby = useNearbyRiders(me.center);
  const mapRecenter = useHomeMapRecenter();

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
      // Logo row + a strip of the map stay pinned at the top while the page scrolls.
      headerPinnedHeight={176}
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
      // Always above the tab bar: riders are ready now, book one. A started Pabili list sits on top of it.
      bottomBar={
        <View style={{ gap: space.sm }}>
          {list.count > 0 ? (
            <BottomBar>
              <KitButton
                variant="accent"
                icon="basket"
                label={`Shopping list · ${list.count} item${list.count === 1 ? "" : "s"}`}
                trailing={`~${peso(list.approxTotalPhp)}`}
                onPress={openRequest}
              />
            </BottomBar>
          ) : null}
          <HomeMapReady
            summary={nearby.summary}
            onBook={(kind) => router.push(`/request?kind=${kind}` as Href)}
          />
        </View>
      }
    >
      {profile?.onHold ? <OnHoldNotice key="on-hold" /> : null}
      {sukis.length > 0 ? (
        <Section
          key="sukis"
          title="Your suki"
          action={{ label: "Manage", onPress: () => router.push("/sukis" as Href) }}
        >
          <SukiStrip sukis={sukis} onBook={(suki) => router.push(`/request?suki=${suki.riderId}` as Href)} />
        </Section>
      ) : null}

      <Section key="categories" title="Categories">
        {PROTOTYPE_MODE ? (
          <CategoryCircles categories={STORE_CATEGORIES} selected={category} onSelect={setCategory} />
        ) : (
          <CategoryCircles
            asLinks
            categories={STORE_CATEGORIES}
            selected={null}
            onSelect={(value) => {
              if (value) router.push(categoryRequestPath(value as PabiliCategory | "palengke") as Href);
            }}
          />
        )}
      </Section>

      {PROTOTYPE_MODE ? (
        <Section
          key="stores"
          title="Popular near you"
          hint="Swipe for more. A rider can also buy from anywhere else in Bogo."
        >
          {stores.length === 0 ? (
            <Card>
              <EmptyState
                icon="storefront-outline"
                title="No stores in this category"
                body="Try another category, or describe the errand and a rider will find it."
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
              contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl, paddingVertical: space.sm }}
            >
              {stores.map((s) => (
                <StoreCard key={s.id} store={s} onPress={() => router.push(`/store/${s.id}` as Href)} />
              ))}
            </ScrollView>
          )}
        </Section>
      ) : null}

      <Card key="any" flush>
        <ListRow
          icon="create-outline"
          iconTone="coral"
          label="Describe any errand"
          detail={
            PROTOTYPE_MODE
              ? "Not listed? Tell us what you need and a rider buys it for you."
              : "Tell us what you need and a rider buys it for you."
          }
          divider={false}
          onPress={openRequest}
        />
      </Card>

      {/* Room so the last row scrolls clear of the floating service card. */}
      <View key="clear-services" style={{ height: 24 }} />
    </AppScreen>
  );
}
