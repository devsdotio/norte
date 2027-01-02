import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAppLockStatus } from "@/lib/app-lock-context";

import { Icon, type IconName } from "./Icon";
import { useReducedMotion } from "./motion";
import { TOUCH, color, radius, space, type } from "./theme";

type SheetProps = {
  visible: boolean;
  icon?: IconName;
  title: string;
  /** Small line under the title, e.g. when it happened. */
  hint?: string;
  children: ReactNode;
  /** Buttons pinned under the content, stacked full width. */
  actions?: ReactNode;
  onClose: () => void;
};

/** Bottom sheet with the details of one row. Always flat; the content scrolls, the actions stay in reach. */
export function Sheet({ visible, icon, title, hint, children, actions, onClose }: SheetProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  // Native modals sit above the app lock (F1.12): hide while it shows; the sheet comes back on unlock.
  const locked = useAppLockStatus() === "locked";

  return (
    <Modal
      visible={visible && !locked}
      transparent
      animationType={reduced ? "none" : "slide"}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { marginTop: insets.top + space.xl, paddingBottom: Math.max(insets.bottom, space.xl) }]}
        >
          <View style={styles.head}>
            {icon ? (
              <View style={styles.icon}>
                <Icon name={icon} size={20} color={color.blue} />
              </View>
            ) : null}
            <View style={styles.titleCol}>
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {hint ? <Text style={styles.hint}>{hint}</Text> : null}
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}>
              <Icon name="close" size={22} color={color.text} />
            </Pressable>
          </View>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            alwaysBounceVertical={false}
          >
            {children}
          </ScrollView>
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: color.scrim,
  },
  sheet: {
    flexShrink: 1,
    backgroundColor: color.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space.xl,
    paddingTop: space.xl,
    gap: space.lg,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  icon: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.infoSoft,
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
  },
  close: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.muted,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    gap: space.md,
  },
  actions: {
    gap: space.sm,
  },
});
