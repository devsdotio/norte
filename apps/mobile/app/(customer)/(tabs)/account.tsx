import { AppHeader, AppScreen, Card, ListRow, Section, color } from "@/components/kit";
import { AccountCard } from "@/features/shared/AccountCard";
import { useAuth } from "@/lib/auth-context";
import { PROTOTYPE_MODE } from "@/prototype/mode";

/** Account tab: who is signed in, and sign out. */
export default function AccountScreen() {
  const { user, signOut } = useAuth();

  return (
    <AppScreen stickyColor={color.blue} header={<AppHeader tone="blue" eyebrow="Norte customer" title="Account" />}>
      <AccountCard key="account" phone={user?.phone} fallback={user?.id} onSignOut={() => void signOut()} />
      {PROTOTYPE_MODE ? (
        <Section key="proto" title="About this build">
          <Card flush>
            <ListRow
              icon="flask-outline"
              iconTone="coral"
              label="Prototype mode"
              detail="This is sample data. Nothing you do here is saved."
              divider={false}
            />
          </Card>
        </Section>
      ) : null}
    </AppScreen>
  );
}
