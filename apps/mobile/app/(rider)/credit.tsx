import { normalizeGcashReference, topupRequestProblem, topupStatusLabel } from "@norte/shared";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState, StyleSheet, Text, View } from "react-native";

import { NorteArt } from "@/components/art";
import {
  AppHeader,
  AppScreen,
  Card,
  EmptyState,
  KitButton,
  ListRow,
  Notice,
  Section,
  Segmented,
  StatTile,
  StatusPill,
  TextField,
  Toast,
  color,
  type,
  space,
} from "@/components/kit";
import { CreditEntrySheet, TopupSheet } from "@/features/rider/CreditSheets";
import {
  creditEntryIcon,
  creditHistoryLine,
  creditShortDate,
  needsCreditToGoOnline,
  openTopupCount,
  topupAmountCentavos,
  topupMethodLabel,
  topupStatusForRider,
  topupStatusIcon,
} from "@/features/rider/credit-catalog";
import { ContactNorte } from "@/features/shared/ContactNorte";
import { pesoFromCentavos } from "@/features/shared/money";
import { useAuth } from "@/lib/auth-context";
import { haptics } from "@/lib/haptics";
import {
  ONLINE_TOPUP_POLL_MS,
  cancelOnlineTopup,
  fetchCreditHistory,
  fetchCreditSummary,
  fetchOwnTopups,
  fetchTopup,
  fetchTopupSettings,
  openOnlineCheckout,
  requestTopup,
  startOnlineTopup,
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

type Tab = "add" | "topups" | "history";

/** An unpaid online payment whose checkout still works. */
function canContinueToGcash(row: TopupRequestRow, now: number): boolean {
  return (
    row.method !== "gcash_manual" &&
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

/** Start watching a top-up now (the poll stops ONLINE_TOPUP_POLL_MAX_MS later). */
function watchFromNow(id: string): Watching {
  return { id, startedAt: Date.now() };
}

/**
 * Commission credit (ADR-028, F6.3 / F6.4): balance, top up with Pay online (PayMongo: GCash, Maya or QR Ph) or by sending GCash and
 * entering the reference (manual, no screenshot), the rider's top-ups and the credit history, one tab each; a row
 * opens its details in a sheet. Ops switches each way on or off (`rider_credit_summary.online_enabled` /
 * `manual_enabled`).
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
  const [tab, setTab] = useState<Tab>("add");
  const [toast, setToast] = useState<{ text: string } | null>(null);
  const hideToast = useCallback(() => setToast(null), []);
  // Row details. The ids stay set after closing, so the sheet keeps its content while it slides out.
  const [sheet, setSheet] = useState<"topup" | "entry" | null>(null);
  const [topupId, setTopupId] = useState<string | null>(null);
  const [entryId, setEntryId] = useState<string | null>(null);
  const [topupError, setTopupError] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<"continue" | "cancel" | null>(null);
  // Manual GCash reference form
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  // Pay online
  const [payAmount, setPayAmount] = useState("");
  const [starting, setStarting] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payNote, setPayNote] = useState<string | null>(null);
  const [watching, setWatching] = useState<Watching | null>(null);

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
  // ONLINE_TOPUP_POLL_MAX_MS. Only while this screen is focused and the app is in front; one request at a time
  // (same guard as the fastest-rider poll in (customer)/request.tsx).
  useFocusEffect(
    useCallback(() => {
      if (!watching) return;
      let live = true;
      let inFlight = false;
      // The window restarts whenever the rider comes back to the app (e.g. after a long time in the payment app), and is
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
          setPayNote(null);
          setToast({ text: `${pesoFromCentavos(row.amountCentavos)} added to your credit.` });
        } else {
          setPayNote(`Your GCash payment: ${topupStatusLabel(row.status, row.method)}.`);
        }
        void load();
      };
      void poll();
      const timer = setInterval(() => void poll(), ONLINE_TOPUP_POLL_MS);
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

  const onlineOn = summary?.onlineEnabled === true;
  const manualOn = summary?.manualEnabled === true;
  const bothOff = summary != null && !onlineOn && !manualOn;

  // Pay online
  const payCentavos = topupAmountCentavos(payAmount);
  const payAmountError = amountProblem(payAmount, settings);
  const canPay = onlineOn && settings != null && payAmount.trim() !== "" && !payAmountError && !starting;

  async function onPay() {
    if (!canPay) return;
    setStarting(true);
    setPayError(null);
    setPayNote(null);
    const result = await startOnlineTopup(payCentavos);
    if (result.error || !result.topupId || !result.checkoutUrl) {
      setStarting(false);
      haptics.error();
      setPayError(result.error ?? "We couldn't start your GCash payment. Please try again.");
      return;
    }
    const opened = await openOnlineCheckout(result.checkoutUrl);
    setStarting(false);
    setWatching(watchFromNow(result.topupId));
    if (opened.error) {
      setPayError(opened.error);
    } else {
      setPayNote(
        PROTOTYPE_MODE
          ? "Prototype: no GCash opens. The payment is marked paid in a few seconds."
          : "Finish paying, then come back here. Your credit is added once the payment is confirmed.",
      );
      setPayAmount("");
    }
    void load();
  }

  const selectedTopup = topups.find((t) => t.id === topupId) ?? null;
  const selectedEntry = history.find((h) => h.id === entryId) ?? null;

  function openTopup(row: TopupRequestRow) {
    setNow(Date.now());
    setTopupError(null);
    setTopupId(row.id);
    setSheet("topup");
  }

  async function onContinue() {
    if (!selectedTopup?.checkoutUrl || rowBusy) return;
    setRowBusy("continue");
    setTopupError(null);
    const opened = await openOnlineCheckout(selectedTopup.checkoutUrl);
    setRowBusy(null);
    if (opened.error) {
      setTopupError(opened.error);
      return;
    }
    setSheet(null);
    setPayNote(null);
    setWatching(watchFromNow(selectedTopup.id));
  }

  async function onCancelPayment() {
    if (!selectedTopup || rowBusy) return;
    const { id, amountCentavos: amountToCancel } = selectedTopup;
    setRowBusy("cancel");
    setTopupError(null);
    const result = await cancelOnlineTopup(id);
    if (result.error) {
      setRowBusy(null);
      haptics.error();
      setTopupError(result.error);
      return;
    }
    // The server leaves a payment that was just paid as it is, without an error: say "cancelled" only when it is.
    const after = await fetchTopup(id).catch(() => null);
    await load();
    setRowBusy(null);
    if (watching?.id === id) setWatching(null);
    setPayNote(null);
    if (after?.row?.status !== "cancelled") return;
    setSheet(null);
    setToast({ text: `Your ${pesoFromCentavos(amountToCancel)} payment was cancelled.` });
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
    const result = await requestTopup(amountCentavos, reference, settings);
    setSending(false);
    if (result.error) {
      haptics.error();
      setSendError(result.error);
      return;
    }
    haptics.success();
    setToast({ text: `Sent. Norte checks your ${pesoFromCentavos(amountCentavos)} in GCash, then adds it to your credit.` });
    setTab("topups");
    setAmount("");
    setReference("");
    await load();
  }

  if (!allowed) return null;

  const amountPlaceholder = settings
    ? `${pesoFromCentavos(settings.topupMinCentavos)} to ${pesoFromCentavos(settings.topupMaxCentavos)}`
    : undefined;
  const openTopups = openTopupCount(topups);
  // What the rider's GCash payment is doing, above the tabs so it shows on each of them.
  const payStatus = payNote ?? (watching ? "Waiting for GCash to confirm your payment…" : null);
  const lowCredit = summary != null && needsCreditToGoOnline(summary);

  return (
    <>
      <AppScreen
        pinHeader
        refreshing={refreshing}
        onRefresh={() => void onRefresh()}
        header={
          <AppHeader
            tone="blue"
            compact
            eyebrow="Rider"
            title="Commission credit"
            onBack={() => (router.canGoBack() ? router.back() : openRiderTab("/(rider)/(tabs)/home", ["(rider)"]))}
          >
            <View style={styles.tiles}>
              <StatTile
                tone="blue"
                icon="wallet-outline"
                label="Available"
                value={summary ? pesoFromCentavos(summary.availableCentavos) : "—"}
                accent
              />
              <StatTile
                tone="blue"
                icon="lock-closed-outline"
                label="Held for jobs"
                value={summary ? pesoFromCentavos(summary.heldCentavos) : "—"}
              />
            </View>
          </AppHeader>
        }
      >
        {loadError || lowCredit || payStatus ? (
          <View key="status" style={styles.stack}>
            {loadError ? <Notice>{loadError}</Notice> : null}
            {summary && lowCredit ? (
              <Notice>
                {`You need at least ${pesoFromCentavos(summary.minOnlineCentavos)} of credit to go online. Norte takes its commission from your credit each time you deliver.`}
              </Notice>
            ) : null}
            {payStatus ? <Notice tone="info">{payStatus}</Notice> : null}
          </View>
        ) : null}

        {!summary && !loadError ? <EmptyState key="loading" icon="wallet-outline" title="Loading your credit…" loading /> : null}

        {summary ? (
          <Segmented<Tab>
            key="tabs"
            accessibilityLabel="Commission credit"
            value={tab}
            onChange={setTab}
            segments={[
              { key: "add", label: "Add credit" },
              { key: "topups", label: "Top-ups", count: openTopups },
              { key: "history", label: "History" },
            ]}
          />
        ) : null}

        {summary && tab === "add" ? (
          <View key="add" style={styles.sections}>
            {bothOff ? (
              <View>
                <Notice>Top-ups are paused right now. Contact Norte to add credit.</Notice>
                <ContactNorte compact />
              </View>
            ) : null}

            {onlineOn ? (
              <Section title="Pay online" hint="GCash, Maya or QR Ph. Your credit is added once the payment is confirmed.">
                <Card style={styles.stack}>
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
                    label="Pay online"
                    icon="wallet-outline"
                    onPress={() => void onPay()}
                    loading={starting}
                    disabled={!canPay}
                  />
                  {payError ? <Notice>{payError}</Notice> : null}
                </Card>
              </Section>
            ) : null}

            {manualOn && settings && !topupsOpen ? (
              <View>
                <Notice>Top-ups aren&apos;t open yet. Contact Norte to add credit.</Notice>
                <ContactNorte compact />
              </View>
            ) : null}

            {manualOn && !(settings && !topupsOpen) ? (
              <Section
                title={onlineOn ? "Or send GCash yourself" : "Send GCash to Norte"}
                hint="Then tell us the amount and reference number."
              >
                <Card style={styles.stack}>
                  <View style={styles.account}>
                    <Text style={styles.step}>1. Send GCash to</Text>
                    <Text style={styles.accountNumber} selectable>
                      {settings?.gcashNumber ?? "—"}
                    </Text>
                    <Text style={styles.accountName}>{settings?.gcashAccountName ?? ""}</Text>
                  </View>
                  <Text style={[styles.step, { marginTop: space.md }]}>2. Then enter what you sent</Text>
                  <TextField
                    label="Amount sent"
                    prefix="₱"
                    keyboardType="decimal-pad"
                    value={amount}
                    onChangeText={setAmount}
                    placeholder={amountPlaceholder}
                    accessibilityLabel="Amount sent in pesos"
                    error={amountError}
                  />
                  <TextField
                    label="GCash reference number"
                    keyboardType="number-pad"
                    value={reference}
                    onChangeText={setReference}
                    placeholder="From your GCash receipt"
                    accessibilityLabel="GCash reference number"
                    error={referenceError}
                    hint="Norte matches this number in its GCash history before adding your credit."
                  />
                  <KitButton
                    variant={onlineOn ? "outline" : "accent"}
                    label="Send for approval"
                    icon="send"
                    onPress={() => void onSend()}
                    loading={sending}
                    disabled={!canSend}
                  />
                  {sendError ? <Notice>{sendError}</Notice> : null}
                </Card>
              </Section>
            ) : null}
          </View>
        ) : null}

        {summary && tab === "topups" ? (
          <View key="topups" style={styles.stack}>
            {topups.length === 0 ? (
              <EmptyState icon="wallet-outline" art={<NorteArt name="pay" size={160} label="" />} title="No top-ups yet" body="Top-ups you send show here with their status." />
            ) : (
              <Card flush style={styles.list}>
                {topups.map((t, i) => {
                  const status = topupStatusForRider(t.status, t.method);
                  const peso = pesoFromCentavos(t.amountCentavos);
                  const detail = `${topupMethodLabel[t.method]} · ${creditShortDate(t.createdAt)}`;
                  return (
                    <ListRow
                      key={t.id}
                      label={peso}
                      detail={detail}
                      below={<StatusPill label={status.label} tone={status.tone} icon={topupStatusIcon[t.status]} />}
                      onPress={() => openTopup(t)}
                      accessibilityLabel={`${peso}, ${status.label}, ${detail}`}
                      accessibilityHint="Shows the details"
                      divider={i < topups.length - 1}
                    />
                  );
                })}
              </Card>
            )}
            {PROTOTYPE_MODE ? (
              <ListRow
                icon="construct-outline"
                label="Prototype: simulate Norte approving my top-ups"
                divider={false}
                onPress={() => {
                  simulateTopupApproval();
                  void load();
                }}
              />
            ) : null}
          </View>
        ) : null}

        {summary && tab === "history" ? (
          <View key="history">
            {history.length === 0 ? (
              <EmptyState icon="receipt-outline" title="No credit changes yet" />
            ) : (
              <Card flush style={styles.list}>
                {history.map((row, i) => {
                  const line = creditHistoryLine(row);
                  const date = creditShortDate(row.createdAt);
                  return (
                    <ListRow
                      key={row.id}
                      icon={creditEntryIcon[row.entry]}
                      label={line.label}
                      detail={date}
                      right={
                        <Text style={[styles.change, row.amountCentavos > 0 && styles.changeIn]}>{line.amount}</Text>
                      }
                      onPress={() => {
                        setEntryId(row.id);
                        setSheet("entry");
                      }}
                      accessibilityLabel={`${line.label}, ${line.amount}, ${date}`}
                      accessibilityHint="Shows the details"
                      divider={i < history.length - 1}
                    />
                  );
                })}
              </Card>
            )}
          </View>
        ) : null}
      </AppScreen>

      <TopupSheet
        visible={sheet === "topup"}
        row={selectedTopup}
        canContinue={selectedTopup != null && canContinueToGcash(selectedTopup, now)}
        busy={rowBusy}
        error={topupError}
        onContinue={() => void onContinue()}
        onCancel={() => void onCancelPayment()}
        onClose={() => setSheet(null)}
      />
      <CreditEntrySheet visible={sheet === "entry"} row={selectedEntry} onClose={() => setSheet(null)} />
      <Toast message={toast} onHide={hideToast} />
    </>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", gap: space.sm },
  stack: { gap: space.md },
  sections: { gap: space.xxl },
  // The pressed row's fill stays inside the card's corners.
  list: { overflow: "hidden" },
  account: { gap: space.xs },
  accountNumber: { ...type.title, color: color.text },
  accountName: { ...type.body, color: color.text },
  step: { ...type.label, color: color.textMuted },
  change: { ...type.label, color: color.textMuted },
  changeIn: { color: color.success },
});
