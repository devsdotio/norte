import { StyleSheet, Text, View } from "react-native";

import { IconTile, color, space, type } from "@/components/kit";
import type { ErrandRow } from "@/lib/errands";

/** What the job is, with a basket for Shop or a box for Delivery. */
export function JobTitle({ job, lines = 3 }: { job: Pick<ErrandRow, "kind" | "description">; lines?: number }) {
  const delivery = job.kind === "padeliver";
  return (
    <View style={styles.row}>
      <IconTile icon={delivery ? "cube-outline" : "basket-outline"} />
      <Text style={styles.title} numberOfLines={lines}>
        {job.description ?? (delivery ? "Delivery request" : "Shop request")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  title: { ...type.section, color: color.text, flex: 1 },
});
