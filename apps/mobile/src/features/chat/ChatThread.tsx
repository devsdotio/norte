import { StatusBar } from "expo-status-bar";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Animated, FlatList, KeyboardAvoidingView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { NorteArt } from "@/components/art";
import { AppHeader, EmptyState, FadeIn, KitButton, Notice, color, font, radius, space, type } from "@/components/kit";

import { MessageBubble, OutgoingBubble } from "./ChatBubble";
import { ChatComposer } from "./ChatComposer";
import { Appear, BubbleEnter, EnterRegistry, EnterRegistryProvider, LoadingDots, usePulse } from "./chat-motion";
import { useChats } from "./chat-context";
import { chatItems, lastSeen, type ChatItem } from "./chat-state";
import { ReportDialog } from "./ReportDialog";
import { useChatThread } from "./use-chat-thread";

/** One errand's chat. Mount with `key={errandId}`: what is typed or unsent belongs to one thread. */
export function ChatThread({ errandId, userId }: { errandId: string; userId: string }) {
  const insets = useSafeAreaInsets();
  const { side, threads, error: threadsError, reload } = useChats();
  const chat = useChatThread(errandId, userId, reload);
  // A job accepted a moment ago isn't in the list yet: wait for one fresh read before saying a chat is gone.
  const [checked, setChecked] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [reporting, setReporting] = useState<number | null>(null);
  // New messages pop in; what was there when the chat opened doesn't.
  const [registry] = useState(() => new EnterRegistry());
  const loaded = chat.messages !== null;
  useEffect(() => {
    if (loaded) registry.markReady();
  }, [loaded, registry]);

  useFocusEffect(
    useCallback(() => {
      void reload().then(() => setChecked(true));
    }, [reload]),
  );

  const thread = threads?.find((t) => t.errandId === errandId) ?? null;
  // If the list can't be read, let them write: the server still checks.
  const open = thread ? thread.open : checked && threads === null && threadsError !== null;
  const gone = checked && threads !== null && !thread;
  const { messages } = chat;
  const items = messages ? chatItems(messages, chat.outgoing, new Date()) : [];
  const seenId = messages ? lastSeen(messages) : null;

  const renderItem = ({ item }: { item: ChatItem }) => {
    if (item.type === "day") {
      return (
        <View style={styles.dayWrap}>
          <Text style={styles.day}>{item.label}</Text>
        </View>
      );
    }
    if (item.type === "outgoing") {
      return (
        <BubbleEnter itemKey={item.key} fromRight>
          <OutgoingBubble
            outgoing={item.outgoing}
            side={side}
            canRetry={open}
            onRetry={() => chat.retry(item.outgoing)}
            onDiscard={() => chat.discard(item.outgoing)}
          />
        </BubbleEnter>
      );
    }
    const { message } = item;
    return (
      <BubbleEnter itemKey={item.key} fromRight={message.mine}>
        <MessageBubble
          message={message}
          side={side}
          seen={message.id === seenId}
          selected={message.id === selected}
          onSelect={() => setSelected((id) => (id === message.id ? null : message.id))}
          onReport={() => setReporting(message.id)}
        />
      </BubbleEnter>
    );
  };

  return (
    <EnterRegistryProvider value={registry}>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
      <StatusBar style="light" />
      <AppHeader
        compact
        tone={side === "rider" ? "graphite" : "blue"}
        eyebrow={thread?.description ?? "Chat"}
        title={thread?.otherName ?? (side === "rider" ? "Customer" : "Your rider")}
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />

      {messages === null && !chat.error ? (
        <LoadingBubbles />
      ) : messages === null ? (
        <View style={styles.middle}>
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
            title="Couldn't load this chat"
            body={chat.error ?? undefined}
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => void chat.load()} />}
          />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.middle}>
          {gone ? (
            <EmptyState icon="chatbubbles-outline" art={<NorteArt name="empty" size={180} label="" />} title="No chat here" body="This errand has no messages to show." />
          ) : (
            <FadeIn>
              <EmptyState
                icon="chatbubbles-outline"
                title="Say hello"
                body={
                  side === "rider"
                    ? "Tell the customer you're on it, or ask if something isn't clear."
                    : "Tell your rider anything that helps, like the brand you want."
                }
              />
            </FadeIn>
          )}
        </View>
      ) : (
        <FlatList
          inverted
          style={styles.list}
          contentContainerStyle={styles.listContent}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onEndReachedThreshold={0.3}
          onEndReached={() => void chat.loadOlder()}
          ListFooterComponent={chat.loadingOlder ? <LoadingDots label="Loading older messages" /> : undefined}
        />
      )}

      {messages !== null && chat.error ? (
        <View style={styles.notice}>
          <Appear>
            <Notice>{chat.error}</Notice>
          </Appear>
        </View>
      ) : null}

      {open ? (
        <ChatComposer side={side} errandId={errandId} onSend={chat.send} />
      ) : thread ? (
        <Text style={[styles.closed, { paddingBottom: insets.bottom + space.lg }]}>
          This errand has ended, so the chat is closed.
        </Text>
      ) : null}

      {reporting !== null ? (
        <ReportDialog
          key={reporting}
          messageId={reporting}
          onClose={() => {
            setReporting(null);
            setSelected(null);
          }}
        />
      ) : null}
      </KeyboardAvoidingView>
    </EnterRegistryProvider>
  );
}

