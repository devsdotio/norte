import { useRouter, type Href } from "expo-router";
import { StyleSheet, Text } from "react-native";

import { AppHeader, AppScreen, Card, ListRow, Section, color, type } from "@/components/kit";
import { OnHoldNotice } from "@/features/customer/OnHold";
import { AccountCard } from "@/features/shared/AccountCard";
import { HelpSection } from "@/features/shared/ContactNorte";
import { SideSwitchRow } from "@/features/shared/SideSwitchRow";
import { useAuth } from "@/lib/auth-context";
import { setPrototypeCustomerOnHold } from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** Account tab: your name (riders see it), who is signed in, switching to riding (F1.13), and sign out. */
export default function AccountScreen() {
  const router = useRouter();
  const { user, profile, signOut, refreshProfile } = useAuth();
  const name = profile?.displayName.trim() ?? "";

  return (
    <AppScreen stickyColor={color.blue} header={<AppHeader tone="blue" eyebrow="Norte customer" title="Account" />}>
      {profile?.onHold ? <OnHoldNotice key="on-hold" /> : null}
      <Section key="profile" title="Your name">
        <Card flush>
          <ListRow
            icon="person-outline"
            label={name || "Add your name"}
            detail="Riders see this when they deliver to you."
            right={<Text style={styles.edit}>Edit</Text>}
            accessibilityHint="Edit your name"
            onPress={() => router.push({ pathname: "/(auth)/name", params: { edit: "1" } })}
            divider={false}
          />
        </Card>
      </Section>
      <Section key="suki" title="Your suki">
        <Card flush>
          <ListRow
            icon="heart-outline"
            iconTone="coral"
            label="Suki riders"
            detail="Riders you saved to book directly."
            onPress={() => router.push("/sukis")}
            divider={false}
          />
        </Card>
      </Section>
      <Section key="vouchers" title="Vouchers">
        <Card flush>
          <ListRow
            icon="pricetag-outline"
            iconTone="coral"
            label="Your vouchers"
            detail="Discounts on your delivery fee, and promo codes."
            onPress={() => router.push("/vouchers" as Href)}
            divider={false}
          />
        </Card>
      </Section>
      <AccountCard
        key="account"
        phone={user?.phone}
        fallback={user?.id}
        onSignOut={() => void signOut()}
        switchRow={<SideSwitchRow />}
        side="customer"
      />
      <HelpSection key="help" />
      {PROTOTYPE_MODE ? (
        <Section key="proto" title="About this build">
          <Card flush>
            <ListRow
              icon="flask-outline"
              iconTone="coral"
              label="Prototype mode"
              detail="This is sample data. Nothing you do here is saved."
            />
            <ListRow
              icon="pause-circle-outline"
              label={profile?.onHold ? "End the account hold" : "Try an account on hold"}
              detail="See what a customer sees when ops put their account on hold."
              onPress={() => {
                setPrototypeCustomerOnHold(!profile?.onHold);
                void refreshProfile();
              }}
              divider={false}
            />
          </Card>
        </Section>
      ) : null}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  edit: {
    ...type.label,
    color: color.blue,
  },
});
