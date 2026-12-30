import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  IconTile,
  KitButton,
  Section,
  StatusPill,
  color,
  font,
  space,
  type,
} from "@/components/kit";
import { PromoCodeField } from "@/features/customer/PromoCodeField";
import { pesoFromCentavos } from "@/features/shared/money";
import { goBack } from "@/lib/go-back";
import { claimWelcome, fetchMyVouchers, takeWelcomeGift, voucherStatusLabel, voucherTitle, type MyVoucher } from "@/lib/vouchers";

/**
 * F9.1 — the customer's vouchers (ADR-039). Norte picks the best one for each order and takes it off the delivery
 * fee; this screen only shows what you have and lets you add a promo code.
 */
export default function VouchersScreen() {
  const [vouchers, setVouchers] = useState<MyVoucher[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (quiet: boolean) => {
    if (!quiet) setRefreshing(true);
    const result = await fetchMyVouchers();
    if (!quiet) setRefreshing(false);
    if (result.error) {
      setLoadError(result.error);
      return;
    }
    setLoadError(null);
    setVouchers(result.vouchers ?? []);
  }, []);

  useEffect(() => {
    let live = true;
    // A welcome missed at sign-up (offline, or the budget was full then) is claimed here; the server gives it once.
    // Seen here as a list, so no gift box for it later.
    void claimWelcome()
      .then(() => (takeWelcomeGift(), fetchMyVouchers()))
      .then((result) => {
        if (!live) return;
        if (result.error) setLoadError(result.error);
        else setVouchers(result.vouchers ?? []);
      });
    return () => {
      live = false;
    };
  }, []);

  const now = new Date();
  const ready = (vouchers ?? []).filter((v) => isUsable(v, now)).length;

  return (
    <AppScreen
      pinHeader
      stickyColor={color.blue}
      refreshing={refreshing}
      onRefresh={() => void load(false)}
      header={
        <AppHeader
          tone="blue"
          eyebrow={vouchers ? `${ready} ready to use` : "Discounts"}
          title="Vouchers"
          onBack={() => goBack("/(customer)/(tabs)/account")}
        />
      }
    >
      <Section key="promo" title="Have a promo code?">
        <Card>
          <PromoCodeField onApplied={() => void load(true)} />
        </Card>
      </Section>
      {loadError && vouchers == null ? (
        <Card key="error">
          <EmptyState
            icon="cloud-offline-outline"
            art={<NorteArt name="offline" size={160} label="" />}
            title="Couldn't load your vouchers"
            body={loadError}
            action={<KitButton variant="outline" icon="refresh" label="Try again" onPress={() => void load(false)} />}
          />
        </Card>
      ) : vouchers == null ? (
        <Card key="loading">
          <EmptyState icon="pricetag-outline" loading title="Loading your vouchers…" />
        </Card>
      ) : vouchers.length === 0 ? (
        <Card key="empty">
          <EmptyState
            icon="pricetag-outline"
            art={<NorteArt name="empty" size={180} label="" />}
            title="No vouchers yet"
            body="Vouchers come off your delivery fee. You get them as a new customer, after a delivery, on every 10th order, and from Norte promo codes."
          />
        </Card>
      ) : (
        <View key="list" style={{ gap: space.md }}>
          {vouchers.map((v) => (
            <VoucherRow key={v.id} voucher={v} />
          ))}
          <Text style={styles.tip}>The best voucher is used on your next order, one per order.</Text>
        </View>
      )}
    </AppScreen>
  );
}

/** Usable now: the 15-minute expiry sweep may not have caught one past its end yet. */
function isUsable(v: MyVoucher, now: Date): boolean {
  if (v.status === "reserved") return true;
  return (v.status === "issued" || v.status === "released") && new Date(v.expiresAt) > now;
}

function VoucherRow({ voucher: v }: { voucher: MyVoucher }) {
  const usable = isUsable(v, new Date());
  const detail =
    v.status === "spent" && v.appliedCentavos != null
      ? `Saved ${pesoFromCentavos(v.appliedCentavos)}`
      : usable
        ? `Use by ${new Date(v.expiresAt).toLocaleDateString("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" })}`
        : null;
  return (
    <Card>
      <View style={styles.top}>
        <IconTile icon="pricetag-outline" tone={usable ? "success" : "muted"} />
        <View style={styles.info}>
          <Text style={[styles.name, !usable && styles.faded]}>{voucherTitle(v)}</Text>
          {detail ? <Text style={styles.detail}>{detail}</Text> : null}
        </View>
        <View>
          <StatusPill
            label={voucherStatusLabel(v.status, v.expiresAt)}
            tone={v.status === "reserved" ? "info" : usable ? "success" : "muted"}
          />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", gap: space.md },
  info: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...type.label, fontFamily: font.bold, color: color.text },
  faded: { color: color.textMuted },
  detail: { ...type.caption, color: color.textMuted },
  tip: { ...type.caption, color: color.textMuted, textAlign: "center", paddingHorizontal: space.lg },
});
