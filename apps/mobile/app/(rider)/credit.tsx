import { normalizeGcashReference, topupRequestProblem } from "@norte/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  StatTile,
  StatusPill,
  TextField,
  color,
  type,
  space,
} from "@/components/kit";
import {
  creditHistoryLine,
  needsCreditToGoOnline,
  topupAmountCentavos,
  topupStatusForRider,
} from "@/features/rider/credit-catalog";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { pesoFromCentavos } from "@/features/shared/money";
import { useAuth } from "@/lib/auth-context";
import { haptics } from "@/lib/haptics";
import {
  fetchCreditHistory,
  fetchCreditSummary,
  fetchOwnTopups,
  fetchTopupSettings,
  requestTopup,
  type CreditLedgerRow,
  type CreditSummary,
  type TopupRequestRow,
  type TopupSettings,
} from "@/lib/rider-credit";
import { openRiderTab } from "@/lib/rider-nav";
import { useRiderArea } from "@/lib/use-rider-area";
import { simulateTopupApproval } from "@/prototype/backend";
import { PROTOTYPE_MODE } from "@/prototype/mode";

function shortDate(iso: string): string {
  return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * Commission credit (ADR-028, F6.3 / F6.4): balance, top up by GCash
 * (amount + reference number, no screenshot), the rider's top-ups and the
 * credit history.
 */
export default function RiderCreditScreen() {
  const { user } = useAuth();
  const allowed = useRiderArea(user?.id, ["home"]);
  const [summary, setSummary] = useState<CreditSummary | null>(null);
  const [settings, setSettings] = useState<TopupSettings | null>(null);
  const [topups, setTopups] = useState<TopupRequestRow[]>([]);
  const [history, setHistory] = useState<CreditLedgerRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [s, t, list, ledger] = await Promise.all([
        fetchCreditSummary(),
        fetchTopupSettings(),
        fetchOwnTopups(),
        fetchCreditHistory(),
      ]);
      setSummary(s);
      setSettings(t);
      setTopups(list);
      setHistory(ledger);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "We couldn't load your credit. Pull down to try again.");
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const topupsOpen = Boolean(settings?.gcashNumber);
  const amountCentavos = topupAmountCentavos(amount);
  // Check as it's typed, once there's something to check (same rules as the server).
  const amountError =
    amount.trim() === "" || !settings
      ? undefined
      : Number.isNaN(amountCentavos)
        ? "Enter the amount in pesos, e.g. 500."
        : (topupRequestProblem(amountCentavos, "0000000000", {
            minCentavos: settings.topupMinCentavos,
            maxCentavos: settings.topupMaxCentavos,
          }) ?? undefined);
  const referenceDigits = normalizeGcashReference(reference);
  const referenceError =
    reference.trim() === "" || /^\d{10,16}$/.test(referenceDigits)
      ? undefined
      : "The reference number is 10 to 16 digits, on your GCash receipt.";
  const canSend =
    topupsOpen && amount.trim() !== "" && reference.trim() !== "" && !amountError && !referenceError && !sending;

  async function onSend() {
    if (!settings || !canSend) return;
    setSending(true);
    setSendError(null);
    setSentNote(null);
    const result = await requestTopup(amountCentavos, reference, settings);
    setSending(false);
    if (result.error) {
      haptics.error();
      setSendError(result.error);
      return;
    }
    haptics.success();
    setSentNote(
      `Sent. Norte checks ${pesoFromCentavos(amountCentavos)} with reference ${referenceDigits} in GCash, then adds it to your credit.`,
    );
    setAmount("");
    setReference("");
    await load();
  }

  if (!allowed) return null;

  return (
    <AppScreen
      pinHeader
      refreshing={refreshing}
      onRefresh={() => void onRefresh()}
      header={
        <AppHeader tone="blue" compact eyebrow="Rider" title="Commission credit" onBack={() => (router.canGoBack() ? router.back() : openRiderTab("/(rider)/(tabs)/home", ["(rider)"]))}>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <StatTile
              tone="blue"
              icon="wallet-outline"
              label="Available"
              value={summary ? pesoFromCentavos(summary.availableCentavos) : "—"}
              accent
            />
            <StatTile tone="blue" icon="lock-closed-outline" label="Held for jobs" value={summary ? pesoFromCentavos(summary.heldCentavos) : "—"} />
          </View>
        </AppHeader>
      }
    >
      {loadError ? <Notice key="error">{loadError}</Notice> : null}

      {summary && needsCreditToGoOnline(summary) ? (
        <Notice key="low">
          {`You need at least ${pesoFromCentavos(summary.minOnlineCentavos)} of credit to go online. Norte takes its commission from your credit each time you deliver.`}
        </Notice>
      ) : null}

      <Section key="topup" title="Top up" hint="Send GCash to Norte, then tell us the amount and reference number.">
        {settings && !topupsOpen ? (
          <View>
            <Notice>Top-ups aren&apos;t open yet. Contact Norte to add credit.</Notice>
            <ContactNorte compact />
          </View>
        ) : (
          <Card style={{ gap: space.md }}>
            <View style={{ gap: space.xs }}>
              <Text style={{ ...type.label, color: color.textMuted }}>1. Send GCash to</Text>
              <Text style={{ ...type.title, color: color.text }} selectable>
                {settings?.gcashNumber ?? "—"}
              </Text>
              <Text style={{ ...type.body, color: color.text }}>{settings?.gcashAccountName ?? ""}</Text>
            </View>
            <Text style={{ ...type.label, color: color.textMuted }}>2. Then enter what you sent</Text>
            <TextField
              label="Amount sent"
              prefix="₱"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={(v) => {
                setAmount(v);
                setSentNote(null);
              }}
              placeholder={
                settings
                  ? `${pesoFromCentavos(settings.topupMinCentavos)} to ${pesoFromCentavos(settings.topupMaxCentavos)}`
                  : undefined
              }
              accessibilityLabel="Amount sent in pesos"
              error={amountError}
            />
            <TextField
              label="GCash reference number"
              keyboardType="number-pad"
              value={reference}
              onChangeText={(v) => {
                setReference(v);
                setSentNote(null);
              }}
              placeholder="From your GCash receipt"
              accessibilityLabel="GCash reference number"
              error={referenceError}
              hint="Norte matches this number in its GCash history before adding your credit."
            />
            <KitButton variant="accent" label="Send for approval" icon="send" onPress={() => void onSend()} loading={sending} disabled={!canSend} />
            {sendError ? <Notice>{sendError}</Notice> : null}
            {sentNote ? <Notice tone="info">{sentNote}</Notice> : null}
          </Card>
        )}
        {PROTOTYPE_MODE ? (
          <View style={{ marginTop: space.md }}>
            <ListRow
              icon="construct-outline"
              label="Prototype: simulate Norte approving my top-ups"
              divider={false}
              onPress={() => {
                simulateTopupApproval();
                void load();
              }}
            />
          </View>
        ) : null}
      </Section>

      <Section key="topups" title="Your top-ups">
        {topups.length === 0 ? (
          <EmptyState icon="wallet-outline" title="No top-ups yet" body="Top-ups you send show here with their status." />
        ) : (
          <Card flush>
            {topups.map((t, i) => {
              const status = topupStatusForRider(t.status);
              return (
                <ListRow
                  key={t.id}
                  label={`${pesoFromCentavos(t.amountCentavos)} · ref ${t.gcashReference}`}
                  detail={t.reviewNote ? `${shortDate(t.createdAt)} · “${t.reviewNote}”` : shortDate(t.createdAt)}
                  right={<StatusPill label={status.label} tone={status.tone} />}
                  divider={i < topups.length - 1}
                />
              );
            })}
          </Card>
        )}
      </Section>

      <Section key="history" title="Credit history" hint="Every change to your credit, newest first.">
        {history.length === 0 ? (
          <EmptyState icon="receipt-outline" title="No credit changes yet" />
        ) : (
          <Card flush>
            {history.map((row, i) => {
              const line = creditHistoryLine(row);
              return (
                <ListRow
                  key={row.id}
                  label={line.label}
                  detail={line.detail ? `${shortDate(row.createdAt)} · ${line.detail}` : shortDate(row.createdAt)}
                  right={
                    <Text style={{ ...type.label, color: row.amountCentavos > 0 ? color.text : color.textMuted }}>
                      {line.amount}
                    </Text>
                  }
                  divider={i < history.length - 1}
                />
              );
            })}
          </Card>
        )}
      </Section>
    </AppScreen>
  );
}

