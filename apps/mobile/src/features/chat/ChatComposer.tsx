import { QUICK_REPLY_BLANK, checkMessage, quickReplies, type AppSide } from "@norte/shared";
import { useRef, useState, type ComponentRef } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, TOUCH, color, depth, font, radius, space, type } from "@/components/kit";
import { captureCameraPhoto } from "@/lib/errand-receipts";

type Photo = { uri: string; mimeType: string };

const THUMB = 64;

/** Where a message is written: quick replies, the camera, the text and Send. */
export function ChatComposer({
  side,
  onSend,
}: {
  side: AppSide;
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

  /** Fills the box rather than sending, so it can be changed first. */
  function fill(reply: string) {
    setText(reply);
    setError(null);
    const blank = reply.indexOf(QUICK_REPLY_BLANK);
    if (blank >= 0) setSelection({ start: blank, end: blank + QUICK_REPLY_BLANK.length });
    input.current?.focus();
  }

  async function takePhoto() {
    if (capturing) return;
    setCapturing(true);
    const result = await captureCameraPhoto("what you want to show");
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
          <Pressable
            key={reply.label}
            accessibilityRole="button"
            accessibilityLabel={`Quick reply: ${reply.text}`}
            onPress={() => fill(reply.text)}
            style={({ pressed }) => [styles.reply, pressed && styles.pressed]}
          >
            <Text style={styles.replyText}>{reply.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {photo ? (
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
      ) : null}

      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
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
          placeholderTextColor={color.textSubtle}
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
          style={({ pressed }) => [styles.round, styles.send, empty && styles.sendEmpty, pressed && styles.pressed]}
        >
          <Icon name="send" size={20} color={empty ? color.textMuted : color.graphite} />
        </Pressable>
      </View>
    </View>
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
    borderColor: color.border,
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
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.background,
    fontFamily: font.regular,
    fontSize: 16,
    color: color.text,
    boxShadow: depth.well,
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
