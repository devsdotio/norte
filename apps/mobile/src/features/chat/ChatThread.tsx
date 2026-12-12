import { StatusBar } from "expo-status-bar";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppHeader, EmptyState, KitButton, Notice, color, space, type } from "@/components/kit";

import { MessageBubble, OutgoingBubble } from "./ChatBubble";
import { ChatComposer } from "./ChatComposer";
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
    if (item.type === "day") return <Text style={styles.day}>{item.label}</Text>;
    if (item.type === "outgoing") {
      return (
        <OutgoingBubble
          outgoing={item.outgoing}
          side={side}
          canRetry={open}
          onRetry={() => chat.retry(item.outgoing)}
          onDiscard={() => chat.discard(item.outgoing)}
        />
      );
    }
    const { message } = item;
    return (
      <MessageBubble
        message={message}
        side={side}
        seen={message.id === seenId}
        selected={message.id === selected}
        onSelect={() => setSelected((id) => (id === message.id ? null : message.id))}
        onReport={() => setReporting(message.id)}
      />
    );
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <StatusBar style="light" />
      <AppHeader
        compact
        tone={side === "rider" ? "graphite" : "blue"}
        eyebrow={thread?.description ?? "Chat"}
        title={thread?.otherName ?? (side === "rider" ? "Customer" : "Your rider")}
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />

      {messages === null ? (
        <View style={styles.middle}>
          {chat.error ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn't load this chat"
              body={chat.error}
              action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => void chat.load()} />}
            />
          ) : (
            <ActivityIndicator color={color.coral} accessibilityLabel="Loading messages" />
          )}
        </View>
      ) : items.length === 0 ? (
        <View style={styles.middle}>
          {gone ? (
            <EmptyState icon="chatbubbles-outline" title="No chat here" body="This errand has no messages to show." />
          ) : (
            <EmptyState
              icon="chatbubbles-outline"
              title="Say hello"
              body={
                side === "rider"
                  ? "Tell the customer you're on it, or ask if something isn't clear."
                  : "Tell your rider anything that helps, like the brand you want."
              }
            />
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
          ListFooterComponent={chat.loadingOlder ? <ActivityIndicator color={color.coral} /> : undefined}
        />
      )}

      {messages !== null && chat.error ? (
        <View style={styles.notice}>
          <Notice>{chat.error}</Notice>
        </View>
      ) : null}

      {open ? (
        <ChatComposer side={side} onSend={chat.send} />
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
  );
}

const styles = StyleSheet.create({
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
  day: {
    ...type.micro,
    color: color.textMuted,
    textAlign: "center",
    marginVertical: space.md,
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
