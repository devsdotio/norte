import {
  ErrandStatus,
  centavosToPhp,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  nextRiderStatus,
  phpToCentavos,
  type PinKind,
  isOverGoodsCap,
} from "@norte/shared";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { RiderJobsView } from "@/features/rider/RiderJobsView";
import { overCapConfirmMessage } from "@/features/rider/over-cap";
import { useAuth } from "@/lib/auth-context";
import { useRiderArea } from "@/lib/use-rider-area";
import { confirmAction } from "@/lib/confirm";
import { haptics } from "@/lib/haptics";
import { Linking } from "react-native";

import {
  fetchDropoffProof,
  fetchMyPinReports,
  fetchSellerProof,
  proofSignedUrl,
  reportWrongPin,
  submitDropoffProof,
  type SellerProof,
} from "@/lib/job-proofs";
import {
  captureCameraPhoto,
  fetchErrandReceipt,
  captureErrandReceiptPhoto,
  submitErrandReceipt,
  type PickedReceiptImage,
} from "@/lib/errand-receipts";
import {
  acceptErrand,
  advanceErrand,
  declineErrand,
  fetchActiveErrands,
  fetchErrand,
  fetchErrandCustomer,
  fetchIncomingErrands,
  settleErrand,
  type ErrandCustomer,
  type ErrandRow,
} from "@/lib/errands";
import { useLiveErrands } from "@/lib/use-live-errands";

