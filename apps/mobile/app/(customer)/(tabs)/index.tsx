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
  Icon,
  KitButton,
  ListRow,
  Section,
  TextField,
  color,
  depth,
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
      header={
        <AppHeader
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
              <View style={styles.promoRow}>
                <Text style={styles.promoBig}>{`₱${PHASE1_BOGO.deliveryFeeBasePhp}`}</Text>
                <Text style={styles.promoTag}>{"FLAT\nDELIVERY"}</Text>
              </View>
              <Text style={styles.promoSub}>Any Pabili in Bogo City proper — your rider shops, you pay at the door.</Text>
            </View>
            <View style={styles.promoArt} importantForAccessibility="no-hide-descendants">
              <View style={styles.promoDisc}>
                <Icon name="basket" size={40} color={color.graphite} />
              </View>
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
        hint="Suggested stores — your rider can buy from anywhere in Bogo."
      >
        {stores.length === 0 ? (
          <Card>
            <EmptyState
              icon="storefront-outline"
              title="No stores match"
              body="Try another name or category — or describe the errand and a rider will find it."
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
  promo: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    marginBottom: space.xl,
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
    color: color.coral,
  },
  promoTag: {
    ...type.label,
    fontFamily: font.extrabold,
    lineHeight: 18,
    color: color.white,
  },
  promoSub: {
    ...type.caption,
    color: color.onGraphite,
    marginTop: space.xs,
  },
  promoArt: {
    width: 92,
    height: 92,
    alignItems: "center",
    justifyContent: "center",
  },
  promoDisc: {
    width: 84,
    height: 84,
    borderRadius: radius.xl,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
    boxShadow: depth.buttonAccent,
    transform: [{ rotate: "-10deg" }],
  },
});
