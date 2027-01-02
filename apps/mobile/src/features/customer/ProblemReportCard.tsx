import {
  PROBLEM_KINDS,
  PROBLEM_REPORTS,
  ProblemKind,
  checkProblemReport,
  phpToCentavos,
  problemKindLabel,
  problemOutcomeLabel,
  type ProblemReportInput,
} from "@norte/shared";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { Card, Chip, FadeIn, Icon, KitButton, Notice, StatusPill, TextField, color, radius, space, type } from "@/components/kit";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
import { pickItemPhoto } from "@/lib/customer-gallery";
import type { ProblemReportState } from "@/lib/problem-reports";

import { pesoFromCentavos } from "../shared/money";

export type ProblemPhotoDraft = { id: string; uri: string };

type ProblemReportCardProps = {
  state: ProblemReportState;
  /** Uploads the photos and files the report; resolves with an error sentence, or null when it went through. */
  onSubmit: (report: ProblemReportInput & { photos: ProblemPhotoDraft[] }) => Promise<string | null>;
};

function shortDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * F7.4 — "Something wrong with your order?" on a delivered errand, for 48 hours. Folded into one line until the
 * customer opens it, so a good delivery isn't nagged. Once sent it shows what was reported and, when ops closes it,
 * what happened. The errand stays delivered; Norte moves no money (the rider pays back in person).
 */
