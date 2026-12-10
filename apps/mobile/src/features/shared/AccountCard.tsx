import { Card, ListRow, Section } from "@/components/kit";

import { AppLockSettings } from "./AppLockSettings";

type AccountCardProps = {
  phone: string | null | undefined;
  /** Shown when there's no phone on the account (e.g. the user id). */
  fallback?: string | null;
  onSignOut: () => void;
};

/** "App lock" and "Account" sections shared by the customer and rider home screens. */
export function AccountCard({ phone, fallback, onSignOut }: AccountCardProps) {
  return (
    <>
      <AppLockSettings />
      <Section title="Account">
        <Card flush>
          <ListRow
            icon="person-circle-outline"
            label={
              phone ? `+${phone.replace(/^\+/, "")}` : (fallback ?? "Signed in")
            }
            detail={phone ? "Signed in with this number" : "Signed in"}
          />
          <ListRow
            icon="log-out-outline"
            label="Sign out"
            detail="Signing out means a new SMS code to get back in."
            danger
            divider={false}
            onPress={onSignOut}
          />
        </Card>
      </Section>
    </>
  );
}
