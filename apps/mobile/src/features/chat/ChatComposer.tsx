import { QUICK_REPLY_BLANK, checkMessage, quickReplies, type AppSide } from "@norte/shared";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Animated, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, TOUCH, color, font, radius, space, type } from "@/components/kit";
import { SPRING, useReducedMotion } from "@/components/kit/motion";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
import { captureCameraPhoto } from "@/lib/errand-receipts";

import { Appear } from "./chat-motion";

type Photo = { uri: string; mimeType: string };

const THUMB = 64;

/** Where a message is written: quick replies, the camera, the text and Send. */
export function ChatComposer({
  side,
  errandId,
  onSend,
}: {
  side: AppSide;
  errandId: string;
  onSend: (text: string | null, photo: Photo | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  // Set once to put the cursor on a quick reply's blank, then left to the person.
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const empty = !text.trim() && !photo;
  const reduce = useReducedMotion();
  // Send grows into its full size once there's something to send; its arrow flies off on send.
  const [ready] = useState(() => new Animated.Value(empty ? 0 : 1));
  const [fly] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) {
      ready.setValue(empty ? 0 : 1);
      return;
    }
    const anim = Animated.spring(ready, { toValue: empty ? 0 : 1, useNativeDriver: true, ...SPRING.select });
    anim.start();
    return () => anim.stop();
  }, [empty, reduce, ready]);

  /** Fills the box rather than sending, so it can be changed first. */
  function fill(reply: string) {
    setText(reply);
    setError(null);
    const blank = reply.indexOf(QUICK_REPLY_BLANK);
    if (blank >= 0) setSelection({ start: blank, end: blank + QUICK_REPLY_BLANK.length });
    input.current?.focus();
  }

  const captureKey = `chat:${errandId}`;
  useInterruptedCapture(captureKey, ({ draft, photo: taken }) => {
    setText((draft as { text: string }).text);
    if (taken) setPhoto(taken);
  });

  async function takePhoto() {
    if (capturing) return;
    setCapturing(true);
    const route = `${side === "rider" ? "/(rider)/job-chat" : "/(customer)/chat"}?errand=${errandId}`;
    const result = await withCapture({ key: captureKey, route, draft: { text } }, () =>
      captureCameraPhoto("what you want to show"),
    );
    setCapturing(false);
    if ("error" in result) setError(result.error);
    if ("photo" in result) {
      setPhoto(result.photo);
      setError(null);
    }
  }

  function send() {
    if (text.includes(QUICK_REPLY_BLANK)) {
      setError(`Fill in the ${QUICK_REPLY_BLANK} first.`);
      return;
    }
    const checked = checkMessage(text, photo !== null);
    if (checked.error !== undefined) {
      setError(checked.error);
      return;
    }
    onSend(checked.text, photo);
    if (!reduce) {
      fly.setValue(0);
      Animated.sequence([
        Animated.timing(fly, { toValue: 1, duration: 160, useNativeDriver: true }),
        Animated.timing(fly, { toValue: 2, duration: 0, useNativeDriver: true }),
        Animated.spring(fly, { toValue: 0, useNativeDriver: true, ...SPRING.settle }),
      ]).start();
    }
    setText("");
    setPhoto(null);
    setError(null);
  }

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={styles.replies}
      >
        {quickReplies(side).map((reply) => (
          <QuickReply key={reply.label} label={reply.label} text={reply.text} onPress={() => fill(reply.text)} />
        ))}
      </ScrollView>

      {photo ? (
        <Appear>
        <View style={styles.attached}>
          <Image source={{ uri: photo.uri }} style={styles.thumb} accessibilityLabel="Photo to send" />
          <Text style={styles.attachedText}>Photo ready to send</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
            onPress={() => setPhoto(null)}
            style={styles.round}
          >
            <Icon name="close" size={20} color={color.text} />
          </Pressable>
        </View>
        </Appear>
      ) : null}

      {error ? (
        <Appear>
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        </Appear>
      ) : null}

      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={photo ? "Retake photo" : "Take a photo"}
          onPress={() => void takePhoto()}
          disabled={capturing}
          style={({ pressed }) => [styles.round, pressed && styles.pressed]}
        >
          <Icon name="camera-outline" size={24} color={color.text} />
        </Pressable>
        <TextInput
          ref={input}
          testID="chat-input"
          accessibilityLabel="Message"
          placeholder="Write a message"
          placeholderTextColor={color.textMuted}
          selectionColor={color.coral}
          multiline
          value={text}
          selection={selection}
          onSelectionChange={() => setSelection(undefined)}
          onChangeText={(value) => {
            setText(value);
            setError(null);
          }}
          style={styles.input}
        />
        <Pressable
          testID="chat-send"
          accessibilityRole="button"
          accessibilityLabel="Send"
          accessibilityState={{ disabled: empty }}
          onPress={send}
          disabled={empty}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Animated.View
            style={[
              styles.round,
              styles.send,
              empty && styles.sendEmpty,
              { transform: [{ scale: ready.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] },
            ]}
          >
            <Animated.View
              style={{
                opacity: fly.interpolate({ inputRange: [0, 1, 1.5, 2], outputRange: [1, 0, 0, 0.2], extrapolate: "clamp" }),
                transform: [
                  { translateX: fly.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 14, -10] }) },
                  { translateY: fly.interpolate({ inputRange: [0, 1, 2], outputRange: [0, -6, 4] }) },
                ],
              }}
            >
              <Icon name="send" size={20} color={empty ? color.textMuted : color.graphite} />
            </Animated.View>
          </Animated.View>
        </Pressable>
      </View>
    </View>
  );
}

/** A quick reply: dips when pressed, then fills the box. */
function QuickReply({ label, text, onPress }: { label: string; text: string; onPress: () => void }) {
  const reduce = useReducedMotion();
  const [press] = useState(() => new Animated.Value(0));
  const to = (value: number) =>
    reduce ? press.setValue(0) : Animated.spring(press, { toValue: value, useNativeDriver: true, ...SPRING.press }).start();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Quick reply: ${text}`}
      onPress={onPress}
      onPressIn={() => to(1)}
      onPressOut={() => to(0)}
    >
      <Animated.View
        style={[styles.reply, { transform: [{ scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) }] }]}
      >
        <Text style={styles.replyText}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    gap: space.sm,
    paddingTop: space.md,
    backgroundColor: color.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  replies: {
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  reply: {
    minHeight: TOUCH,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.textSubtle,
    backgroundColor: color.background,
  },
  replyText: {
    ...type.caption,
    fontFamily: font.semibold,
    color: color.text,
  },
  attached: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: radius.sm,
    backgroundColor: color.muted,
  },
  attachedText: {
    ...type.caption,
    color: color.textMuted,
    flex: 1,
  },
  error: {
    ...type.caption,
    color: color.danger,
    paddingHorizontal: space.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  round: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: TOUCH,
    maxHeight: 120,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: TOUCH / 2,
    borderWidth: 1,
    borderColor: color.textSubtle,
    backgroundColor: color.background,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.text,
  },
  send: {
    backgroundColor: color.coral,
  },
  sendEmpty: {
    backgroundColor: color.muted,
  },
  pressed: {
    opacity: 0.7,
  },
});
