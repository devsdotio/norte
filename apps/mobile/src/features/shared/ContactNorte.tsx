import { supportActions, type SupportAction } from "@norte/shared";
import { Linking, StyleSheet, Text, View } from "react-native";

import { Card, KitButton, Section, color, space, type } from "@/components/kit";
import { useSupportContact } from "@/lib/support-contact";

function Buttons({ actions, compact }: { actions: SupportAction[]; compact?: boolean }) {
  return (
    <View style={[styles.stack, compact && styles.compact]}>
      {actions.map((action) => (
        <KitButton
          key={action.kind}
          variant="outline"
          icon={action.kind === "call" ? "call-outline" : "chatbubbles-outline"}
          label={action.kind === "call" ? "Call Norte" : "Message on Facebook"}
          onPress={() => void Linking.openURL(action.url)}
        />
      ))}
    </View>
  );
}

/**
 * F7.4 — "Call Norte" and/or "Message on Facebook", from ops' support contact (admin Settings).
 * Shows nothing until a value is set, so a screen can always include it.
 */
export function ContactNorte({ compact = false }: { compact?: boolean }) {
  const actions = supportActions(useSupportContact());
  if (actions.length === 0) return null;
  return <Buttons actions={actions} compact={compact} />;
}

/** A "Help" section for the Account screens; absent while no support contact is set. */
export function HelpSection() {
  const actions = supportActions(useSupportContact());
  if (actions.length === 0) return null;
  return (
    <Section title="Help">
      <Card>
        <Text style={styles.copy}>Questions about an errand, your account or a payment? Contact Norte.</Text>
        <Buttons actions={actions} />
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  // Stacked: side by side, "Message on Facebook" does not fit its button on a 360-wide phone.
  stack: { gap: space.sm, marginTop: space.md },
  compact: { marginTop: space.sm },
  copy: { ...type.body, color: color.text },
});
