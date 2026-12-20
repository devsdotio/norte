import {
  ErrandStatus,
  doorGoodsCentavos,
  doorSettlementDueCentavos,
  nextRiderStatus,
  phpToCentavos,
  type PinKind,
  isOverGoodsCap,
  wrongHandoffCodeMessage,
} from "@norte/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";

import type { DoorForm } from "@/features/rider/ActiveJobCard";
import { DeclineJobDialog } from "@/features/rider/DeclineJobDialog";
import { RiderJobsView, type JobsTab } from "@/features/rider/RiderJobsView";
import { overCapConfirmMessage } from "@/features/rider/over-cap";
import { confirmAction } from "@/lib/confirm";
import type { ErrandRow } from "@/lib/errands";
import { PROTO_HANDOFF_CODE, PROTO_HANDOFF_MIN_GOODS_CENTAVOS } from "@/prototype/backend";
import { startJobs } from "@/prototype/accepted";
import { sampleErrandCustomer, sampleIncomingJobs } from "@/prototype/mocks";
import { goBack } from "@/lib/go-back";

/** Rider jobs with sample data: live countdowns and every job stage, all local. */
export default function JobsPrototype() {
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Opened from Home after accepting a pick: that job starts in progress (`?accepted=<id>`).
  const { accepted } = useLocalSearchParams<{ accepted?: string }>();
  const [start] = useState(() => startJobs(sampleIncomingJobs(Date.now()), accepted));
  const [jobs, setJobs] = useState<ErrandRow[]>(start.incoming);
  const [activeJobs, setActiveJobs] = useState<ErrandRow[]>(start.active);
  const [actingId, setActingId] = useState<string | null>(null);
  const [receiptAmount, setReceiptAmount] = useState("");
  const [photo, setPhoto] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [receiptGoods, setReceiptGoods] = useState(0);
  const [cash, setCash] = useState("");
  const [busy, setBusy] = useState(false);
  // One message, shown on the card it is about.
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [tab, setTab] = useState<JobsTab>("current");
  const [done, setDone] = useState<{ text: string } | null>(null);
  const [dropoffPhoto, setDropoffPhoto] = useState(false);
  const [reported, setReported] = useState<PinKind[]>([]);
  const [pinJob, setPinJob] = useState<ErrandRow | null>(null);
  // At the door (ADR-050/051): the code is always `PROTO_HANDOFF_CODE` here, and "Can't get the code?" opens at once.
  const [arrivedAt, setArrivedAt] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeState, setCodeState] = useState<DoorForm["codeState"]>("idle");
  const [codeMessage, setCodeMessage] = useState<string | null>(null);
  const [wrongTries, setWrongTries] = useState(0);
  const [doorReported, setDoorReported] = useState(false);
  const [fallbackJob, setFallbackJob] = useState<ErrandRow | null>(null);
  // Declining asks why first (F2.3), as in the live app.
  const [declining, setDeclining] = useState<ErrandRow | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };

  useEffect(() => {
    const pending = timers.current;
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(tick);
      pending.forEach(clearTimeout);
    };
  }, []);

  // Goods are collected at the door only on a rider-fronted Pabili.
  const doorGoods = (job: ErrandRow) =>
    doorGoodsCentavos({ kind: job.kind, settlementMode: job.settlementMode, goodsCentavos: receiptGoods });
  // High-value orders only (from ₱250 here): a smaller receipt is "I'm here", photo, swipe.
  const needsCode = (job: ErrandRow) => doorGoods(job) >= PROTO_HANDOFF_MIN_GOODS_CENTAVOS;
  const due = (job: ErrandRow) =>
    doorSettlementDueCentavos({ goodsCentavos: doorGoods(job), deliveryFeeCentavos: job.deliveryFeeCentavos, serviceFeeCentavos: job.serviceFeeCentavos });

  function resetDoor() {
    setArrivedAt(null);
    setCode("");
    setCodeState("idle");
    setCodeMessage(null);
    setWrongTries(0);
    setDoorReported(false);
  }

  function onCode(text: string) {
    setCode(text);
    if (text.length < 4) return;
    if (text === PROTO_HANDOFF_CODE) {
      setCodeState("ok");
      setCodeMessage(null);
      return;
    }
    const tries = wrongTries + 1;
    setWrongTries(tries);
    setCode("");
    setCodeState(tries >= 5 ? "locked" : "wrong");
    setCodeMessage(wrongHandoffCodeMessage(5 - tries, tries >= 5));
  }

  function act(job: ErrandRow, fn: () => void) {
    setActingId(job.id);
    setProblem(null);
    later(700, () => {
      setActingId(null);
      fn();
    });
  }

  return (
    <>
    <DeclineJobDialog
      job={declining}
      busy={declining != null && actingId === declining.id}
      onSubmit={() => {
        const job = declining;
        if (!job) return;
        act(job, () => {
          setJobs((prev) => prev.filter((j) => j.id !== job.id));
          setDeclining(null);
        });
      }}
      onClose={() => setDeclining(null)}
    />
    <RiderJobsView
      online
      jobs={jobs}
      activeJobs={activeJobs}
      tab={tab}
      onTab={setTab}
      refreshing={false}
      error={null}
      errorFor={(job) => (problem?.id === job.id ? problem.text : null)}
      done={done}
      earnings={{ today: { earnedCentavos: 24_500, jobs: 4 }, week: { earnedCentavos: 131_000, jobs: 21 } }}
      past={{ jobs: [], error: null, loading: false, more: false, onMore: () => undefined, onRetry: () => undefined }}
      nowMs={nowMs}
      actingId={actingId}
      onBack={() => goBack("/prototype/rider")}
      onReload={() => setJobs(sampleIncomingJobs(Date.now()))}
      onAccept={(job) =>
        act(job, () => {
          setJobs((prev) => prev.filter((j) => j.id !== job.id));
          setActiveJobs((prev) => [...prev, { ...job, status: ErrandStatus.Confirmed, confirmExpiresAt: null }]);
        })
      }
      onDecline={(job) => setDeclining(job)}
      onAdvance={(job) =>
        act(job, () => {
          const next = nextRiderStatus(job.status, job.kind);
          if (next) setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: next } : j)));
        })
      }
      receiptFor={(job) => ({
        amount: receiptAmount,
        onAmount: setReceiptAmount,
        photoAttached: photo,
        onDone: () => {
          setPhoto(true);
          setSheetOpen(true);
        },
        onRetake: () => setPhoto(true),
        sheetOpen: sheetOpen && job.status === ErrandStatus.Purchasing,
        onClose: () => setSheetOpen(false),
        // F6.5 stand-in: no customer to answer here, so it only says it was sent.
        onAskApproval: () => {
          setSheetOpen(false);
          setProblem({ id: job.id, text: "Sent. The customer is asked to approve the new total." });
        },
        busy,
        onSubmit: async () => {
          const n = Number.parseFloat(receiptAmount.replace(/,/g, ""));
          if (!Number.isFinite(n) || n <= 0) return setProblem({ id: job.id, text: "Enter the total printed on the receipt." });
          if (!photo) return setProblem({ id: job.id, text: "Take a photo of the receipt first." });
          const cap = job.goodsCapCentavos;
          if (cap != null && isOverGoodsCap(phpToCentavos(n), cap)) {
            const sure = await confirmAction({
              title: "Over the new-customer limit",
              message: overCapConfirmMessage(cap),
              confirmLabel: "Submit receipt",
            });
            if (!sure) return;
          }
          setProblem(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setSheetOpen(false);
            setReceiptGoods(phpToCentavos(n));
            setActiveJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: ErrandStatus.InTransit } : j)));
          });
        },
      })}
      settleFor={(job) => ({
        dueCentavos: due(job),
        receiptGoodsCentavos: doorGoods(job),
        cash,
        onCash: setCash,
        busy,
        onSubmit: () => {
          const n = Number.parseFloat(cash.replace(/,/g, ""));
          if (!dropoffPhoto) return setProblem({ id: job.id, text: "Take the drop-off photo before you collect payment." });
          if (needsCode(job) && codeState !== "ok") return setProblem({ id: job.id, text: "Enter the customer's handoff code first." });
          if (!Number.isFinite(n) || phpToCentavos(n) < due(job)) {
            return setProblem({ id: job.id, text: "Collect the full amount before completing." });
          }
          setProblem(null);
          setBusy(true);
          later(800, () => {
            setBusy(false);
            setActiveJobs((prev) => prev.filter((j) => j.id !== job.id));
            setCash("");
            setReceiptAmount("");
            setPhoto(false);
            setDropoffPhoto(false);
            setReported([]);
            resetDoor();
            setDone({ text: "Delivered." });
          });
        },
      })}
      dropoffFor={() => ({ photoTaken: dropoffPhoto, onTake: () => setDropoffPhoto(true), busy: false })}
      doorFor={(job) => ({
        arrivedAt,
        arriving: actingId === job.id && arrivedAt == null,
        // The prototype's rider is always within 200 m. The fallback opens at once (arrived "5 minutes ago").
        onArrive: () => act(job, () => setArrivedAt(new Date(Date.now() - 5 * 60_000).toISOString())),
        arriveError: null,
        codeRequired: needsCode(job),
        code,
        onCode,
        codeState,
        codeMessage,
        onOpenFallback: () => setFallbackJob(job),
        reported: doorReported,
      })}
      fallbackDialog={{
        job: fallbackJob,
        cashLabel: cash.trim() ? `₱${cash.trim()}` : null,
        busy: false,
        error: null,
        onMessage: () => setFallbackJob(null),
        onClose: () => setFallbackJob(null),
        onSubmit: (choice) => {
          const job = fallbackJob;
          setFallbackJob(null);
          if (!job) return;
          if (choice.kind !== "left_with_someone") {
            setDoorReported(true);
            return;
          }
          setActiveJobs((prev) => prev.filter((j) => j.id !== job.id));
          setCash("");
          setReceiptAmount("");
          setPhoto(false);
          setDropoffPhoto(false);
          resetDoor();
          setDone({ text: `Delivered. Left with ${choice.receivedBy.trim()}; Norte will review it.` });
        },
      }}
      pinReportFor={(job) => ({ reported, onOpen: () => setPinJob(job) })}
      customerFor={(job) => sampleErrandCustomer(job.goodsCapCentavos)}
      pinDialog={{
        job: pinJob,
        reported,
        busy: false,
        onSubmit: (pin) => {
          setReported((prev) => [...prev, pin]);
          setPinJob(null);
        },
        onClose: () => setPinJob(null),
      }}
    />
    </>
  );
}
