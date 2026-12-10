import { PHASE1_BOGO } from "@norte/shared";
import { router, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  BottomBar,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Section,
  TextField,
  color,
  depth,
  sheen,
  font,
  radius,
  space,
  type,
} from "@/components/kit";
import { peso } from "@/features/shared/money";
import { CategoryCircles } from "@/features/stores/CategoryCircles";
import { STORE_CATEGORIES, storesFor } from "@/features/stores/data";
import { usePabiliList } from "@/features/stores/pabili-list";
import { StoreCard } from "@/features/stores/StoreCard";
import { useCustomerPlace } from "@/lib/customer-place-context";

/** Customer Home: delivery promo, search, categories and nearby stores. */
export default function CustomerHomeScreen() {
  const list = usePabiliList();
  const { place } = useCustomerPlace();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const stores = useMemo(() => {
    const q = query.trim().toLowerCase();
    return storesFor(category).filter(
      (s) => !q || `${s.name} ${s.tagline} ${s.area}`.toLowerCase().includes(q),
    );
  }, [query, category]);

  const openRequest = () => router.push("/request" as Href);

  return (
    <AppScreen
      stickyColor={color.blue}
      header={
        <AppHeader
          tone="blue"
          brand
          eyebrow={place ? "Delivering to" : "Set your drop-off"}
          eyebrowIcon="location"
          title={place ? `Brgy. ${place.barangay}` : "Bogo City"}
          onTitlePress={() => router.push("/(auth)/location?edit=1" as Href)}
          titleActionLabel={
            place ? `Delivering to Barangay ${place.barangay}. Change your place` : "Add your place"
          }
        >
          <View style={styles.promo}>
            <View style={styles.promoText}>
              {/* "From": the fee is set per zone by ops (flat, per km or bands), so
                  the base is the floor, never a promise of a flat price (ADR-026). */}
              <View
                style={styles.promoRow}
                accessible
                accessibilityLabel={`Delivery from ${peso(PHASE1_BOGO.deliveryFeeBasePhp)}`}
              >
                <Text style={styles.promoTag}>{"Delivery\nfrom"}</Text>
                <Text style={styles.promoBig}>{peso(PHASE1_BOGO.deliveryFeeBasePhp)}</Text>
              </View>
              <Text style={styles.promoSub}>Any Pabili in Bogo City proper. Your rider shops, you pay at the door.</Text>
            </View>
          </View>
          <TextField
            icon="search"
            value={query}
            onChangeText={setQuery}
            placeholder="Search stores near you"
            accessibilityLabel="Search stores"
            returnKeyType="search"
          />
        </AppHeader>
      }
      bottomBar={
        list.count > 0 ? (
          <BottomBar>
            <KitButton
              variant="accent"
              icon="basket"
              label={`Pabili list · ${list.count} item${list.count === 1 ? "" : "s"}`}
              trailing={`~${peso(list.approxTotalPhp)}`}
              onPress={openRequest}
            />
          </BottomBar>
        ) : undefined
      }
    >
      <Section key="categories" title="Categories">
        <CategoryCircles categories={STORE_CATEGORIES} selected={category} onSelect={setCategory} />
      </Section>

      <Section
        key="stores"
        title="Popular near you"
        hint="Suggested stores. Your rider can also buy from anywhere else in Bogo."
      >
        {stores.length === 0 ? (
          <Card>
            <EmptyState
              icon="storefront-outline"
              title="No stores match"
              body="Try another name or category, or describe the errand and a rider will find it."
            />
          </Card>
        ) : (
          <View style={{ gap: space.lg }}>
            {stores.map((s) => (
              <StoreCard key={s.id} store={s} onPress={() => router.push(`/store/${s.id}` as Href)} />
            ))}
          </View>
        )}
      </Section>

      <Card key="any" flush>
        <ListRow
          icon="create-outline"
          iconTone="coral"
          label="Describe any errand"
          detail="Not listed? Tell us what you need and a rider buys it for you."
          divider={false}
          onPress={openRequest}
        />
      </Card>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  // The hero card: the delivery offer as a raised coral tile on the blue header.
  promo: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginBottom: space.xl,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    backgroundImage: sheen.coral,
  },
  promoText: {
    flex: 1,
    minWidth: 0,
  },
  promoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  promoBig: {
    fontSize: 46,
    lineHeight: 50,
    fontFamily: font.extrabold,
    letterSpacing: -1.5,
    color: color.graphite,
  },
  promoTag: {
    ...type.label,
    fontFamily: font.extrabold,
    lineHeight: 18,
    color: color.graphite,
  },
  promoSub: {
    ...type.caption,
    color: color.graphite,
    marginTop: space.xs,
  },
});
