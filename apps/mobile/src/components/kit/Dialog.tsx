import { useEffect, useRef, type ReactNode } from "react";
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Icon, type IconName } from "./Icon";
import { useReducedMotion } from "./motion";
import { color, depth, radius, space, type } from "./theme";
import { useAppLockStatus } from "@/lib/app-lock-context";

type DialogProps = {
  visible: boolean;
  icon?: IconName;
  title: string;
  body?: string;
  /** Extra content under the body, e.g. a short list of next steps. */
  children?: ReactNode;
  /** Buttons, stacked full width; the first is the main action. */
  actions: ReactNode;
  /** Back button / backdrop tap. Omit to make the dialog need an action. */
  onDismiss?: () => void;
};

/**
 * A centred dialog for a moment the rider must notice, such as "application
 * submitted". Fades and lifts in; reduced motion shows it at once.
 */
export function Dialog({
  visible,
  icon,
  title,
  body,
  children,
  actions,
  onDismiss,
}: DialogProps) {
  const reduced = useReducedMotion();
  // Native modals sit above the app lock (F1.12): hide them while it shows; they come back on unlock.
  const locked = useAppLockStatus() === "locked";
  const shown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) {
      shown.setValue(0);
      return;
    }
    if (reduced) {
      shown.setValue(1);
      return;
    }
    Animated.spring(shown, {
      toValue: 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
    }).start();
  }, [visible, reduced, shown]);

  return (
    <Modal
      visible={visible && !locked}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => onDismiss?.()}
    >
      {/* Its own view: the keyboard padding replaces paddingBottom, which would lose the margin below. */}
      <KeyboardAvoidingView style={styles.fill} behavior="padding">
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: shown }]}
        >
          {onDismiss ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={onDismiss}
              accessibilityLabel="Close"
            />
          ) : null}
        </Animated.View>
        <View style={styles.root} pointerEvents="box-none">
          <Animated.View
            accessibilityViewIsModal
            accessibilityRole="alert"
            style={[
              styles.panel,
              {
                opacity: shown,
                transform: [
                  {
                    translateY: shown.interpolate({
                      inputRange: [0, 1],
                      outputRange: [16, 0],
                    }),
                  },
                  {
                    scale: shown.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.96, 1],
                    }),
                  },
                ],
              },
            ]}
          >
            {/* A long form on a short phone, or with the keyboard up, scrolls; the buttons stay in reach. */}
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              alwaysBounceVertical={false}
            >
              {icon ? (
                <View style={styles.badge}>
                  <Icon name={icon} size={28} color={color.blue} />
                </View>
              ) : null}
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {body ? <Text style={styles.body}>{body}</Text> : null}
              {children}
            </ScrollView>
            <View style={styles.actions}>{actions}</View>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  root: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.xl,
  },
  backdrop: {
    backgroundColor: "rgba(18, 20, 31, 0.5)",
  },
  panel: {
    width: "100%",
    maxWidth: 400,
    maxHeight: "100%",
    padding: space.xl,
    borderRadius: radius.xl,
    backgroundColor: color.card,
    boxShadow: depth.float,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    alignItems: "center",
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.lavenderSoft,
    marginBottom: space.lg,
  },
  title: {
    ...type.section,
    color: color.text,
    textAlign: "center",
  },
  body: {
    ...type.body,
    color: color.textMuted,
    textAlign: "center",
    marginTop: space.sm,
  },
  actions: {
    alignSelf: "stretch",
    gap: space.sm,
    marginTop: space.xl,
  },
});
