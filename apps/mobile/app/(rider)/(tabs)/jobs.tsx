import {
  ErrandStatus,
  SettlementMode,
  centavosToPhp,
  commissionOnDeliveryCentavos,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  isOverGoodsCap,
  nextRiderStatus,
  phpToCentavos,
  riderEarnedCentavos,
  type PinKind,
  type RiderReleaseReason,
} from "@norte/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Linking } from "react-native";

import { openPicks } from "@/features/rider/home-state";
import { overCapConfirmMessage } from "@/features/rider/over-cap";
import { RiderJobsView, type JobsTab } from "@/features/rider/RiderJobsView";
import { useRiderWork } from "@/features/rider/rider-work";
import { usePastJobs } from "@/features/rider/use-past-jobs";
import { pesoFromCentavos } from "@/features/shared/money";
import { useAuth } from "@/lib/auth-context";
import { confirmAction } from "@/lib/confirm";
import {
  captureCameraPhoto,
  captureErrandReceiptPhoto,
  fetchErrandReceipt,
  submitErrandReceipt,
  type PickedReceiptImage,
} from "@/lib/errand-receipts";
import { budgetState, fetchBudgetRequests, requestBudget, type BudgetState } from "@/lib/budget-requests";
import { advanceErrand, fetchErrand, releaseErrand, settleErrand, type ErrandRow } from "@/lib/errands";
import { haptics } from "@/lib/haptics";
import {
  fetchDropoffProof,
  fetchMyPinReports,
  fetchSellerProof,
  proofSignedUrl,
  reportWrongPin,
  submitDropoffProof,
  type SellerProof,
} from "@/lib/job-proofs";
import { useNow } from "@/lib/use-now";

/** What the rider has typed or photographed for one job, not sent yet. */
type JobForm = { receiptAmount: string; receiptImage: PickedReceiptImage | null; cash: string; tip: string };
/** F6.5 — a Pabili being bought with money the customer pays back has a budget the rider may ask to raise. */
function hasBudget(job: ErrandRow): boolean {
  return (
    job.kind === "pabili" &&
    job.status === ErrandStatus.Purchasing &&
    job.settlementMode !== SettlementMode.CustomerPaidSeller
  );
}

const EMPTY_FORM: JobForm = { receiptAmount: "", receiptImage: null, cash: "", tip: "" };

