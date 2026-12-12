import type { AppSide } from "@norte/shared";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon, color, depth, font, radius, space, type } from "@/components/kit";
import type { ChatMessage } from "@/lib/errand-chat";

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
          <Text style={[styles.time, mine && styles.onDark]}>{timeLabel(message.createdAt)}</Text>
        </Pressable>
      </View>
      {seen ? <Text style={styles.note}>Seen</Text> : null}
      {selected && !mine ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Report this message" onPress={onReport} style={styles.action}>
          <Icon name="flag-outline" size={16} color={color.danger} />
          <Text style={[styles.actionText, { color: color.danger }]}>Report</Text>
        </Pressable>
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
        <Text style={[styles.time, styles.onDark]}>{failed ? "Not sent" : "Sending…"}</Text>
      </View>
      {failed ? (
        <>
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
        </>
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
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    gap: space.xs,
  },
  words: {
    gap: space.xs,
  },
  theirs: {
    backgroundColor: color.card,
    borderBottomLeftRadius: space.xs,
    boxShadow: depth.chip,
  },
  mineCustomer: {
    backgroundColor: color.blue,
    borderBottomRightRadius: space.xs,
  },
  mineRider: {
    backgroundColor: color.graphite,
    borderBottomRightRadius: space.xs,
  },
  sending: {
    opacity: 0.7,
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
    color: color.textMuted,
    alignSelf: "flex-end",
  },
  note: {
    ...type.micro,
    color: color.textMuted,
    marginTop: 2,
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
    minHeight: 44,
    paddingHorizontal: space.sm,
  },
  actionText: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
  },
});
