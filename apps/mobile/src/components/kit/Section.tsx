import type React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "./Icon";
import { TOUCH, color, font, space, type } from "./theme";

type SectionProps = {
  title: string;
  /** Optional link on the right, e.g. "View all". */
  action?: { label: string; onPress: () => void };
  /** Small text under the title. */
  hint?: string;
  children: React.ReactNode;
};

/** A titled group of content ("Top Categories   View all →"). */
export function Section({ title, action, hint, children }: SectionProps) {
  return (
    <View>
      <View style={styles.head}>
        <View style={styles.titleCol}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {hint ? <Text style={styles.hint}>{hint}</Text> : null}
        </View>
        {action ? (
          <Pressable
            accessibilityRole="button"
            onPress={action.onPress}
            hitSlop={8}
            style={({ pressed }) => [styles.action, pressed && { opacity: 0.6 }]}
          >
            <Text style={styles.actionText}>{action.label}</Text>
            <Icon name="arrow-forward" size={16} color={color.text} />
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: space.md,
    gap: space.md,
  },
  titleCol: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...type.section,
    color: color.text,
  },
  hint: {
    ...type.caption,
    color: color.textMuted,
    marginTop: 2,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: TOUCH,
    // The touch area runs past the title line, so a linked title sits as close to its content as a plain one.
    marginVertical: (type.section.lineHeight - TOUCH) / 2,
  },
  actionText: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.text,
  },
});
