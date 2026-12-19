import { View } from "react-native";

import { AppHeader, AppScreen, Notice, Section, color } from "@/components/kit";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { ON_HOLD_TEXT } from "@/lib/customer-hold";

export { isOnHoldError } from "@/lib/customer-hold";

/** Shown on Home and Account while the account is on hold (F1.2). */
export function OnHoldNotice() {
  return (
    <View>
      <Notice>{ON_HOLD_TEXT}</Notice>
      <ContactNorte compact />
    </View>
  );
}

/** In place of the request form: the customer learns before filling it in, not after. */
export function OnHoldScreen({ onBack }: { onBack: () => void }) {
  return (
    <AppScreen
      stickyColor={color.blue}
      header={<AppHeader tone="blue" eyebrow="New errand" title="Account on hold" onBack={onBack} />}
    >
      <Section title="Why you can't order">
        <OnHoldNotice />
      </Section>
    </AppScreen>
  );
}
