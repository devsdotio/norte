import { normalizeGcashReference, topupRequestProblem, topupStatusLabel } from "@norte/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState, Text, View } from "react-native";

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
  XENDIT_TOPUP_POLL_MS,
  cancelXenditTopup,
  fetchCreditHistory,
  fetchCreditSummary,
  fetchOwnTopups,
  fetchTopup,
  fetchTopupSettings,
  openXenditCheckout,
  requestTopup,
  startXenditTopup,
  topupPollStep,
  type CreditLedgerRow,
  type CreditSummaryWithMethods,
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

/** An unpaid Pay with GCash payment whose checkout still works. */
function canContinueToGcash(row: TopupRequestRow, now: number): boolean {
  return (
    row.method === "xendit" &&
    row.status === "pending" &&
    row.checkoutUrl != null &&
    (row.expiresAt == null || Date.parse(row.expiresAt) > now)
  );
}

/** What's wrong with a typed amount, or undefined (same limits as the server). */
function amountProblem(input: string, settings: TopupSettings | null): string | undefined {
  if (input.trim() === "" || !settings) return undefined;
  const centavos = topupAmountCentavos(input);
  if (Number.isNaN(centavos)) return "Enter the amount in pesos, e.g. 500.";
  return (
    topupRequestProblem(centavos, "0000000000", {
      minCentavos: settings.topupMinCentavos,
      maxCentavos: settings.topupMaxCentavos,
    }) ?? undefined
  );
}

type Watching = { id: string; startedAt: number };

/** Start watching a top-up now (the poll stops XENDIT_TOPUP_POLL_MAX_MS later). */
function watchFromNow(id: string): Watching {
  return { id, startedAt: Date.now() };
}

/**
 * Commission credit (ADR-028, F6.3 / F6.4): balance, top up with Pay with GCash (Xendit) or by sending GCash and
 * entering the reference (manual, no screenshot), the rider's top-ups and the credit history. Ops switches each
 * way on or off (`rider_credit_summary.xendit_enabled` / `manual_enabled`).
 */
