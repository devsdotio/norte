import {
  ErrandStatus,
  PHASE1_BOGO,
  brandColors,
  centavosToPhp,
  doorSettlementDueCentavos,
  nextRiderStatus,
  phpToCentavos,
} from "@norte/shared";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Button, ErrorText, Field, Screen, Subtitle, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  fetchErrandReceipt,
  pickErrandReceiptImage,
  submitErrandReceipt,
  type PickedReceiptImage,
} from "@/lib/errand-receipts";
import {
  acceptErrand,
  advanceErrand,
  declineErrand,
  fetchActiveErrands,
  fetchIncomingErrands,
  settleErrand,
  type ErrandRow,
} from "@/lib/errands";

function secondsLeft(iso: string | null, nowMs: number): number | null {
  if (!iso) return null;
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.round((at - nowMs) / 1000));
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

const ADVANCE_LABEL: Record<string, string> = {
  purchasing: "Start shopping",
  picking_up: "Mark picked up",
  in_transit: "On the way to customer",
  delivered: "Mark delivered",
};

const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  purchasing: "Shopping",
  picking_up: "Picking up",
  in_transit: "In transit",
};

export default function RiderJobsScreen() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<ErrandRow[] | null>(null);
  const [activeJobs, setActiveJobs] = useState<ErrandRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [receiptJobId, setReceiptJobId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [receiptImage, setReceiptImage] = useState<PickedReceiptImage | null>(null);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [receiptTotals, setReceiptTotals] = useState<Record<string, number>>({});
  const [cashCollected, setCashCollected] = useState("");
  const [tipAmount, setTipAmount] = useState("");
  const [settleBusy, setSettleBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    const [incoming, active] = await Promise.all([
      fetchIncomingErrands(user.id),
      fetchActiveErrands(user.id),
    ]);
    setLoading(false);
    if (incoming.error) {
      setError(incoming.error);
      return;
    }
    if (active.error) {
      setError(active.error);
      return;
    }
    const activeRows = active.errands ?? [];
    setJobs(incoming.errands ?? []);
    setActiveJobs(activeRows);

    const totals: Record<string, number> = {};
    await Promise.all(
      activeRows
        .filter((row) => row.kind === "pabili" && row.status === ErrandStatus.InTransit)
        .map(async (row) => {
          const result = await fetchErrandReceipt(row.id);
          if (result.receipt) {
            totals[row.id] = result.receipt.goodsTotalCentavos;
          }
        }),
    );
    setReceiptTotals(totals);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const handle = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(handle);
  }, []);

  async function onAccept(job: ErrandRow) {
    setActingId(job.id);
    setError(null);
    const result = await acceptErrand(job.id);
    setActingId(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    // Reload: the accepted job moves to the active list.
    await load();
  }

  async function onDecline(job: ErrandRow) {
    setActingId(job.id);
    setError(null);
    const result = await declineErrand(job.id);
    setActingId(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    setJobs((prev) => (prev ?? []).filter((row) => row.id !== job.id));
  }

  function receiptFormFor(job: ErrandRow): boolean {
    return receiptJobId === job.id;
  }

  async function onPickReceipt(job: ErrandRow) {
    setError(null);
    const picked = await pickErrandReceiptImage();
    if (!picked) {
      return;
    }
    setReceiptJobId(job.id);
    setReceiptImage(picked);
  }

  async function onSubmitReceipt(job: ErrandRow) {
    const totalPhp = Number.parseFloat(receiptAmount.replace(/,/g, ""));
    if (!Number.isFinite(totalPhp) || totalPhp <= 0) {
      setError("Enter the total printed on the receipt.");
      return;
    }
    if (!receiptImage) {
      setError("Attach a photo of the receipt first.");
      return;
    }

    setReceiptJobId(job.id);
    setReceiptBusy(true);
    setError(null);
    const result = await submitErrandReceipt({
      errandId: job.id,
      fileUri: receiptImage.uri,
      mimeType: receiptImage.mimeType,
      goodsTotalCentavos: phpToCentavos(totalPhp),
    });
    setReceiptBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    setReceiptJobId(null);
    setReceiptAmount("");
    setReceiptImage(null);
    await load();
  }

  function dueCentavosFor(job: ErrandRow): number {
    const goods = job.kind === "pabili" ? (receiptTotals[job.id] ?? 0) : 0;
    const tipPhp = Number.parseFloat(tipAmount.replace(/,/g, ""));
    const tip = Number.isFinite(tipPhp) && tipPhp > 0 ? phpToCentavos(tipPhp) : 0;
    return doorSettlementDueCentavos({
      goodsCentavos: goods,
      deliveryFeeCentavos: job.deliveryFeeCentavos,
      tipCentavos: tip,
    });
  }

  async function onSettle(job: ErrandRow) {
    const cashPhp = Number.parseFloat(cashCollected.replace(/,/g, ""));
    const tipPhp = tipAmount.trim() ? Number.parseFloat(tipAmount.replace(/,/g, "")) : 0;

    if (!Number.isFinite(cashPhp) || cashPhp < 0) {
      setError("Enter the cash you collected at the door.");
      return;
    }
    if (!Number.isFinite(tipPhp) || tipPhp < 0) {
      setError("Tip must be zero or more.");
      return;
    }

    const due = dueCentavosFor(job);
    if (phpToCentavos(cashPhp) < due) {
      setError(
        `Collect at least ₱${centavosToPhp(due).toLocaleString("en-PH")} before completing.`,
      );
      return;
    }

    setSettleBusy(true);
    setError(null);
    const result = await settleErrand({
      errandId: job.id,
      cashCollectedCentavos: phpToCentavos(cashPhp),
      tipCentavos: phpToCentavos(tipPhp),
    });
    setSettleBusy(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    setCashCollected("");
    setTipAmount("");
    await load();
  }

  async function onAdvance(job: ErrandRow) {
    const next = nextRiderStatus(job.status, job.kind);
    if (!next) return;
    setActingId(job.id);
    setError(null);
    const result = await advanceErrand(job.id, next);
    setActingId(null);
    if (result.error) {
      setError(result.error);
      return;
    }
    await load();
  }

  return (
    <Screen scroll={false}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        <Title>Incoming jobs</Title>
        <Subtitle>
          A customer picked you. Confirm within {PHASE1_BOGO.riderConfirmTimeoutSeconds / 60}{" "}
          minutes or the request goes back to them.
        </Subtitle>

        {error ? <ErrorText>{error}</ErrorText> : null}

        {loading && !jobs ? (
          <Text style={{ color: "#94A3B8", fontSize: 13, marginBottom: 12 }}>Loading…</Text>
        ) : null}

        {jobs && jobs.length === 0 ? (
          <Text style={{ color: "#94A3B8", fontSize: 13, marginBottom: 12 }}>
            No pending jobs. Stay online to appear in customer searches.
          </Text>
        ) : null}

        {jobs?.map((job) => {
          const remaining = secondsLeft(job.confirmExpiresAt, nowMs);
          const expired = remaining === 0;
          const acting = actingId === job.id;

          return (
            <View
              key={job.id}
              style={{
                backgroundColor: "#1E293B",
                borderRadius: 12,
                padding: 14,
                marginBottom: 12,
              }}
            >
              <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>
                {job.description ?? "Pabili request"}
              </Text>
              <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 6 }}>
                Budget ₱{centavosToPhp(job.estimatedGoodsCentavos).toLocaleString("en-PH")} ·
                delivery ₱{centavosToPhp(job.deliveryFeeCentavos).toLocaleString("en-PH")}
              </Text>
              <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                Drop-off: {job.dropoffLandmark}
              </Text>
              {job.pickupHint ? (
                <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                  Store: {job.pickupHint}
                </Text>
              ) : null}
              <Text
                style={{
                  color: expired ? "#FCA5A5" : brandColors.lavenderMist,
                  fontSize: 14,
                  marginTop: 8,
                  fontWeight: "600",
                }}
              >
                {remaining == null
                  ? job.status
                  : expired
                    ? "Confirm window expired"
                    : `Confirm in ${formatCountdown(remaining)}`}
              </Text>

              <View style={{ marginTop: 10 }}>
                <Button
                  label="Accept job"
                  onPress={() => void onAccept(job)}
                  loading={acting}
                  disabled={expired || actingId != null}
                />
              </View>
              <Button
                label="Decline"
                variant="ghost"
                onPress={() => void onDecline(job)}
                disabled={expired || actingId != null}
              />
            </View>
          );
        })}

        {activeJobs.length > 0 ? (
          <View style={{ marginBottom: 12 }}>
            <Text
              style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600", marginBottom: 8 }}
            >
              Active jobs
            </Text>
            {activeJobs.map((job) => {
              const next = nextRiderStatus(job.status, job.kind);
              const due = dueCentavosFor(job);
              return (
                <View
                  key={job.id}
                  style={{
                    backgroundColor: "#1E293B",
                    borderRadius: 12,
                    padding: 14,
                    marginBottom: 12,
                  }}
                >
                  <Text style={{ color: "#E2E8F0", fontSize: 16, fontWeight: "600" }}>
                    {job.description ?? "Pabili request"}
                  </Text>
                  <Text style={{ color: brandColors.lavenderMist, fontSize: 13, marginTop: 6 }}>
                    {STATUS_LABEL[job.status] ?? job.status} · drop-off {job.dropoffLandmark}
                  </Text>
                  <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                    Collect at door: ₱
                    {centavosToPhp(
                      job.estimatedGoodsCentavos + job.deliveryFeeCentavos,
                    ).toLocaleString("en-PH")}
                  </Text>
                  {job.kind === "pabili" && job.status === ErrandStatus.Purchasing ? (
                    <View style={{ marginTop: 10 }}>
                      <Text style={{ color: "#E2E8F0", fontSize: 14, fontWeight: "600" }}>
                        Receipt
                      </Text>
                      <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                        Photograph the store receipt, then head to the customer.
                      </Text>
                      <View style={{ marginTop: 8 }}>
                        <Field
                          keyboardType="decimal-pad"
                          value={receiptFormFor(job) ? receiptAmount : ""}
                          onChangeText={(text) => {
                            setReceiptJobId(job.id);
                            setReceiptAmount(text);
                          }}
                          placeholder="Actual goods total (PHP)"
                        />
                      </View>
                      <Button
                        label={receiptImage && receiptFormFor(job) ? "Receipt photo attached" : "Attach receipt photo"}
                        variant="ghost"
                        onPress={() => void onPickReceipt(job)}
                        disabled={receiptBusy || actingId != null}
                      />
                      <Button
                        label="Submit receipt & head to customer"
                        onPress={() => void onSubmitReceipt(job)}
                        loading={receiptBusy}
                        disabled={receiptBusy || actingId != null}
                      />
                    </View>
                  ) : job.status === ErrandStatus.InTransit ? (
                    <View
                      style={{
                        marginTop: 12,
                        borderTopWidth: 1,
                        borderTopColor: "#334155",
                        paddingTop: 12,
                      }}
                    >
                      <Text style={{ color: "#E2E8F0", fontSize: 14, fontWeight: "600" }}>
                        Cash at the door: ₱{centavosToPhp(due).toLocaleString("en-PH")}
                      </Text>
                      <Text style={{ color: "#94A3B8", fontSize: 13, marginTop: 4 }}>
                        {job.kind === "pabili"
                          ? `Receipt goods ₱${centavosToPhp(receiptTotals[job.id] ?? 0).toLocaleString("en-PH")} + delivery ₱${centavosToPhp(job.deliveryFeeCentavos).toLocaleString("en-PH")}`
                          : `Delivery ₱${centavosToPhp(job.deliveryFeeCentavos).toLocaleString("en-PH")}`}
                        {tipAmount.trim() ? " + tip" : ""}
                      </Text>
                      <View style={{ marginTop: 8 }}>
                        <Field
                          keyboardType="decimal-pad"
                          value={cashCollected}
                          onChangeText={setCashCollected}
                          placeholder="Cash collected (PHP)"
                        />
                        <Field
                          keyboardType="decimal-pad"
                          value={tipAmount}
                          onChangeText={setTipAmount}
                          placeholder="Tip (optional)"
                        />
                      </View>
                      <Button
                        label="Confirm cash & complete delivery"
                        onPress={() => void onSettle(job)}
                        loading={settleBusy}
                        disabled={settleBusy || actingId != null}
                      />
                    </View>
                  ) : next ? (
                    <View style={{ marginTop: 10 }}>
                      <Button
                        label={ADVANCE_LABEL[next] ?? next}
                        onPress={() => void onAdvance(job)}
                        loading={actingId === job.id}
                        disabled={actingId != null}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {jobs?.some((job) => job.status === ErrandStatus.AwaitingConfirm) ? (
          <Button label="Refresh" variant="ghost" onPress={() => void load()} loading={loading} />
        ) : null}
      </ScrollView>
    </Screen>
  );
}
