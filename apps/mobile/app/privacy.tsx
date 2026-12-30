import { CUSTOMER_PRIVACY_NOTICE, CUSTOMER_PRIVACY_VERSION } from "@norte/shared";
import { useRouter } from "expo-router";
import { StyleSheet, Text } from "react-native";

import { AppHeader, AppScreen, Card, color, space, type } from "@/components/kit";
import { ContactNorte } from "@/features/shared/ContactNorte";

/** The customer privacy notice (F1.2) as plain text; opened from the Name step. */
export default function PrivacyScreen() {
  const router = useRouter();
  const paragraphs = CUSTOMER_PRIVACY_NOTICE.split(/\n{2,}/);

  function back() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  return (
    <AppScreen
      pinHeader
      header={<AppHeader tone="blue" eyebrow="Norte" title="Privacy notice" onBack={back} />}
    >
      <Card key="notice">
        {paragraphs.map((p, i) => (
          <Text key={i} style={[styles.paragraph, i > 0 && styles.gap]}>
            {p}
          </Text>
        ))}
        <Text style={[styles.version, styles.gap]}>{`Version ${CUSTOMER_PRIVACY_VERSION}`}</Text>
        <ContactNorte />
      </Card>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  paragraph: {
    ...type.body,
    color: color.text,
  },
  gap: {
    marginTop: space.md,
  },
  version: {
    ...type.caption,
    color: color.textMuted,
  },
});
