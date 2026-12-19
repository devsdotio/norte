import {
  RATINGS,
  checkRating,
  ratingPrompt,
  ratingWord,
  tagsForStars,
} from "@norte/shared";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import {
  Card,
  Chip,
  FadeIn,
  Icon,
  KitButton,
  Notice,
  TOUCH,
  TextField,
  color,
  font,
  space,
  type,
} from "@/components/kit";
import type { ErrandRatingState } from "@/lib/ratings";

type RateRiderCardProps = {
  state: ErrandRatingState;
  /** Sends the rating; resolves with an error sentence, or null when it went through. */
  onSubmit: (rating: { stars: number; tags: string[]; comment: string | null }) => Promise<string | null>;
};

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

/**
 * F7.3 — "How was your rider?" after a delivered errand (ADR-040). Stars first; tags and a note
 * appear once a score is picked, so the card asks one thing at a time. Once rated it folds into
 * a thank-you line. Blind: the rider only ever sees an average.
 */
export function RateRiderCard({ state, onSubmit }: RateRiderCardProps) {
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.myStars != null) {
    return (
      <FadeIn>
        <Card style={styles.done} accessibilityLabel={`You rated your rider ${state.myStars} out of 5. Thanks!`}>
          <View style={styles.doneIcon}>
            <Icon name="heart" size={18} color={color.coral} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.doneTitle}>Thanks for rating your rider</Text>
            <StarRow value={state.myStars} size={16} />
          </View>
        </Card>
      </FadeIn>
    );
  }
  if (!state.canRate) return null;

  const options = tagsForStars("customer", stars);
  const word = ratingWord(stars);
  const chars = [...comment.trim()].length;
  const nearLimit = chars > RATINGS.commentMaxChars - 40;

  function pickStars(value: number) {
    // A change of mood drops tags that no longer fit (praise vs problems).
    if ((value >= 4) !== (stars >= 4)) setTags([]);
    setStars(value);
    setError(null);
  }

  function toggleTag(code: string) {
    setTags((current) =>
      current.includes(code)
        ? current.filter((t) => t !== code)
        : current.length >= RATINGS.maxTags
          ? current
          : [...current, code],
    );
  }

  async function submit() {
    const checked = checkRating("customer", { stars, tags, comment });
    if ("error" in checked && checked.error) {
      setError(checked.error);
      return;
    }
    if (!("rating" in checked) || !checked.rating) return;
    setSending(true);
    setError(null);
    const failed = await onSubmit(checked.rating);
    setSending(false);
    if (failed) setError(failed);
  }

  return (
    <Card>
      <View style={styles.head}>
        <Text style={styles.title}>How was your rider?</Text>
        {state.rateBy ? <Text style={styles.by}>Rate by {shortDate(state.rateBy)}</Text> : null}
      </View>

      <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel="Rating, 1 to 5 stars">
        {Array.from({ length: RATINGS.maxStars }, (_, i) => i + 1).map((value) => (
          <Pressable
            key={value}
            onPress={() => pickStars(value)}
            accessibilityRole="radio"
            accessibilityLabel={`${value} star${value === 1 ? "" : "s"}, ${ratingWord(value)}`}
            accessibilityState={{ checked: stars === value, selected: stars === value }}
            hitSlop={4}
            style={({ pressed }) => [styles.starHit, pressed && { transform: [{ scale: 0.9 }] }]}
          >
            <Icon
              name={value <= stars ? "star" : "star-outline"}
              size={34}
              color={value <= stars ? color.coral : color.textSubtle}
            />
          </Pressable>
        ))}
      </View>
      <Text style={[styles.word, !word && styles.wordIdle]} accessibilityLiveRegion="polite">
        {word ?? ratingPrompt(0)}
      </Text>

      {stars > 0 ? (
        <FadeIn key={stars >= 4 ? "good" : "bad"}>
          <Text style={styles.prompt}>{ratingPrompt(stars)}</Text>
          <View style={styles.tags}>
            {options.map((tag) => (
              <Chip
                key={tag.code}
                role="checkbox"
                label={tag.label}
                selected={tags.includes(tag.code)}
                onPress={() => toggleTag(tag.code)}
              />
            ))}
          </View>
          <View style={{ marginTop: space.md }}>
            <TextField
              value={comment}
              onChangeText={setComment}
              placeholder={stars >= 4 ? "Anything else? (optional)" : "What happened? (optional)"}
              accessibilityLabel="Note for Norte"
              multiline
              maxLength={RATINGS.commentMaxChars + 20}
              hint={
                nearLimit
                  ? `${Math.max(0, RATINGS.commentMaxChars - chars)} characters left`
                  : "Only Norte sees your note. Your rider sees an average, never this rating."
              }
              error={chars > RATINGS.commentMaxChars ? `Keep the note under ${RATINGS.commentMaxChars} characters.` : undefined}
            />
          </View>
        </FadeIn>
      ) : null}

      {error ? (
        <View style={{ marginTop: space.md }}>
          <Notice>{error}</Notice>
        </View>
      ) : null}

      <View style={{ marginTop: space.lg }}>
        <KitButton
          variant="accent"
          icon="star"
          label={stars > 0 ? "Submit rating" : "Pick a score first"}
          onPress={() => void submit()}
          loading={sending}
          disabled={stars === 0 || chars > RATINGS.commentMaxChars}
        />
      </View>
    </Card>
  );
}

/** Read-only stars, e.g. "★★★★☆". */
export function StarRow({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <View style={styles.starRow} accessible accessibilityLabel={`${value} out of ${RATINGS.maxStars} stars`}>
      {Array.from({ length: RATINGS.maxStars }, (_, i) => (
        <Icon
          key={i}
          name={i < value ? "star" : "star-outline"}
          size={size}
          color={i < value ? color.coral : color.textSubtle}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.sm,
    flexWrap: "wrap",
  },
  title: {
    ...type.section,
    color: color.text,
  },
  by: {
    ...type.caption,
    color: color.textMuted,
  },
  stars: {
    flexDirection: "row",
    justifyContent: "center",
    gap: space.xs,
    marginTop: space.lg,
  },
  starHit: {
    minWidth: TOUCH,
    minHeight: TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  word: {
    ...type.label,
    color: color.text,
    textAlign: "center",
    marginTop: space.xs,
  },
  wordIdle: {
    ...type.caption,
    color: color.textMuted,
  },
  prompt: {
    ...type.label,
    color: color.text,
    marginTop: space.lg,
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.sm,
    marginTop: space.sm,
  },
  done: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  doneIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.coralSoft,
  },
  doneTitle: {
    ...type.label,
    fontFamily: font.semibold,
    color: color.text,
    marginBottom: 2,
  },
  starRow: {
    flexDirection: "row",
    gap: 2,
  },
});