export default function RiderCreditScreen() {
  const { user } = useAuth();
  const allowed = useRiderArea(user?.id, ["home"]);
  // norte://credit?topup=<id>: the /pay/return bounce after GCash.
  const params = useLocalSearchParams<{ topup?: string }>();
  const [summary, setSummary] = useState<CreditSummaryWithMethods | null>(null);
  const [settings, setSettings] = useState<TopupSettings | null>(null);
  const [topups, setTopups] = useState<TopupRequestRow[]>([]);
  const [history, setHistory] = useState<CreditLedgerRow[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Manual GCash reference form
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);
  // Pay with GCash
  const [payAmount, setPayAmount] = useState("");
  const [starting, setStarting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payNote, setPayNote] = useState<string | null>(null);
  const [watching, setWatching] = useState<Watching | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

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
      setNow(Date.now());
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "We couldn't load your credit. Pull down to try again.");
    }
  }, []);

  // Load on focus, and again whenever the rider comes back to the app (e.g. from GCash).
  useFocusEffect(
    useCallback(() => {
      void load();
      const sub = AppState.addEventListener("change", (next) => {
        if (next === "active") void load();
      });
      return () => sub.remove();
    }, [load]),
  );

  // Back from the /pay/return bounce: watch that top-up.
  const linkedTopup = typeof params.topup === "string" && params.topup !== "" ? params.topup : null;
  const handledLink = useRef<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!linkedTopup || handledLink.current === linkedTopup) return;
      handledLink.current = linkedTopup;
      setWatching(watchFromNow(linkedTopup));
    }, [linkedTopup]),
  );

  // F6.3 — after opening a checkout, check the top-up every few seconds until it leaves `pending`, for at most
  // XENDIT_TOPUP_POLL_MAX_MS. Only while this screen is focused and the app is in front; one request at a time
  // (same guard as the fastest-rider poll in (customer)/request.tsx).
  useFocusEffect(
    useCallback(() => {
      if (!watching) return;
      let live = true;
      let inFlight = false;
      // The window restarts whenever the rider comes back to the app (e.g. after a long time in GCash), and is
      // only checked after a fetch, so the app always looks once before giving up.
      let windowStart = watching.startedAt;
      const poll = async () => {
        if (!live || inFlight || AppState.currentState !== "active") return;
        inFlight = true;
        let row: TopupRequestRow | null = null;
        try {
          row = (await fetchTopup(watching.id)).row ?? null;
        } catch {
          row = null;
        } finally {
          inFlight = false;
        }
        if (!live) return;
        const step = topupPollStep(row?.status ?? null, Date.now() - windowStart);
        if (step === "keep_polling") return;
        setWatching(null);
        setNow(Date.now());
        if (step === "give_up" || !row) {
          setPayNote("Still waiting for GCash to confirm. Pull down to refresh in a little while.");
          void load();
          return;
        }
        if (row.status === "approved") {
          haptics.success();
          setPayNote(`${pesoFromCentavos(row.amountCentavos)} added to your credit.`);
        } else {
          setPayNote(`Your GCash payment: ${topupStatusLabel(row.status, row.method)}.`);
        }
        void load();
      };
      void poll();
      const timer = setInterval(() => void poll(), XENDIT_TOPUP_POLL_MS);
      const sub = AppState.addEventListener("change", (next) => {
        if (next !== "active") return;
        windowStart = Date.now();
        void poll();
      });
      return () => {
        live = false;
        clearInterval(timer);
        sub.remove();
      };
    }, [watching, load]),
  );

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const xenditOn = summary?.xenditEnabled === true;
  const manualOn = summary?.manualEnabled === true;
  const bothOff = summary != null && !xenditOn && !manualOn;

  // Pay with GCash
  const payCentavos = topupAmountCentavos(payAmount);
  const payAmountError = amountProblem(payAmount, settings);
  const canPay = xenditOn && settings != null && payAmount.trim() !== "" && !payAmountError && !starting;

  async function onPay() {
    if (!canPay) return;
    setStarting(true);
    setPayError(null);
    setPayNote(null);
    const result = await startXenditTopup(payCentavos);
    if (result.error || !result.topupId || !result.checkoutUrl) {
      setStarting(false);
      haptics.error();
      setPayError(result.error ?? "We couldn't start your GCash payment. Please try again.");
      return;
    }
    const opened = await openXenditCheckout(result.checkoutUrl);
    setStarting(false);
    setWatching(watchFromNow(result.topupId));
    if (opened.error) {
      setPayError(opened.error);
    } else {
      setPayNote(
        PROTOTYPE_MODE
          ? "Prototype: no GCash opens. The payment is marked paid in a few seconds."
          : "Finish paying in GCash, then come back here. Your credit is added once GCash confirms.",
      );
      setPayAmount("");
    }
    void load();
  }

  async function onContinue(row: TopupRequestRow) {
    if (!row.checkoutUrl || rowBusy) return;
    setRowBusy(row.id);
    setPayError(null);
    const opened = await openXenditCheckout(row.checkoutUrl);
    setRowBusy(null);
    if (opened.error) {
      setPayError(opened.error);
      return;
    }
    setWatching(watchFromNow(row.id));
  }

  async function onCancelPayment(row: TopupRequestRow) {
    if (rowBusy) return;
    setRowBusy(row.id);
    setPayError(null);
    const result = await cancelXenditTopup(row.id);
    setRowBusy(null);
    if (result.error) {
      haptics.error();
      setPayError(result.error);
      return;
    }
    if (watching?.id === row.id) setWatching(null);
    setPayNote(null);
    await load();
  }

  // Manual GCash reference
  const topupsOpen = Boolean(settings?.gcashNumber);
  const amountCentavos = topupAmountCentavos(amount);
  // Check as it's typed, once there's something to check (same rules as the server).
  const amountError = amountProblem(amount, settings);
  const referenceDigits = normalizeGcashReference(reference);
  const referenceError =
    reference.trim() === "" || /^\d{10,16}$/.test(referenceDigits)
      ? undefined
      : "The reference number is 10 to 16 digits, on your GCash receipt.";
  const canSend =
    manualOn &&
    topupsOpen &&
    amount.trim() !== "" &&
    reference.trim() !== "" &&
    !amountError &&
    !referenceError &&
    !sending;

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

  const amountPlaceholder = settings
    ? `${pesoFromCentavos(settings.topupMinCentavos)} to ${pesoFromCentavos(settings.topupMaxCentavos)}`
    : undefined;
  const topupHint = xenditOn
    ? "Pay Norte with GCash. Your credit is added once GCash confirms."
    : manualOn
      ? "Send GCash to Norte, then tell us the amount and reference number."
      : undefined;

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

      <Section key="topup" title="Top up" hint={topupHint}>
        <View style={{ gap: space.md }}>
          {bothOff ? (
            <View>
              <Notice>Top-ups are paused right now. Contact Norte to add credit.</Notice>
              <ContactNorte compact />
            </View>
          ) : null}

          {xenditOn ? (
            <Card style={{ gap: space.md }}>
              <TextField
                label="Amount"
                prefix="₱"
                keyboardType="decimal-pad"
                value={payAmount}
                onChangeText={(v) => {
                  setPayAmount(v);
                  setPayError(null);
                }}
                placeholder={amountPlaceholder}
                accessibilityLabel="Amount to top up in pesos"
                error={payAmountError}
              />
              <KitButton
                variant="accent"
                label="Pay with GCash"
                icon="wallet-outline"
                onPress={() => void onPay()}
                loading={starting}
                disabled={!canPay}
              />
              {watching ? <Notice tone="info">Waiting for GCash to confirm your payment…</Notice> : null}
              {payError ? <Notice>{payError}</Notice> : null}
              {payNote ? <Notice tone="info">{payNote}</Notice> : null}
            </Card>
          ) : null}

          {manualOn ? (
            settings && !topupsOpen ? (
              <View>
                <Notice>Top-ups aren&apos;t open yet. Contact Norte to add credit.</Notice>
                <ContactNorte compact />
              </View>
            ) : (
              <Card style={{ gap: space.md }}>
                {xenditOn ? (
                  <Text style={{ ...type.label, color: color.textMuted }}>Or send GCash yourself</Text>
                ) : null}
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
                  placeholder={amountPlaceholder}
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
                <KitButton variant={xenditOn ? "outline" : "accent"} label="Send for approval" icon="send" onPress={() => void onSend()} loading={sending} disabled={!canSend} />
                {sendError ? <Notice>{sendError}</Notice> : null}
                {sentNote ? <Notice tone="info">{sentNote}</Notice> : null}
              </Card>
            )
          ) : null}
        </View>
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
              const status = topupStatusForRider(t.status, t.method);
              const how = t.method === "xendit" ? "Pay with GCash" : `ref ${t.gcashReference ?? "—"}`;
              const unpaid = t.method === "xendit" && t.status === "pending";
              const last = i === topups.length - 1;
              return (
                <View key={t.id}>
                  <ListRow
                    label={`${pesoFromCentavos(t.amountCentavos)} · ${how}`}
                    detail={t.reviewNote ? `${shortDate(t.createdAt)} · “${t.reviewNote}”` : shortDate(t.createdAt)}
                    right={<StatusPill label={status.label} tone={status.tone} />}
                    divider={!unpaid && !last}
                  />
                  {unpaid ? (
                    <View
                      style={{
                        flexDirection: "row",
                        gap: space.sm,
                        paddingHorizontal: space.md,
                        paddingBottom: space.md,
                      }}
                    >
                      {canContinueToGcash(t, now) ? (
                        <KitButton
                          flex
                          variant="blue"
                          label="Continue to GCash"
                          onPress={() => void onContinue(t)}
                          disabled={rowBusy != null}
                        />
                      ) : null}
                      <KitButton
                        flex
                        variant="outline"
                        label="Cancel"
                        onPress={() => void onCancelPayment(t)}
                        loading={rowBusy === t.id}
                        disabled={rowBusy != null}
                      />
                    </View>
                  ) : null}
                </View>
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
