import { chatPreview } from "@norte/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  FadeIn,
  Icon,
  KitButton,
  Notice,
  Segmented,
  color,
  font,
  space,
  type,
} from "@/components/kit";
import { SPRING, staggerDelay, useReducedMotion } from "@/components/kit/motion";
import type { ChatThread } from "@/lib/errand-chat";

import { useChats } from "./chat-context";
import { openChat } from "./chat-nav";
import { usePulse } from "./chat-motion";
import { dayLabel, timeLabel } from "./chat-state";

/** The Messages tab on either side: chats people can still write in (Current), and finished errands' chats (Past). */
export function ChatList() {
  const { side, threads, error, reload } = useChats();
  const [refreshing, setRefreshing] = useState(false);
  const rider = side === "rider";
  const [tab, setTab] = useState<"current" | "past">("current");

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function refresh() {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }

  const open = (threads ?? []).filter((t) => t.open);
  const past = (threads ?? []).filter((t) => !t.open);

  return (
    <AppScreen
      // Both sides' headers are Electric Blue; the rider's stays pinned like the other rider screens.
      pinHeader={rider}
      stickyColor={color.blue}
      refreshing={refreshing}
      onRefresh={() => void refresh()}
      header={
        <AppHeader
          tone="blue"
          eyebrow={rider ? "Chat with your customer" : "Chat with your rider"}
          title="Messages"
        />
      }
    >
      {error && threads ? <Notice key="error">{error}</Notice> : null}

      {threads === null && error ? (
        <Card key="failed">
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
            title="Couldn't load your messages"
            body={error}
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => void refresh()} />}
          />
        </Card>
      ) : threads?.length === 0 ? (
        <Card key="empty">
          <EmptyState
            icon="chatbubbles-outline"
            art={<NorteArt name="empty" size={180} label="" />}
            title="No messages yet"
            body={
              rider
                ? "Once you accept a job, you can chat with the customer here."
                : "Once a rider confirms your errand, you can chat with them here."
            }
          />
        </Card>
      ) : null}

      {(threads === null && !error) || (threads && threads.length > 0) ? (
        <Segmented
          key="tabs"
          accessibilityLabel="Messages"
          value={tab}
          onChange={setTab}
          segments={[
            { key: "current", label: "Current", count: threads ? open.length : undefined },
            { key: "past", label: "Past" },
          ]}
        />
      ) : null}
      {threads === null && !error ? (
        <Card key="loading">
          <LoadingRows />
        </Card>
      ) : null}
      {threads && threads.length > 0 ? (
        <View key="list">
          {(tab === "current" ? open : past).length > 0 ? (
            <Threads threads={tab === "current" ? open : past} />
          ) : (
            <Card>
              <EmptyState
                icon={tab === "current" ? "chatbubbles-outline" : "archive-outline"}
                art={<NorteArt name="empty" size={180} label="" />}
                title={tab === "current" ? "No open chats" : "No past chats"}
                body={
                  tab === "current"
                    ? "Chats from finished errands are under Past."
                    : "When an errand ends, its chat moves here. You can read it, but not reply."
                }
              />
            </Card>
          )}
        </View>
      ) : null}
    </AppScreen>
  );
}

function Threads({ threads }: { threads: ChatThread[] }) {
  return (
    <Card>
      {threads.map((thread, i) => (
        <FadeIn key={thread.errandId} delay={staggerDelay(i)}>
          <ThreadRow thread={thread} divider={i < threads.length - 1} />
        </FadeIn>
      ))}
    </Card>
  );
}

/** Rows in ThreadRow's exact shape (40 avatar; label line with the time; caption line), breathing. */
function LoadingRows() {
  const pulse = usePulse(true);
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel="Loading messages" style={{ opacity: pulse }}>
      {[0.62, 0.48, 0.7].map((w, i) => (
        <View key={i} style={[styles.row, i < 2 && styles.divider]}>
          <View style={[styles.avatar, styles.bone]} />
          <View style={styles.texts}>
            <View style={styles.line}>
              <View style={styles.boneLabel}>
                <View style={[styles.boneBar, { width: `${w * 60}%` }]} />
              </View>
              <View style={styles.boneCaption}>
                <View style={[styles.boneBar, { width: 36 }]} />
              </View>
            </View>
            <View style={styles.boneCaption}>
              <View style={[styles.boneBar, { width: `${w * 100}%` }]} />
            </View>
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

/** Today shows the time; any other day, the day. */
function when(iso: string): string {
  const day = dayLabel(iso, new Date());
  return day === "Today" ? timeLabel(iso) : day;
}

function ThreadRow({ thread, divider }: { thread: ChatThread; divider: boolean }) {
  const { side } = useChats();
  const name = thread.otherName ?? (side === "rider" ? "Customer" : "Your rider");
  const errand = thread.description ?? (thread.errandKind === "padeliver" ? "Delivery" : "Shop");
  const preview = chatPreview(thread.last);
  const unread = thread.unread > 0;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, errand, preview, unread ? `${thread.unread} new` : null].filter(Boolean).join(", ")}
      onPress={() => openChat(side, thread.errandId)}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <View style={styles.avatar}>
        <Icon name={thread.errandKind === "padeliver" ? "cube-outline" : "bag-handle-outline"} size={20} color={color.text} />
      </View>
      <View style={styles.texts}>
        <View style={styles.line}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {thread.lastAt ? <Text style={styles.when}>{when(thread.lastAt)}</Text> : null}
        </View>
        <View style={styles.line}>
          <Text style={styles.preview} numberOfLines={1}>
            <Text style={styles.errand}>{`${errand} · `}</Text>
            <Text style={unread && styles.previewUnread}>{preview}</Text>
          </Text>
          {unread ? <UnreadBadge count={thread.unread} /> : null}
        </View>
      </View>
    </Pressable>
  );
}

/** The unread count pops when it changes, so a new message is noticed. */
function UnreadBadge({ count }: { count: number }) {
  const reduce = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce) return;
    pop.setValue(0.6);
    const anim = Animated.spring(pop, { toValue: 1, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => anim.stop();
  }, [count, reduce, pop]);
  return (
    <Animated.View style={[styles.badge, { transform: [{ scale: pop }] }]}>
      <Text style={styles.badgeText}>{count > 99 ? "99+" : count}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.sm + 2,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  pressed: {
    opacity: 0.7,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.lavenderSoft,
  },
  texts: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  name: {
    ...type.label,
    color: color.text,
    flexShrink: 1,
  },
  when: {
    ...type.caption,
    color: color.textMuted,
  },
  errand: {
    fontFamily: font.semibold,
  },
  preview: {
    ...type.caption,
    color: color.textMuted,
    flex: 1,
  },
  previewUnread: {
    fontFamily: font.bold,
    color: color.text,
  },
  bone: {
    backgroundColor: color.border,
  },
  // A line of label (20) or caption (18) text; the bar is the height of its letters.
  boneLabel: {
    height: 20,
    flex: 1,
    justifyContent: "center",
  },
  boneCaption: {
    height: 18,
    justifyContent: "center",
  },
  boneBar: {
    height: 11,
    borderRadius: 6,
    backgroundColor: color.border,
  },
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.danger,
  },
  badgeText: {
    ...type.micro,
    lineHeight: 14,
    fontFamily: font.bold,
    color: color.white,
  },
});