/** How often to re-check a pick waiting for confirm (see useLiveErrands). */
const INCOMING_POLL_MS = 15_000;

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
  // ADR-031: drop-off photo per job, and pins already reported (`${id}:${pin}`).
  const [dropoffTaken, setDropoffTaken] = useState<Record<string, boolean>>({});
  const [dropoffBusyId, setDropoffBusyId] = useState<string | null>(null);
  const [pinReports, setPinReports] = useState<Set<string>>(new Set());
  const [pinJob, setPinJob] = useState<ErrandRow | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  // F3.4 — what the customer said about paying the seller, per Padeliver job.
  const [sellerProofs, setSellerProofs] = useState<Record<string, SellerProof>>({});
  // F1.2 — who each job is for. Fetched once per job: live updates reload the
  // lists often, and the track record doesn't change mid-errand.
  const [customers, setCustomers] = useState<Record<string, ErrandCustomer | null>>({});
  const customersAsked = useRef<Set<string>>(new Set());
  // Approved riders, or one finishing an errand after being suspended.
  const allowed = useRiderArea(user?.id, ["home", "jobs"]);

  /** `quiet`: a live update, so no spinner and earlier errors stay until it succeeds. */
  const load = useCallback(async (quiet = false) => {
    if (!user) return;
    if (!quiet) {
      setLoading(true);
      setError(null);
    }
    const [incoming, active] = await Promise.all([
      fetchIncomingErrands(user.id),
      fetchActiveErrands(user.id),
    ]);
    setLoading(false);
    if (incoming.error) {
      if (!quiet) setError(incoming.error);
      return;
    }
    if (active.error) {
      if (!quiet) setError(active.error);
      return;
    }
    const activeRows = active.errands ?? [];
    setJobs(incoming.errands ?? []);
    setActiveJobs(activeRows);

    const newIds = [...(incoming.errands ?? []), ...activeRows]
      .map((row) => row.id)
      .filter((id) => !customersAsked.current.has(id));
    newIds.forEach((id) => customersAsked.current.add(id));
    void Promise.all(
      newIds.map(async (id) => [id, await fetchErrandCustomer(id)] as const),
    ).then((found) => {
      const known = found.filter(([id, customer]) => {
        // Nothing back (offline, or not readable yet): ask again on the next load.
        if (!customer) customersAsked.current.delete(id);
        return customer != null;
      });
      if (known.length > 0) setCustomers((prev) => ({ ...prev, ...Object.fromEntries(known) }));
    });

    const totals: Record<string, number> = {};
    const photos: Record<string, boolean> = {};
    const sellers: Record<string, SellerProof> = {};
    const inTransit = activeRows.filter((row) => row.status === ErrandStatus.InTransit);
    const [reports] = await Promise.all([
      fetchMyPinReports(activeRows.map((row) => row.id)),
      ...inTransit
        .filter((row) => row.kind === "pabili")
        .map(async (row) => {
          const result = await fetchErrandReceipt(row.id);
          if (result.receipt) {
            totals[row.id] = result.receipt.goodsTotalCentavos;
          }
        }),
      ...inTransit.map(async (row) => {
        const result = await fetchDropoffProof(row.id);
        photos[row.id] = result.proof != null;
      }),
      ...activeRows
        .filter((row) => row.kind === "padeliver")
        .map(async (row) => {
          const result = await fetchSellerProof(row.id);
          if (result.proof) sellers[row.id] = result.proof;
        }),
    ]);
    setSellerProofs(sellers);
    setReceiptTotals(totals);
    setDropoffTaken(photos);
    setPinReports(reports);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  // F5.6 — picks and status changes show up without refreshing. A pick the
  // customer cancels removes this rider from the errand, which Realtime can't
  // tell them (RLS), so poll while a pick is waiting for confirm.
  useLiveErrands(user ? { riderId: user.id } : null, () => void load(true), {
    pollMs: jobs && jobs.length > 0 ? INCOMING_POLL_MS : undefined,
  });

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
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
    // Reload: the accepted job moves to the active list.
    await load();
  }

  async function onDecline(job: ErrandRow) {
    // Declining hands the request back to the customer and can't be undone.
    const sure = await confirmAction({
      title: "Decline this request?",
      message: "It goes back to the customer to pick another rider. You can't undo this.",
      confirmLabel: "Decline",
      destructive: true,
    });
    if (!sure) return;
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

  async function onPickReceipt(job: ErrandRow) {
    setError(null);
    const capture = await captureErrandReceiptPhoto();
    if ("error" in capture) {
      setError(capture.error);
      return;
    }
    if ("cancelled" in capture) {
      return;
    }
    setReceiptJobId(job.id);
    setReceiptImage(capture.photo);
  }

  function askOverCap(capCentavos: number): Promise<boolean> {
    return confirmAction({
      title: "Over the new-customer limit",
      message: overCapConfirmMessage(capCentavos),
      confirmLabel: "Submit receipt",
    });
  }

  async function onSubmitReceipt(job: ErrandRow) {
    const totalPhp = Number.parseFloat(receiptAmount.replace(/,/g, ""));
    if (!Number.isFinite(totalPhp) || totalPhp <= 0) {
      setError("Enter the total printed on the receipt.");
      return;
    }
    if (!receiptImage) {
      setError("Take a photo of the receipt first.");
      return;
    }

    const goodsTotalCentavos = phpToCentavos(totalPhp);
    // F1.2 — over a new customer's cap: ask before anything is uploaded.
    let confirmOverCap = false;
    const cap = job.goodsCapCentavos;
    if (cap != null && isOverGoodsCap(goodsTotalCentavos, cap)) {
      if (!(await askOverCap(cap))) return;
      confirmOverCap = true;
    }

    setReceiptJobId(job.id);
    setReceiptBusy(true);
    setError(null);
    const send = (confirmed: boolean) =>
      submitErrandReceipt({
        errandId: job.id,
        fileUri: receiptImage.uri,
        mimeType: receiptImage.mimeType,
        goodsTotalCentavos,
        confirmOverCap: confirmed,
      });
    let result = await send(confirmOverCap);

    if (result.kind === "over_limit" && !confirmOverCap) {
      // This screen's cap was out of date: read the errand's cap, ask, retry.
      const fresh = await fetchErrand(job.id);
      const freshCap = fresh.errand?.goodsCapCentavos ?? null;
      if (freshCap == null) {
        setReceiptBusy(false);
        setError(result.error ?? "We couldn't save the receipt. Please try again.");
        return;
      }
      if (!(await askOverCap(freshCap))) {
        setReceiptBusy(false);
        return;
      }
      result = await send(true);
    }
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

  /** ADR-031: the photo is saved as soon as it is taken; a retake replaces it. */
  async function onTakeDropoff(job: ErrandRow) {
    setError(null);
    const capture = await captureCameraPhoto("the drop-off");
    if ("error" in capture) {
      setError(capture.error);
      return;
    }
    if ("cancelled" in capture) return;
    setDropoffBusyId(job.id);
    const result = await submitDropoffProof({
      errandId: job.id,
      fileUri: capture.photo.uri,
      mimeType: capture.photo.mimeType,
    });
    setDropoffBusyId(null);
    if (result.error) {
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
    setDropoffTaken((prev) => ({ ...prev, [job.id]: true }));
  }

  async function onReportPin(pin: PinKind, note: string) {
    if (!pinJob) return;
    setPinBusy(true);
    setError(null);
    const result = await reportWrongPin({ errandId: pinJob.id, pin, note });
    setPinBusy(false);
    if (result.error) {
      setPinJob(null);
      setError(result.error);
      return;
    }
    haptics.success();
    setPinReports((prev) => new Set(prev).add(`${pinJob.id}:${pin}`));
    setPinJob(null);
  }

  async function onOpenSellerScreenshot(storagePath: string) {
    const result = await proofSignedUrl(storagePath);
    if (result.error || !result.url) {
      setError(result.error ?? "We couldn't open the screenshot. Please try again.");
      return;
    }
    await Linking.openURL(result.url);
  }

  function reportedPins(job: ErrandRow): PinKind[] {
    return (["pickup", "dropoff"] as PinKind[]).filter((pin) => pinReports.has(`${job.id}:${pin}`));
  }

  function tipCentavos(): number {
    const tipPhp = Number.parseFloat(tipAmount.replace(/,/g, ""));
    return Number.isFinite(tipPhp) && tipPhp > 0 ? phpToCentavos(tipPhp) : 0;
  }

  /** Receipt goods collected at the door: only on a rider-fronted Pabili (F2.4). */
  function doorGoodsFor(job: ErrandRow): number {
    return doorGoodsCentavos({
      kind: job.kind,
      settlementMode: job.settlementMode,
      goodsCentavos: receiptTotals[job.id] ?? 0,
    });
  }

  function dueCentavosFor(job: ErrandRow): number {
    return doorSettlementDueCentavos({
      goodsCentavos: doorGoodsFor(job),
      deliveryFeeCentavos: job.deliveryFeeCentavos,
      serviceFeeCentavos: job.serviceFeeCentavos,
      tipCentavos: tipCentavos(),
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
      setError(`Collect at least ₱${centavosToPhp(due).toLocaleString("en-PH")} before completing.`);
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
      haptics.error();
      setError(result.error);
      return;
    }
    haptics.success();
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

  if (!allowed) return null;

  return (
    <RiderJobsView
      jobs={jobs}
      activeJobs={activeJobs}
      loading={loading}
      error={error}
      nowMs={nowMs}
      actingId={actingId}
      onAccept={(job) => void onAccept(job)}
      onDecline={(job) => void onDecline(job)}
      onAdvance={(job) => void onAdvance(job)}
      onReload={() => void load()}
      onBack={() => router.back()}
      receiptFor={(job) => ({
        amount: receiptJobId === job.id ? receiptAmount : "",
        onAmount: (text) => {
          setReceiptJobId(job.id);
          setReceiptAmount(text);
        },
        photoAttached: receiptImage != null && receiptJobId === job.id,
        onAttach: () => void onPickReceipt(job),
        onSubmit: () => void onSubmitReceipt(job),
        busy: receiptBusy,
      })}
      settleFor={(job) => ({
        dueCentavos: dueCentavosFor(job),
        receiptGoodsCentavos: doorGoodsFor(job),
        tipCentavos: tipCentavos(),
        cash: cashCollected,
        onCash: setCashCollected,
        tip: tipAmount,
        onTip: setTipAmount,
        onSubmit: () => void onSettle(job),
        busy: settleBusy,
      })}
      dropoffFor={(job) => ({
        photoTaken: dropoffTaken[job.id] === true,
        onTake: () => void onTakeDropoff(job),
        busy: dropoffBusyId === job.id,
      })}
      pinReportFor={(job) => ({ reported: reportedPins(job), onOpen: () => setPinJob(job) })}
      customerFor={(job) => customers[job.id] ?? null}
      sellerProofFor={(job) => {
        const proof = sellerProofs[job.id];
        if (!proof) return null;
        const path = proof.storagePath;
        return { note: proof.note, onOpenScreenshot: path ? () => void onOpenSellerScreenshot(path) : undefined };
      }}
      pinDialog={{
        job: pinJob,
        reported: pinJob ? reportedPins(pinJob) : [],
        busy: pinBusy,
        onSubmit: (pin, note) => void onReportPin(pin, note),
        onClose: () => setPinJob(null),
      }}
    />
  );
}