/** Rider Jobs (F5.7): new requests, the job in hand with its receipt and cash steps, and past jobs (F6.4). */
export default function RiderJobsScreen() {
  const { user } = useAuth();
  const work = useRiderWork();
  const { incoming, active, setJobError } = work;
  const now = useNow((incoming ?? []).length > 0);

  // Kept per job, so an amount typed for one job never shows up on another.
  const [forms, setForms] = useState<Record<string, JobForm>>({});
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [receiptBusyId, setReceiptBusyId] = useState<string | null>(null);
  const [settleBusyId, setSettleBusyId] = useState<string | null>(null);
  const [receiptTotals, setReceiptTotals] = useState<Record<string, number>>({});
  // ADR-031: drop-off photo per job, and pins already reported (`${id}:${pin}`).
  const [dropoffTaken, setDropoffTaken] = useState<Record<string, boolean>>({});
  const [dropoffBusyId, setDropoffBusyId] = useState<string | null>(null);
  const [pinReports, setPinReports] = useState<Set<string>>(new Set());
  const [pinJob, setPinJob] = useState<ErrandRow | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  // F6.5 — budget requests per Pabili being bought, and the "Costs more than the budget?" form.
  const [budgets, setBudgets] = useState<Record<string, BudgetState>>({});
  const [budgetForms, setBudgetForms] = useState<Record<string, { open: boolean; amount: string; note: string }>>({});
  const [budgetBusyId, setBudgetBusyId] = useState<string | null>(null);
  // F5.2 — the job whose "Can't do this job?" dialog is open.
  const [releaseJob, setReleaseJob] = useState<ErrandRow | null>(null);
  const [releaseBusy, setReleaseBusy] = useState(false);
  // F3.4 — what the customer said about paying the seller, per Padeliver job.
  const [sellerProofs, setSellerProofs] = useState<Record<string, SellerProof>>({});
  const [done, setDone] = useState<{ text: string } | null>(null);

  // "Past jobs" on Home opens this tab on Past; the value changes with each tap.
  const { past: pastTap } = useLocalSearchParams<{ past?: string }>();
  const [tab, setTab] = useState<JobsTab>(pastTap ? "past" : "current");
  const [seenTap, setSeenTap] = useState(pastTap);
  if (pastTap !== seenTap) {
    setSeenTap(pastTap);
    if (pastTap) setTab("past");
  }
  // A new request has a countdown: bring it on screen.
  const firstPick = openPicks(incoming, now)[0]?.id ?? null;
  const [seenPick, setSeenPick] = useState(firstPick);
  if (firstPick !== seenPick) {
    setSeenPick(firstPick);
    if (firstPick) setTab("current");
  }

  const past = usePastJobs(user?.id);
  const { reload: reloadPast } = past;
  // Read when Past is opened, and again when a delivery moves the totals.
  const weekJobs = work.earnings?.week.jobs;
  useEffect(() => {
    if (tab === "past") void Promise.resolve().then(reloadPast);
  }, [tab, weekJobs, reloadPast]);

  // What each job in hand already has on the server.
  useEffect(() => {
    let cancelled = false;
    const loadDetails = async () => {
      const totals: Record<string, number> = {};
      const photos: Record<string, boolean> = {};
      const sellers: Record<string, SellerProof> = {};
      const budgetStates: Record<string, BudgetState> = {};
      const inTransit = active.filter((row) => row.status === ErrandStatus.InTransit);
      const [reports] = await Promise.all([
        fetchMyPinReports(active.map((row) => row.id)),
        ...inTransit
          .filter((row) => row.kind === "pabili")
          .map(async (row) => {
            const result = await fetchErrandReceipt(row.id);
            if (result.receipt) totals[row.id] = result.receipt.goodsTotalCentavos;
          }),
        ...inTransit.map(async (row) => {
          const result = await fetchDropoffProof(row.id);
          photos[row.id] = result.proof != null;
        }),
        ...active
          .filter((row) => hasBudget(row))
          .map(async (row) => {
            const result = await fetchBudgetRequests(row.id);
            if (!result.error) budgetStates[row.id] = budgetState(result.requests);
          }),
        ...active
          .filter((row) => row.kind === "padeliver")
          .map(async (row) => {
            const result = await fetchSellerProof(row.id);
            if (result.proof) sellers[row.id] = result.proof;
          }),
      ]);
      if (cancelled) return;
      setSellerProofs(sellers);
      setBudgets(budgetStates);
      setReceiptTotals(totals);
      setDropoffTaken(photos);
      setPinReports(reports);
    };
    if (active.length > 0) void loadDetails();
    return () => {
      cancelled = true;
    };
  }, [active]);

  const formOf = (job: ErrandRow) => forms[job.id] ?? EMPTY_FORM;
  function editForm(job: ErrandRow, change: Partial<JobForm>) {
    setForms((prev) => ({ ...prev, [job.id]: { ...(prev[job.id] ?? EMPTY_FORM), ...change } }));
  }

  async function onPickReceipt(job: ErrandRow) {
    setJobError(job.id, null);
    const capture = await captureErrandReceiptPhoto();
    if ("error" in capture) {
      setJobError(job.id, capture.error);
      return;
    }
    if ("cancelled" in capture) return;
    editForm(job, { receiptImage: capture.photo });
  }

  function askOverCap(capCentavos: number): Promise<boolean> {
    return confirmAction({
      title: "Over the new-customer limit",
      message: overCapConfirmMessage(capCentavos),
      confirmLabel: "Submit receipt",
    });
  }

  async function onSubmitReceipt(job: ErrandRow) {
    const { receiptAmount, receiptImage } = formOf(job);
    const totalPhp = Number.parseFloat(receiptAmount.replace(/,/g, ""));
    if (!Number.isFinite(totalPhp) || totalPhp <= 0) {
      setJobError(job.id, "Enter the total printed on the receipt.");
      return;
    }
    if (!receiptImage) {
      setJobError(job.id, "Take a photo of the receipt first.");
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

    setReceiptBusyId(job.id);
    setJobError(job.id, null);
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
        setReceiptBusyId(null);
        setJobError(job.id, result.error ?? "We couldn't save the receipt. Check your connection, then submit it again.");
        return;
      }
      if (!(await askOverCap(freshCap))) {
        setReceiptBusyId(null);
        return;
      }
      result = await send(true);
    }

    if (result.kind === "over_budget") {
      // F6.5: keep the photo and the total; the rider asks the customer, then submits again.
      setReceiptBusyId(null);
      editBudget(job, { open: true, amount: receiptAmount });
      setJobError(job.id, "This is more than the budget. Ask the customer below, then submit the receipt again.");
      return;
    }

    if (result.error) {
      setReceiptBusyId(null);
      setJobError(job.id, result.error);
      return;
    }
    await work.jobsChanged();
    setReceiptBusyId(null);
    editForm(job, { receiptAmount: "", receiptImage: null });
  }

  /** ADR-031: the photo is saved as soon as it is taken; a retake replaces it. */
  async function onTakeDropoff(job: ErrandRow) {
    setJobError(job.id, null);
    const capture = await captureCameraPhoto("the drop-off");
    if ("error" in capture) {
      setJobError(job.id, capture.error);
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
      setJobError(job.id, result.error);
      return;
    }
    haptics.success();
    setDropoffTaken((prev) => ({ ...prev, [job.id]: true }));
  }

  async function onReportPin(pin: PinKind, note: string) {
    if (!pinJob) return;
    setPinBusy(true);
    setJobError(pinJob.id, null);
    const result = await reportWrongPin({ errandId: pinJob.id, pin, note });
    setPinBusy(false);
    setPinJob(null);
    if (result.error) {
      setJobError(pinJob.id, result.error);
      return;
    }
    haptics.success();
    setPinReports((prev) => new Set(prev).add(`${pinJob.id}:${pin}`));
  }

  const budgetFormOf = (job: ErrandRow) => budgetForms[job.id] ?? { open: false, amount: "", note: "" };
  function editBudget(job: ErrandRow, change: Partial<{ open: boolean; amount: string; note: string }>) {
    setBudgetForms((prev) => ({ ...prev, [job.id]: { ...budgetFormOf(job), ...change } }));
  }

  async function onAskBudget(job: ErrandRow) {
    const totalPhp = Number.parseFloat(budgetFormOf(job).amount.replace(/,/g, ""));
    if (!Number.isFinite(totalPhp) || totalPhp <= 0) {
      setJobError(job.id, "Enter the new total.");
      return;
    }
    setBudgetBusyId(job.id);
    setJobError(job.id, null);
    const result = await requestBudget({ errandId: job.id, goodsCentavos: phpToCentavos(totalPhp), note: budgetFormOf(job).note });
    setBudgetBusyId(null);
    if (result.error || !result.request) {
      haptics.error();
      setJobError(job.id, result.error ?? "We couldn't send the new total. Check your connection, then ask again.");
      return;
    }
    haptics.success();
    const request = result.request;
    setBudgets((prev) => ({ ...prev, [job.id]: { latest: request, approvedCentavos: prev[job.id]?.approvedCentavos ?? null } }));
    editBudget(job, { open: false, note: "" });
  }

  async function onRelease(reason: RiderReleaseReason) {
    const job = releaseJob;
    if (!job) return;
    setReleaseBusy(true);
    setJobError(job.id, null);
    const result = await releaseErrand(job.id, reason);
    setReleaseBusy(false);
    setReleaseJob(null);
    if (result.error) {
      haptics.error();
      setJobError(job.id, result.error);
      return;
    }
    haptics.success();
    setDone({ text: "Job given back. The customer will pick another rider." });
    await work.jobsChanged();
  }

  async function onOpenSellerScreenshot(job: ErrandRow, storagePath: string) {
    const result = await proofSignedUrl(storagePath);
    if (result.error || !result.url) {
      setJobError(job.id, result.error ?? "We couldn't open the screenshot. Check your connection, then tap it again.");
      return;
    }
    await Linking.openURL(result.url);
  }

  function reportedPins(job: ErrandRow): PinKind[] {
    return (["pickup", "dropoff"] as PinKind[]).filter((pin) => pinReports.has(`${job.id}:${pin}`));
  }

  function tipCentavos(job: ErrandRow): number {
    const tipPhp = Number.parseFloat(formOf(job).tip.replace(/,/g, ""));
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
      tipCentavos: tipCentavos(job),
    });
  }

  async function onSettle(job: ErrandRow) {
    const { cash, tip } = formOf(job);
    const cashPhp = Number.parseFloat(cash.replace(/,/g, ""));
    const tipPhp = tip.trim() ? Number.parseFloat(tip.replace(/,/g, "")) : 0;

    if (!Number.isFinite(cashPhp) || cashPhp < 0) {
      setJobError(job.id, "Enter the cash you collected at the door.");
      return;
    }
    if (!Number.isFinite(tipPhp) || tipPhp < 0) {
      setJobError(job.id, "Tip must be zero or more.");
      return;
    }

    const due = dueCentavosFor(job);
    if (phpToCentavos(cashPhp) < due) {
      setJobError(job.id, `Collect at least ₱${centavosToPhp(due).toLocaleString("en-PH")} before completing.`);
      return;
    }

    setSettleBusyId(job.id);
    setJobError(job.id, null);
    const result = await settleErrand({
      errandId: job.id,
      cashCollectedCentavos: phpToCentavos(cashPhp),
      tipCentavos: phpToCentavos(tipPhp),
    });

    if (result.error) {
      setSettleBusyId(null);
      haptics.error();
      setJobError(job.id, result.error);
      return;
    }
    haptics.success();
    await work.jobsChanged();
    setSettleBusyId(null);
    const earned = riderEarnedCentavos({
      deliveryFeeCentavos: job.deliveryFeeCentavos,
      serviceFeeCentavos: job.serviceFeeCentavos,
      tipCentavos: phpToCentavos(tipPhp),
      commissionCentavos: commissionOnDeliveryCentavos(job.deliveryFeeCentavos),
    });
    setDone({ text: `Delivered. You earned ${pesoFromCentavos(earned)}.` });
  }

  async function onAdvance(job: ErrandRow) {
    const next = nextRiderStatus(job.status, job.kind);
    if (!next) return;
    setAdvancingId(job.id);
    setJobError(job.id, null);
    const result = await advanceErrand(job.id, next);
    if (result.error) setJobError(job.id, result.error);
    else await work.jobsChanged();
    setAdvancingId(null);
  }

  return (
    <RiderJobsView
      online={work.online}
      tab={tab}
      onTab={setTab}
      jobs={incoming}
      activeJobs={active}
      refreshing={work.refreshing}
      error={work.loadError}
      done={done}
      nowMs={now}
      actingId={work.actingId ?? advancingId}
      errorFor={(job) => work.jobErrors[job.id] ?? null}
      onAccept={(job) => {
        setDone(null);
        void work.accept(job);
      }}
      onDecline={(job) => void work.decline(job)}
      onAdvance={(job) => void onAdvance(job)}
      onReload={() => {
        void work.refresh();
        if (tab === "past") void reloadPast();
      }}
      receiptFor={(job) => ({
        amount: formOf(job).receiptAmount,
        onAmount: (text) => editForm(job, { receiptAmount: text }),
        photoAttached: formOf(job).receiptImage != null,
        onAttach: () => void onPickReceipt(job),
        onSubmit: () => void onSubmitReceipt(job),
        busy: receiptBusyId === job.id,
      })}
      settleFor={(job) => ({
        dueCentavos: dueCentavosFor(job),
        receiptGoodsCentavos: doorGoodsFor(job),
        tipCentavos: tipCentavos(job),
        cash: formOf(job).cash,
        onCash: (text) => editForm(job, { cash: text }),
        tip: formOf(job).tip,
        onTip: (text) => editForm(job, { tip: text }),
        onSubmit: () => void onSettle(job),
        busy: settleBusyId === job.id,
      })}
      dropoffFor={(job) => ({
        photoTaken: dropoffTaken[job.id] === true,
        onTake: () => void onTakeDropoff(job),
        busy: dropoffBusyId === job.id,
      })}
      pinReportFor={(job) => ({ reported: reportedPins(job), onOpen: () => setPinJob(job) })}
      releaseFor={(job) => ({ onOpen: () => setReleaseJob(job) })}
      budgetFor={(job) =>
        hasBudget(job)
          ? {
              budgetCentavos: job.estimatedGoodsCentavos,
              state: budgets[job.id] ?? { latest: null, approvedCentavos: null },
              open: budgetFormOf(job).open,
              onOpen: () => editBudget(job, { open: true }),
              onClose: () => editBudget(job, { open: false }),
              amount: budgetFormOf(job).amount,
              onAmount: (text) => editBudget(job, { amount: text }),
              note: budgetFormOf(job).note,
              onNote: (text) => editBudget(job, { note: text }),
              onSubmit: () => void onAskBudget(job),
              busy: budgetBusyId === job.id,
            }
          : undefined
      }
      customerFor={(job) => work.customers[job.id] ?? null}
      sellerProofFor={(job) => {
        const proof = sellerProofs[job.id];
        if (!proof) return null;
        const path = proof.storagePath;
        return {
          note: proof.note,
          onOpenScreenshot: path ? () => void onOpenSellerScreenshot(job, path) : undefined,
        };
      }}
      releaseDialog={{
        job: releaseJob,
        busy: releaseBusy,
        onSubmit: (reason) => void onRelease(reason),
        onClose: () => setReleaseJob(null),
      }}
      pinDialog={{
        job: pinJob,
        reported: pinJob ? reportedPins(pinJob) : [],
        busy: pinBusy,
        onSubmit: (pin, note) => void onReportPin(pin, note),
        onClose: () => setPinJob(null),
      }}
      earnings={work.earnings}
      past={{
        jobs: past.jobs,
        error: past.error,
        loading: past.loading,
        more: past.more,
        onMore: past.loadMore,
        onRetry: () => void reloadPast(),
      }}
    />
  );
}