export function ProblemReportCard({ state, onSubmit }: ProblemReportCardProps) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ProblemKind | null>(null);
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [photos, setPhotos] = useState<ProblemPhotoDraft[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const captureKey = `problem:${state.errandId}`;
  const formDraft = { kind, note, amount, photos };
  useInterruptedCapture(state.canReport ? captureKey : null, ({ draft, photo }) => {
    const d = draft as typeof formDraft;
    setOpen(true);
    setKind(d.kind);
    setNote(d.note);
    setAmount(d.amount);
    setPhotos([...d.photos, ...(photo ? [{ id: Crypto.randomUUID(), uri: photo.uri }] : [])].slice(0, PROBLEM_REPORTS.photosMax));
  });

  const report = state.report;
  if (report) {
    const resolved = report.status === "resolved";
    return (
      <FadeIn>
        <Card accessibilityLabel={resolved ? "Your problem report was looked into" : "Your problem report was sent"}>
          <View style={styles.head}>
            <Text style={styles.title}>{resolved ? "We looked into your report" : "We got your report"}</Text>
            <StatusPill label={resolved ? "Closed" : "Open"} tone={resolved ? "success" : "info"} />
          </View>
          <Text style={styles.body}>{problemKindLabel(report.kind)}</Text>
          {resolved && report.outcome ? (
            <View style={styles.outcome}>
              <Icon name="checkmark-circle" size={18} color={color.success} />
              <Text style={styles.outcomeText}>
                {problemOutcomeLabel(report.outcome, "customer")}
                {report.refundedCentavos != null ? ` · ${pesoFromCentavos(report.refundedCentavos)}` : ""}
              </Text>
            </View>
          ) : (
            <Text style={styles.muted}>
              {"Norte will check your receipt and photos and contact you and your rider. You'll get a notification when it's sorted."}
            </Text>
          )}
          {resolved && report.resolutionNote ? <Text style={styles.muted}>{report.resolutionNote}</Text> : null}
        </Card>
      </FadeIn>
    );
  }
  if (!state.canReport) return null;

  if (!open) {
    return (
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Something wrong with your order? Report a problem"
        style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}
      >
        <Icon name="alert-circle-outline" size={18} color={color.textMuted} />
        <Text style={styles.linkText}>Something wrong with your order?</Text>
        <Text style={styles.linkAction}>Report a problem</Text>
      </Pressable>
    );
  }

  const chars = [...note.trim()].length;
  const php = Number.parseFloat(amount.replace(/,/g, ""));
  const claimedCentavos = kind === ProblemKind.Overcharged && Number.isFinite(php) && php > 0 ? phpToCentavos(php) : null;

  async function addPhoto(source: "camera" | "library") {
    if (photos.length >= PROBLEM_REPORTS.photosMax) return;
    const picked = await withCapture(
      { key: captureKey, route: `/(customer)/request?errand=${state.errandId}`, draft: formDraft },
      () => pickItemPhoto(source),
    );
    if ("cancelled" in picked) return;
    if ("error" in picked) {
      setError(picked.error);
      return;
    }
    setPhotos((list) => [...list, { id: Crypto.randomUUID(), uri: picked.uri }].slice(0, PROBLEM_REPORTS.photosMax));
  }

  async function submit() {
    if (sending) return;
    const checked = checkProblemReport({ kind, note, amountCentavos: claimedCentavos });
    if ("error" in checked && checked.error) {
      setError(checked.error);
      return;
    }
    if (!("report" in checked) || !checked.report) return;
    setSending(true);
    setError(null);
    const failed = await onSubmit({ ...checked.report, photos });
    setSending(false);
    if (failed) setError(failed);
  }

  return (
    <Card>
      <View style={styles.head}>
        <Text style={styles.title}>What went wrong?</Text>
        {state.reportBy ? <Text style={styles.by}>Until {shortDateTime(state.reportBy)}</Text> : null}
      </View>

      <View style={styles.kinds}>
        {PROBLEM_KINDS.map((k) => (
          <Chip key={k.value} label={k.label} selected={kind === k.value} onPress={() => { setKind(k.value); setError(null); }} />
        ))}
      </View>
      {kind ? <Text style={styles.muted}>{PROBLEM_KINDS.find((k) => k.value === kind)?.hint}</Text> : null}

      {kind === ProblemKind.Overcharged ? (
        <View style={{ marginTop: space.md }}>
          <TextField
            label="How much too much did you pay?"
            prefix="₱"
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            accessibilityLabel="Amount you paid too much, in pesos"
          />
        </View>
      ) : null}

      <View style={{ marginTop: space.md }}>
        <TextField
          label="Tell us what happened"
          value={note}
          onChangeText={setNote}
          placeholder="e.g. The rice wasn't in the bag"
          multiline
          maxLength={PROBLEM_REPORTS.noteMaxChars + 20}
          hint="Only Norte sees this. We'll contact you and your rider."
          error={chars > PROBLEM_REPORTS.noteMaxChars ? `Keep it under ${PROBLEM_REPORTS.noteMaxChars} characters.` : undefined}
        />
      </View>

      <Text style={[styles.label, { marginTop: space.md }]}>Photos (optional, up to {PROBLEM_REPORTS.photosMax})</Text>
      <View style={styles.photos}>
        {photos.map((ph, i) => (
          <View key={ph.id} style={styles.thumbWrap}>
            <Image source={{ uri: ph.uri }} style={styles.thumb} accessibilityLabel={`Photo ${i + 1}`} />
            <Pressable
              onPress={() => setPhotos((list) => list.filter((p) => p.id !== ph.id))}
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${i + 1}`}
              hitSlop={8}
              style={styles.remove}
            >
              <Icon name="close" size={14} color={color.white} />
            </Pressable>
          </View>
        ))}
      </View>
      {photos.length < PROBLEM_REPORTS.photosMax ? (
        <View style={styles.photoButtons}>
          <View style={{ flex: 1 }}>
            <KitButton variant="outline" icon="camera-outline" label="Take photo" onPress={() => void addPhoto("camera")} />
          </View>
          <View style={{ flex: 1 }}>
            <KitButton variant="outline" icon="images-outline" label="From gallery" onPress={() => void addPhoto("library")} />
          </View>
        </View>
      ) : null}

      {error ? (
        <View style={{ marginTop: space.md }}>
          <Notice>{error}</Notice>
        </View>
      ) : null}

      <View style={[styles.actions, { marginTop: space.lg }]}>
        <KitButton
          variant="accent"
          icon="send"
          label="Send report"
          onPress={() => void submit()}
          loading={sending}
          disabled={sending || kind == null || chars > PROBLEM_REPORTS.noteMaxChars}
        />
        <KitButton variant="quiet" label="Not now" onPress={() => setOpen(false)} disabled={sending} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" },
  title: { ...type.section, color: color.text },
  by: { ...type.caption, color: color.textMuted },
  body: { ...type.body, color: color.text, marginTop: space.sm },
  muted: { ...type.caption, color: color.textMuted, marginTop: space.sm },
  label: { ...type.label, color: color.text },
  outcome: { flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.sm },
  outcomeText: { ...type.body, color: color.text, flex: 1 },
  link: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.sm,
    paddingVertical: space.sm,
    minHeight: 44,
  },
  linkText: { ...type.caption, color: color.textMuted },
  linkAction: { ...type.label, color: color.blue },
  kinds: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.md },
  photos: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
  thumbWrap: { width: 72, height: 72 },
  thumb: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: color.lavender },
  remove: {
    position: "absolute",
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.text,
    alignItems: "center",
    justifyContent: "center",
  },
  photoButtons: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
  actions: { gap: space.sm },
});
