import {
  ErrandStatus,
  centavosToPhp,
  isOverGoodsCap,
  nextRiderStatus,
  phpToCentavos,
  riderJobPayCentavos,
  type PinKind,
  type RiderReleaseReason,
} from "@norte/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Linking } from "react-native";

import { openPicks } from "@/features/rider/home-state";
import { hasBudget, jobDetailsKey, planJobDetailReads } from "@/features/rider/job-details";
import { overCapConfirmMessage } from "@/features/rider/over-cap";
import { RiderJobsView, type JobsTab } from "@/features/rider/RiderJobsView";
import { settleAmount, type ReceiptTotal } from "@/features/rider/settle-amount";
import { useDoor } from "@/features/rider/use-door";
import { useInterruptedCapture, withCapture } from "@/lib/capture-recovery";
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
import { fetchRiderErrandDiscount } from "@/lib/vouchers";

/** What the rider has typed or photographed for one job, not sent yet. */
type JobForm = { receiptAmount: string; receiptImage: PickedReceiptImage | null; cash: string };
const EMPTY_FORM: JobForm = { receiptAmount: "", receiptImage: null, cash: "" };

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
  // A job missing here is still loading; "error" means the lookup failed (the settle step offers Retry).
  const [receiptTotals, setReceiptTotals] = useState<Record<string, Exclude<ReceiptTotal, undefined>>>({});
  // F9.1: a customer's voucher on the job, per errand id (absent = not read yet).
  const [discounts, setDiscounts] = useState<Record<string, number | "error">>({});
  const [detailsAttempt, setDetailsAttempt] = useState(0);
  // ADR-031: drop-off photo per job, and pins already reported (`${id}:${pin}`).
  const [dropoffTaken, setDropoffTaken] = useState<Record<string, boolean>>({});
  // Drop-off photos that couldn't be saved, to send again without taking them again.
  const [dropoffUnsent, setDropoffUnsent] = useState<Record<string, { uri: string; mimeType: string } | undefined>>({});
  const [dropoffBusyId, setDropoffBusyId] = useState<string | null>(null);
  const [pinReports, setPinReports] = useState<Set<string>>(new Set());
  const [pinJob, setPinJob] = useState<ErrandRow | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  // F6.5 — budget requests per Pabili being bought, and the "Costs more than the budget?" form.
  const [budgets, setBudgets] = useState<Record<string, BudgetState>>({});
  const [budgetForms, setBudgetForms] = useState<Record<string, { open: boolean; amount: string; note: string }>>({});
  const [budgetBusyId, setBudgetBusyId] = useState<string | null>(null);
  // Done shopping: the job whose receipt keypad sheet is open.
  const [receiptSheetId, setReceiptSheetId] = useState<string | null>(null);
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

  // What each job in hand already has on the server. The job list is read again on every poll and live update
  // (every 15–30 s while working), so a job's details are read in full only when it is new, its status moved, a
  // read failed, or the rider taps Retry; what the customer can change (budget answer, seller proof) on each refresh.
  const loadedDetails = useRef<Record<string, string>>({});
  const retriedAt = useRef(detailsAttempt);
  const sellerProofIds = useRef(new Set<string>());
  useEffect(() => {
    let cancelled = false;
    if (retriedAt.current !== detailsAttempt) {
      retriedAt.current = detailsAttempt;
      loadedDetails.current = {};
    }
    const inHand = new Set(active.map((row) => row.id));
    for (const id of Object.keys(loadedDetails.current)) if (!inHand.has(id)) delete loadedDetails.current[id];
    const plan = planJobDetailReads(active, loadedDetails.current, sellerProofIds.current);
    const fullIds = new Set(plan.full);
    const fullRows = active.filter((row) => fullIds.has(row.id));
    const budgetRows = active.filter((row) => hasBudget(row) && (fullIds.has(row.id) || plan.budgetOnly.includes(row.id)));
    const sellerRows = active.filter(
      (row) => row.kind === "padeliver" && (fullIds.has(row.id) || plan.sellerOnly.includes(row.id)),
    );
    const loadDetails = async () => {
      const totals: Record<string, Exclude<ReceiptTotal, undefined>> = {};
      const photos: Record<string, boolean> = {};
      const jobDiscounts: Record<string, number | "error"> = {};
      const sellers: Record<string, SellerProof> = {};
      const budgetStates: Record<string, BudgetState> = {};
      const inTransit = fullRows.filter((row) => row.status === ErrandStatus.InTransit);
      const [reports] = await Promise.all([
        fetchMyPinReports(fullRows.map((row) => row.id)),
        ...inTransit
          .filter((row) => row.kind === "pabili")
          .map(async (row) => {
            const result = await fetchErrandReceipt(row.id);
            // In transit always has a receipt: none, or a failed read, is an error, never ₱0 of goods.
            totals[row.id] = result.receipt ? result.receipt.goodsTotalCentavos : "error";
          }),
        ...inTransit.map(async (row) => {
          const result = await fetchDropoffProof(row.id);
          photos[row.id] = result.proof != null;
        }),
        ...fullRows.map(async (row) => {
          jobDiscounts[row.id] = await fetchRiderErrandDiscount(row.id);
        }),
        ...budgetRows.map(async (row) => {
          const result = await fetchBudgetRequests(row.id);
          if (!result.error) budgetStates[row.id] = budgetState(result.requests);
        }),
        ...sellerRows.map(async (row) => {
          const result = await fetchSellerProof(row.id);
          if (result.proof) sellers[row.id] = result.proof;
        }),
      ]);
      if (cancelled) return;
      // Jobs read in full replace what was there; the rest keep it. Jobs no longer in hand drop out.
      const merge = <T,>(prev: Record<string, T>, next: Record<string, T>, replaced: Set<string>) => {
        const out: Record<string, T> = {};
        for (const [id, value] of Object.entries(prev)) if (inHand.has(id) && !replaced.has(id)) out[id] = value;
        return { ...out, ...next };
      };
      setReceiptTotals((prev) => merge(prev, totals, fullIds));
      setDropoffTaken((prev) => merge(prev, photos, fullIds));
      setDiscounts((prev) => merge(prev, jobDiscounts, fullIds));
      setBudgets((prev) => merge(prev, budgetStates, new Set(Object.keys(budgetStates))));
      setSellerProofs((prev) => merge(prev, sellers, new Set()));
      setPinReports((prev) => {
        const next = new Set(reports);
        for (const entry of prev) {
          const id = entry.slice(0, entry.indexOf(":"));
          if (inHand.has(id) && !fullIds.has(id)) next.add(entry);
        }
        return next;
      });
      for (const id of Object.keys(sellers)) sellerProofIds.current.add(id);
      for (const id of [...sellerProofIds.current]) if (!inHand.has(id)) sellerProofIds.current.delete(id);
      // A failed read isn't marked as read, so the next refresh tries it again.
      for (const row of fullRows) {
        if (totals[row.id] === "error" || jobDiscounts[row.id] === "error") continue;
        loadedDetails.current[row.id] = jobDetailsKey(row);
      }
    };
    if (fullRows.length + budgetRows.length + sellerRows.length > 0) void loadDetails();
    return () => {
      cancelled = true;
    };
  }, [active, detailsAttempt]);

  const formOf = (job: ErrandRow) => forms[job.id] ?? EMPTY_FORM;
  function editForm(job: ErrandRow, change: Partial<JobForm>) {
    setForms((prev) => ({ ...prev, [job.id]: { ...(prev[job.id] ?? EMPTY_FORM), ...change } }));
  }

  // Android can close the app behind the camera: the job, its typed amounts and the photo come back here.
  const jobCapture = (job: ErrandRow, step: "receipt" | "dropoff") => ({
    key: "job",
    route: "/(rider)/(tabs)/jobs",
    draft: { errandId: job.id, step, form: formOf(job) },
  });
  useInterruptedCapture(active.length > 0 ? "job" : null, ({ draft, photo }) => {
    const d = draft as ReturnType<typeof jobCapture>["draft"];
    const job = active.find((row) => row.id === d.errandId);
    if (!job) return;
    setTab("current");
    editForm(job, { ...d.form, ...(d.step === "receipt" && photo ? { receiptImage: photo } : {}) });
    if (d.step === "receipt" && (photo || d.form.receiptImage)) setReceiptSheetId(job.id);
    if (d.step === "dropoff" && photo) void saveDropoff(job, photo);
  });

  /** The camera; true when a photo was taken. */
  async function onPickReceipt(job: ErrandRow): Promise<boolean> {
    setJobError(job.id, null);
    const capture = await withCapture(jobCapture(job, "receipt"), captureErrandReceiptPhoto);
    if ("error" in capture) {
      setJobError(job.id, capture.error);
      return false;
    }
    if ("cancelled" in capture) return false;
    editForm(job, { receiptImage: capture.photo });
    return true;
  }

  /** Done shopping: the camera at once, then the keypad sheet. With a photo already taken, straight to the sheet. */
  async function onDoneShopping(job: ErrandRow) {
    if (formOf(job).receiptImage || (await onPickReceipt(job))) {
      setJobError(job.id, null);
      setReceiptSheetId(job.id);
    }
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
      // The sheet's budget check was out of date: close it, so the card's ask form shows.
      setReceiptBusyId(null);
      setReceiptSheetId(null);
      editBudget(job, { open: true, amount: receiptAmount });
      setJobError(job.id, "This is more than the budget. Ask the customer below, then submit the receipt again.");
      return;
    }

    if (result.error) {
      setReceiptBusyId(null);
      haptics.error();
      setJobError(job.id, result.error);
      return;
    }
    haptics.success();
    await work.jobsChanged();
    setReceiptBusyId(null);
    setReceiptSheetId(null);
    editForm(job, { receiptAmount: "", receiptImage: null });
  }

  /** ADR-031: the photo is saved as soon as it is taken; a retake replaces it. One that fails to save is kept. */
  async function onTakeDropoff(job: ErrandRow) {
    setJobError(job.id, null);
    const capture = await withCapture(jobCapture(job, "dropoff"), () => captureCameraPhoto("the drop-off"));
    if ("error" in capture) {
      setJobError(job.id, capture.error);
      return;
    }
    if ("cancelled" in capture) return;
    await saveDropoff(job, capture.photo);
  }

  async function saveDropoff(job: ErrandRow, photo: { uri: string; mimeType: string }) {
    setJobError(job.id, null);
    setDropoffBusyId(job.id);
    const result = await submitDropoffProof({
      errandId: job.id,
      fileUri: photo.uri,
      mimeType: photo.mimeType,
    });
    setDropoffBusyId(null);
    setDropoffUnsent((prev) => ({ ...prev, [job.id]: result.error ? photo : undefined }));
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

  /** `amountText`: the receipt sheet asks for its typed total; the card's form for its own. */
  async function onAskBudget(job: ErrandRow, amountText = budgetFormOf(job).amount) {
    const totalPhp = Number.parseFloat(amountText.replace(/,/g, ""));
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

  /** The door amount (F2.6): receipt goods on a rider-fronted Pabili plus fees; unknown until the receipt is read. */
  function amountFor(job: ErrandRow) {
    return settleAmount({
      kind: job.kind,
      settlementMode: job.settlementMode,
      deliveryFeeCentavos: job.deliveryFeeCentavos,
      serviceFeeCentavos: job.serviceFeeCentavos,
      receiptTotal: receiptTotals[job.id],
      discountCentavos: job.status === ErrandStatus.InTransit ? (discounts[job.id] ?? "loading") : 0,
    });
  }

  /** The cash typed on the card, when it is a valid amount. */
  function cashCentavosOf(job: ErrandRow): number | null {
    const php = Number.parseFloat(formOf(job).cash.replace(/,/g, ""));
    return Number.isFinite(php) && php >= 0 ? phpToCentavos(php) : null;
  }

  /** After a delivery: refresh the jobs and say what the rider earned. */
  async function afterDelivered(job: ErrandRow) {
    await work.jobsChanged();
    setDone({ text: `Delivered. You earned ${pesoFromCentavos(riderJobPayCentavos(job))}.` });
  }

  const door = useDoor({
    activeJobs: active,
    cashCentavosFor: cashCentavosOf,
    cashLabelFor: (job) => {
      const cash = cashCentavosOf(job);
      return cash == null ? null : pesoFromCentavos(cash);
    },
    onSettled: afterDelivered,
  });

  async function onSettle(job: ErrandRow) {
    const { cash } = formOf(job);
    const cashPhp = Number.parseFloat(cash.replace(/,/g, ""));

    if (!Number.isFinite(cashPhp) || cashPhp < 0) {
      setJobError(job.id, "Enter the cash you collected at the door.");
      return;
    }

    const amount = amountFor(job);
    if (!amount.known) {
      setJobError(job.id, "We couldn't load the receipt total yet. Tap Retry, then collect.");
      return;
    }
    const due = amount.dueCentavos;
    if (phpToCentavos(cashPhp) < due) {
      setJobError(job.id, `Collect at least ₱${centavosToPhp(due).toLocaleString("en-PH")} before completing.`);
      return;
    }

    setSettleBusyId(job.id);
    setJobError(job.id, null);
    const result = await settleErrand({
      errandId: job.id,
      cashCollectedCentavos: phpToCentavos(cashPhp),
    });

    if (result.error) {
      setSettleBusyId(null);
      haptics.error();
      if (result.codeRequired) door.requireCode(job.id);
      setJobError(job.id, result.error);
      return;
    }
    haptics.success();
    await afterDelivered(job);
    setSettleBusyId(null);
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
        onAmount: (update) =>
          setForms((prev) => {
            const form = prev[job.id] ?? EMPTY_FORM;
            return { ...prev, [job.id]: { ...form, receiptAmount: update(form.receiptAmount) } };
          }),
        photoAttached: formOf(job).receiptImage != null,
        photoUri: formOf(job).receiptImage?.uri ?? null,
        onDone: () => void onDoneShopping(job),
        onRetake: () => void onPickReceipt(job),
        sheetOpen: receiptSheetId === job.id && job.status === ErrandStatus.Purchasing,
        onClose: () => setReceiptSheetId(null),
        onSubmit: () => void onSubmitReceipt(job),
        onAskApproval: hasBudget(job) ? () => void onAskBudget(job, formOf(job).receiptAmount) : undefined,
        busy: receiptBusyId === job.id,
      })}
      settleFor={(job) => {
        const amount = amountFor(job);
        return {
          dueCentavos: amount.known ? amount.dueCentavos : null,
          receiptGoodsCentavos: amount.known ? amount.goodsCentavos : 0,
          voucherCentavos: typeof discounts[job.id] === "number" ? (discounts[job.id] as number) : null,
          unknown: amount.known ? undefined : amount.reason,
          onRetry: () => setDetailsAttempt((n) => n + 1),
          cash: formOf(job).cash,
          onCash: (text) => editForm(job, { cash: text }),
          onSubmit: () => void onSettle(job),
          busy: settleBusyId === job.id,
        };
      }}
      dropoffFor={(job) => ({
        photoTaken: dropoffTaken[job.id] === true,
        onTake: () => void onTakeDropoff(job),
        onSendAgain: dropoffUnsent[job.id] ? () => void saveDropoff(job, dropoffUnsent[job.id]!) : undefined,
        busy: dropoffBusyId === job.id,
      })}
      doorFor={door.doorFor}
      fallbackDialog={door.fallbackDialog}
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
