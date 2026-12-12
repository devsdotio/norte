import { brandColors, graphiteColors } from "@norte/shared";
import { StyleSheet, Text, View } from "react-native";

import { Icon } from "./kit/Icon";
import { font } from "./kit/theme";

export type HeroArtifactKind = "welcome" | "list" | "job" | "sms" | "place";

/**
 * The real object behind each sign-in step, drawn small in the hero instead
 * of a decorative icon: the Pabili list a rider shops from, the SMS that
 * brings the code, and the landmark note a rider reads at the door. Riders get
 * the job ticket; the welcome screen shows the two together, one errand.
 * Decorative: hidden from screen readers (the sheet says the same in words).
 */
export function HeroArtifact({ kind }: { kind: HeroArtifactKind }) {
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {kind === "welcome" ? (
        <View style={styles.pair}>
          <ListSlip />
          <View style={styles.pairFront}>
            <JobTicket />
          </View>
        </View>
      ) : kind === "list" ? (
        <ListSlip />
      ) : kind === "job" ? (
        <JobTicket />
      ) : kind === "sms" ? (
        <SmsBubble />
      ) : (
        <PlaceNote />
      )}
    </View>
  );
}

const LIST = [
  { item: "2 kg rice", done: true },
  { item: "Pandesal, 10 pcs", done: true },
  { item: "Paracetamol", done: false },
];

/** A Pabili list on a paper slip, two items already bought. */
function ListSlip() {
  return (
    <View style={[styles.slip, { transform: [{ rotate: "3deg" }] }]}>
      <View style={styles.slipTear} />
      <Text style={styles.slipTitle}>Pabili list</Text>
      {LIST.map((row) => (
        <View key={row.item} style={styles.slipRow}>
          <View style={[styles.box, row.done && styles.boxDone]}>
            {row.done ? <Icon name="checkmark" size={10} color={brandColors.white} /> : null}
          </View>
          <Text style={[styles.slipItem, row.done && styles.slipItemDone]} numberOfLines={1}>
            {row.item}
          </Text>
        </View>
      ))}
      <View style={styles.slipRule} />
      <Text style={styles.slipTotal}>about ₱180</Text>
    </View>
  );
}

/** A rider's job: where to buy, where to bring it. */
function JobTicket() {
  return (
    <View style={[styles.ticket, { transform: [{ rotate: "-3deg" }] }]}>
      <View style={styles.ticketHead}>
        <Icon name="bicycle" size={14} color={brandColors.white} />
        <Text style={styles.ticketTitle}>New job</Text>
      </View>
      <View style={styles.stop}>
        <View style={styles.stopDot} />
        <Text style={styles.slipItem} numberOfLines={1}>
          Public market
        </Text>
      </View>
      <View style={styles.stopLine} />
      <View style={styles.stop}>
        <View style={[styles.stopDot, styles.stopDotEnd]} />
        <Text style={styles.slipItem} numberOfLines={1}>
          Blue gate, Cogon
        </Text>
      </View>
    </View>
  );
}

/** The SMS that carries the sign-in code, digits hidden. */
function SmsBubble() {
  return (
    <View style={styles.smsWrap}>
      <Text style={styles.smsFrom}>From Norte</Text>
      <View style={styles.sms}>
        <Text style={styles.smsText}>Your sign-in code is</Text>
        <View style={styles.smsCode}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={styles.smsDigit} />
          ))}
        </View>
      </View>
    </View>
  );
}

/** A landmark note, the way a rider is told where to stop. */
function PlaceNote() {
  return (
    <View style={[styles.note, { transform: [{ rotate: "-2deg" }] }]}>
      <View style={styles.notePin}>
        <Icon name="location" size={14} color={brandColors.white} />
      </View>
      <View style={styles.noteText}>
        <Text style={styles.noteLandmark} numberOfLines={2}>
          Blue gate beside the chapel
        </Text>
        <Text style={styles.noteArea}>Brgy. Cogon</Text>
      </View>
    </View>
  );
}

const PAPER = "#FFFDF8";
const INK = brandColors.graphiteNavy;