/**
 * Where the messages will be, in their exact shapes: bubbles from the bottom (the list is inverted), padded and
 * cornered like MessageBubble, a text line per row of body text and the time line under each, breathing.
 */
const BONES: { mine: boolean; lines: number[] }[] = [
  { mine: false, lines: [0.9, 0.55] },
  { mine: true, lines: [0.5] },
  { mine: false, lines: [0.7] },
  { mine: true, lines: [0.85, 0.4] },
];

function LoadingBubbles() {
  const pulse = usePulse(true);
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading messages"
      style={[styles.list, styles.listContent, styles.bones, { opacity: pulse }]}
    >
      {BONES.map((b, i) => (
        <View key={i} style={[styles.boneWrap, b.mine ? styles.boneRight : styles.boneLeft]}>
          <View style={[styles.boneBubble, b.mine ? styles.boneMine : styles.boneTheirs]}>
            {b.lines.map((w, j) => (
              <View key={j} style={styles.boneTextLine}>
                <View style={[styles.boneBar, b.mine && styles.boneBarOnMine, { width: Math.round(w * 200) }]} />
              </View>
            ))}
          </View>
          <View style={styles.boneMeta}>
            <View style={[styles.boneBar, styles.boneTime]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // Mirrors ChatBubble's wrap / bubble / meta styles so nothing moves when the messages arrive.
  bones: {
    justifyContent: "flex-end",
  },
  boneWrap: {
    maxWidth: "82%",
    marginVertical: space.xs,
  },
  boneLeft: {
    alignSelf: "flex-start",
    alignItems: "flex-start",
  },
  boneRight: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
  },
  boneBubble: {
    paddingHorizontal: space.md + 2,
    paddingVertical: space.sm + 2,
    borderRadius: radius.lg - 4,
  },
  boneTheirs: {
    backgroundColor: color.card,
    borderBottomLeftRadius: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.border,
  },
  boneMine: {
    backgroundColor: color.border,
    borderBottomRightRadius: 0,
  },
  // One line of body text (22 high), the bar the height of its letters.
  boneTextLine: {
    height: 22,
    justifyContent: "center",
  },
  boneBar: {
    height: 12,
    borderRadius: 6,
    backgroundColor: color.border,
  },
  boneBarOnMine: {
    backgroundColor: color.card,
    opacity: 0.7,
  },
  // The time line under the bubble (micro, 14 high).
  boneMeta: {
    height: 14,
    marginTop: 3,
    paddingHorizontal: 2,
    justifyContent: "center",
  },
  boneTime: {
    width: 32,
    height: 8,
    borderRadius: 4,
  },

  root: {
    flex: 1,
    backgroundColor: color.background,
  },
  middle: {
    flex: 1,
    justifyContent: "center",
    padding: space.xl,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: space.lg,
    paddingVertical: space.lg,
  },
  dayWrap: {
    alignItems: "center",
    marginVertical: space.md,
  },
  day: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.textMuted,
    paddingHorizontal: space.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: color.muted,
    overflow: "hidden",
  },
  notice: {
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
  },
  closed: {
    ...type.caption,
    color: color.textMuted,
    textAlign: "center",
    paddingTop: space.lg,
    paddingHorizontal: space.xl,
    backgroundColor: color.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
});
