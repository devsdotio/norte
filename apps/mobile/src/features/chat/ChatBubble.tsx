import type { AppSide } from "@norte/shared";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, TOUCH, color, depth, font, radius, space, type } from "@/components/kit";
import type { ChatMessage } from "@/lib/errand-chat";

import { Appear, useSendingPulse } from "./chat-motion";
import { timeLabel, type Outgoing } from "./chat-state";
import { ChatPhoto } from "./ChatPhoto";

/** A message. Tapping the other person's shows Report under it. */
export function MessageBubble({
  message,
  side,
  seen,
  selected,
  onSelect,
  onReport,
}: {
  message: ChatMessage;
  side: AppSide;
  /** The last of mine they have read. */
  seen: boolean;
  selected: boolean;
  onSelect: () => void;
  onReport: () => void;
}) {
  const { mine } = message;
  return (
    <View style={[styles.wrap, mine ? styles.right : styles.left]}>
      <View style={[styles.bubble, mine ? (side === "rider" ? styles.mineRider : styles.mineCustomer) : styles.theirs]}>
        {message.photoPath ? <ChatPhoto path={message.photoPath} /> : null}
        <Pressable
          accessibilityRole={mine ? "text" : "button"}
          accessibilityLabel={`${mine ? "You" : side === "rider" ? "Customer" : "Rider"}: ${message.body ?? "Photo"}, ${timeLabel(message.createdAt)}`}
          accessibilityHint={mine ? undefined : "Shows Report"}
          disabled={mine}
          onPress={onSelect}
          style={styles.words}
        >
          {message.body ? <Text style={[styles.text, mine && styles.onDark]}>{message.body}</Text> : null}
        </Pressable>
      </View>
      <View style={styles.meta}>
        <Text style={styles.time}>{timeLabel(message.createdAt)}</Text>
        {seen ? (
          <Appear>
            <View style={styles.seen}>
              <Icon name="checkmark-done" size={13} color={color.infoInk} />
              <Text style={styles.time}>Seen</Text>
            </View>
          </Appear>
        ) : null}
      </View>
      {selected && !mine ? (
        <Appear>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Report this message"
            onPress={onReport}
            style={({ pressed }) => [styles.action, styles.reportPill, pressed && { opacity: 0.7 }]}
          >
            <Icon name="flag-outline" size={16} color={color.danger} />
            <Text style={[styles.actionText, { color: color.danger }]}>Report</Text>
          </Pressable>
        </Appear>
      ) : null}
    </View>
  );
}

/** A message of mine that is on its way, or didn't go through. */
export function OutgoingBubble({
  outgoing,
  side,
  canRetry,
  onRetry,
  onDiscard,
}: {
  outgoing: Outgoing;
  side: AppSide;
  canRetry: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const failed = outgoing.error !== null;
  const pulse = useSendingPulse(!failed);
  return (
    <View style={[styles.wrap, styles.right]}>
      <View
        style={[styles.bubble, side === "rider" ? styles.mineRider : styles.mineCustomer, !failed && styles.sending]}
      >
        {outgoing.photo ? <ChatPhoto uri={outgoing.photo.uri} /> : null}
        {outgoing.text ? (
          <Text selectable style={[styles.text, styles.onDark]}>
            {outgoing.text}
          </Text>
        ) : null}
      </View>
      <Animated.View style={[styles.meta, { opacity: pulse }]}>
        <Icon name={failed ? "alert-circle-outline" : "time-outline"} size={12} color={failed ? color.danger : color.textMuted} />
        <Text style={[styles.time, failed && { color: color.danger }]}>{failed ? "Not sent" : "Sending…"}</Text>
      </Animated.View>
      {failed ? (
        <Appear>
          <Text accessibilityRole="alert" style={styles.error}>
            {outgoing.error}
          </Text>
          <View style={styles.actions}>
            {canRetry ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Send again" onPress={onRetry} style={styles.action}>
                <Icon name="refresh" size={16} color={color.infoInk} />
                <Text style={[styles.actionText, { color: color.infoInk }]}>Send again</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityLabel="Delete this message" onPress={onDiscard} style={styles.action}>
              <Text style={styles.actionText}>Delete</Text>
            </Pressable>
          </View>
        </Appear>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    maxWidth: "82%",
    marginVertical: space.xs,
  },
  left: {
    alignSelf: "flex-start",
    alignItems: "flex-start",
  },
  right: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
  },
  bubble: {
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm + 2,
    borderRadius: radius.lg - 4,
    gap: space.xs,
  },
  words: {
    gap: space.xs,
  },
  theirs: {
    backgroundColor: color.card,
    borderBottomLeftRadius: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border,
    boxShadow: depth.chip,
  },
  mineCustomer: {
    backgroundColor: color.blue,
    borderBottomRightRadius: 0,
    boxShadow: depth.chip,
  },
  mineRider: {
    backgroundColor: color.graphite,
    borderBottomRightRadius: 0,
    boxShadow: depth.chip,
  },
  sending: {
    opacity: 0.75,
  },
  // Time and Seen under the bubble, not in it.
  meta: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginTop: 3,
    paddingHorizontal: 2,
  },
  seen: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  reportPill: {
    marginTop: space.xs,
    borderRadius: radius.pill,
    backgroundColor: color.dangerSoft,
    paddingHorizontal: space.md,
  },
  text: {
    ...type.body,
    color: color.text,
  },
  onDark: {
    color: color.white,
  },
  time: {
    ...type.micro,
    fontFamily: font.regular,
    color: color.textMuted,
  },
  error: {
    ...type.caption,
    color: color.danger,
    textAlign: "right",
    marginTop: space.xs,
  },
  actions: {
    flexDirection: "row",
    gap: space.md,
  },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    minHeight: TOUCH,
    paddingHorizontal: space.sm,
  },
  actionText: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
  },
});