const styles = StyleSheet.create({
  // ---- list slip ----
  slip: {
    width: 168,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
    borderRadius: 6,
    backgroundColor: PAPER,
    boxShadow: "inset 0 -3px 0 rgba(18, 20, 31, 0.06), 0 10px 18px -12px rgba(18, 20, 31, 0.45)",
  },
  slipTear: {
    position: "absolute",
    top: 0,
    left: 10,
    right: 10,
    borderTopWidth: 2,
    borderStyle: "dashed",
    borderColor: "rgba(18, 20, 31, 0.12)",
  },
  slipTitle: {
    fontFamily: font.extrabold,
    fontSize: 13,
    letterSpacing: -0.2,
    color: INK,
    marginBottom: 8,
  },
  slipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 6,
  },
  box: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "rgba(18, 20, 31, 0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  boxDone: {
    backgroundColor: brandColors.sunsetCoral,
    borderColor: brandColors.sunsetCoral,
  },
  slipItem: {
    flex: 1,
    fontFamily: font.medium,
    fontSize: 12,
    color: INK,
  },
  slipItemDone: {
    color: "rgba(18, 20, 31, 0.45)",
    textDecorationLine: "line-through",
  },
  slipRule: {
    height: 1,
    marginTop: 2,
    marginBottom: 6,
    backgroundColor: "rgba(18, 20, 31, 0.1)",
  },
  slipTotal: {
    alignSelf: "flex-end",
    fontFamily: font.bold,
    fontSize: 12,
    color: INK,
  },
  // ---- job ticket, and the pair on the welcome screen ----
  pair: {
    flexDirection: "row",
    alignItems: "flex-end",
  },
  pairFront: {
    marginLeft: -14,
    marginBottom: -22,
  },
  ticket: {
    width: 160,
    padding: 12,
    borderRadius: 16,
    backgroundColor: brandColors.white,
    boxShadow: "inset 0 -3px 0 rgba(18, 20, 31, 0.05), 0 10px 18px -12px rgba(18, 20, 31, 0.45)",
  },
  ticketHead: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: INK,
  },
  ticketTitle: {
    fontFamily: font.bold,
    fontSize: 12,
    color: brandColors.white,
  },
  stop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  stopDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2.5,
    borderColor: brandColors.electricBlue,
  },
  stopDotEnd: {
    borderColor: brandColors.sunsetCoral,
    backgroundColor: brandColors.sunsetCoral,
  },
  stopLine: {
    width: 2,
    height: 10,
    marginLeft: 4,
    marginVertical: 2,
    backgroundColor: "rgba(18, 20, 31, 0.15)",
  },
  // ---- sms ----
  smsWrap: {
    width: 188,
  },
  smsFrom: {
    marginBottom: 6,
    marginLeft: 4,
    fontFamily: font.semibold,
    fontSize: 12,
    color: brandColors.white,
  },
  sms: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 20,
    borderBottomLeftRadius: 6,
    backgroundColor: brandColors.white,
    boxShadow: "inset 0 -3px 0 rgba(18, 20, 31, 0.05), 0 10px 18px -12px rgba(18, 20, 31, 0.45)",
  },
  smsText: {
    fontFamily: font.medium,
    fontSize: 13,
    color: INK,
  },
  smsCode: {
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
  },
  smsDigit: {
    width: 16,
    height: 20,
    borderRadius: 5,
    backgroundColor: graphiteColors.raised,
    opacity: 0.85,
  },
  // ---- place note ----
  note: {
    width: 190,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: brandColors.white,
    boxShadow: "inset 0 -3px 0 rgba(18, 20, 31, 0.05), 0 10px 18px -12px rgba(18, 20, 31, 0.45)",
  },
  notePin: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brandColors.sunsetCoral,
  },
  noteText: {
    flex: 1,
  },
  noteLandmark: {
    fontFamily: font.bold,
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: -0.2,
    color: INK,
  },
  noteArea: {
    marginTop: 2,
    fontFamily: font.regular,
    fontSize: 12,
    color: "rgba(18, 20, 31, 0.6)",
  },
});
