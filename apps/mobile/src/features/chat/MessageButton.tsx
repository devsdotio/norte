import { useEffect } from "react";
import { Animated, Pressable, StyleSheet, Text } from "react-native";

import { Icon, KitButton, Pop, TOUCH, color, font, radius, usePressDepth } from "@/components/kit";

import { useOptionalChats } from "./chat-context";
import { openChat } from "./chat-nav";

/**
 * "Message your rider" on an errand whose chat is open, with how many messages are waiting to be read. `compact` is
 * the round icon beside the rider's name.
 */
export function MessageButton({ errandId, compact = false }: { errandId: string; compact?: boolean }) {
  const press = usePressDepth();
  const chats = useOptionalChats();
  const reload = chats?.reload;

  // The chat opened (the rider just accepted) or closed (the errand ended) since the list was read.
  useEffect(() => {
    if (!reload) return;
    void reload();
    return () => void reload();
  }, [reload, errandId]);

  // Sample screens have no chat.
  if (!chats) return null;
  const { side, threads } = chats;
  const unread = threads?.find((t) => t.errandId === errandId)?.unread ?? 0;
  const icon = unread > 0 ? "chatbubble-ellipses" : "chatbubble-ellipses-outline";
  const label = side === "rider" ? "Message customer" : "Message your rider";
  if (compact) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread > 0 ? `${label}, ${unread} new` : label}
        onPress={() => openChat(side, errandId)}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
      >
        <Animated.View style={[styles.round, press.style]}>
          <Icon name={icon} size={22} color={color.graphite} />
          {unread > 0 ? (
            <Pop value={unread} style={styles.badge}>
              <Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>
                {unread > 9 ? "9+" : unread}
              </Text>
            </Pop>
          ) : null}
        </Animated.View>
      </Pressable>
    );
  }
  return (
    <KitButton
      variant="outline"
      icon={icon}
      label={label}
      trailing={unread > 0 ? `${unread} new` : undefined}
      onPress={() => openChat(side, errandId)}
    />
  );
}

const styles = StyleSheet.create({
  round: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  badge: {
    position: "absolute",
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coral,
  },
  badgeText: {
    fontFamily: font.bold,
    fontSize: 11,
    color: color.graphite,
  },
});
