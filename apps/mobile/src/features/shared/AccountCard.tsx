import { useRouter, type Href } from "expo-router";
import type { ReactNode } from "react";

import { Card, ListRow, Section } from "@/components/kit";

import { AppLockSettings } from "./AppLockSettings";

type AccountCardProps = {
  phone: string | null | undefined;
  /** Shown when there's no phone on the account (e.g. the user id). */
  fallback?: string | null;
  onSignOut: () => void;
  /** A row shown above Sign out (the side switch, F1.13). */
  switchRow?: ReactNode;
  /** Which side opened it: the Delete account screen adds the rider lines for "rider" (F1.15). */
  side: "customer" | "rider";
};

/** "App lock" and "Account" sections shared by the customer and rider home screens. */
export function AccountCard({ phone, fallback, onSignOut, switchRow, side }: AccountCardProps) {
  const router = useRouter();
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
          {switchRow}
          <ListRow
            icon="log-out-outline"
            label="Sign out"
            detail="Signing out means a new SMS code to get back in."
            danger
            onPress={onSignOut}
          />
          <ListRow
            icon="trash-outline"
            label="Delete account"
            detail="Remove your name, number and places from Norte."
            danger
            divider={false}
            onPress={() => router.push(`/delete-account?side=${side}` as Href)}
          />
        </Card>
      </Section>
    </>
  );
}
